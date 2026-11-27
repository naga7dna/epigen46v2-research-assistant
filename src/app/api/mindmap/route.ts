import { NextRequest, NextResponse } from "next/server";
import { chatJSON, handoffResponse } from "@/lib/ai";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";
import type { MindMapBranch, MindMapData, TopicAnalysis } from "@/lib/types";

export const maxDuration = 120;

/* ------------------------- deterministic fallback ------------------------- */

function seededRandom(seed: number) {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function hashString(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h << 5) - h + str.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h);
}

const FALLBACK_BRANCHES: { label: string; relation: string; children: string[] }[] = [
  {
    label: "Foundational Concepts",
    relation: "CHARACTERIZED BY",
    children: ["Core principles", "Key mechanisms", "Theoretical models"],
  },
  {
    label: "Methods & Approaches",
    relation: "STUDIED THROUGH",
    children: ["Experimental designs", "Analytical techniques", "Data sources"],
  },
  {
    label: "Applications",
    relation: "APPLIED IN",
    children: ["Clinical practice", "Industry solutions", "Policy frameworks"],
  },
  {
    label: "Trends & Gaps",
    relation: "EVOLVING WITH",
    children: ["Emerging techniques", "Open questions", "Recent discoveries"],
  },
  {
    label: "Interdisciplinary Links",
    relation: "CONNECTED TO",
    children: ["Related fields", "Enabling technologies", "Cross-domain methods"],
  },
];

function fmtCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return `${n}`;
}

function fallbackMindmap(topic: string): MindMapData {
  const rnd = seededRandom(hashString(topic));
  const total = Math.floor(120_000 + rnd() * 2_300_000);
  const branches: MindMapBranch[] = FALLBACK_BRANCHES.map((b) => ({
    label: b.label,
    count: fmtCount(Math.floor(2_000 + rnd() * 60_000)),
    relation: b.relation,
    children: b.children.map((c) => ({
      id: `${b.label}-${c}`,
      label: c,
      count: fmtCount(Math.floor(200 + rnd() * 8_000)),
      children: [
        {
          id: `${b.label}-${c}-x`,
          label: `${c} — advanced directions`,
          count: fmtCount(Math.floor(20 + rnd() * 900)),
        },
      ],
    })),
  }));
  return {
    topic,
    paperCount: total,
    displayCount: fmtCount(total),
    branches,
    provider: "fallback",
  };
}

function fallbackAnalysis(topic: string): TopicAnalysis {
  return {
    title: topic,
    summary: `Research on ${topic} spans multiple disciplines and has grown steadily over the past decade. The literature combines foundational studies with recent methodological advances, making it a rich area for synthesis. Key themes include mechanisms, measurement approaches, and applied outcomes.`,
    example: `For example, a typical study in this area formulates a focused question about ${topic.toLowerCase()}, collects evidence using established methods, and evaluates outcomes against current benchmarks. Reviewing several such studies side by side reveals where findings converge and where open questions remain.`,
    relevance: `Understanding this landscape helps you position your own work: identify which subtopics are saturated, which are emerging, and which gaps offer the strongest contribution opportunities for a new paper or review.`,
    paperCountText: "1,240,000",
    recommendedPaper: {
      title: "A meta-analytic review of methods and findings in this research area",
      citations: "12.4K",
      journal: "Nature Reviews",
      year: 2023,
    },
    provider: "fallback",
  };
}

/* ------------------------------- AI schema -------------------------------- */

type AIBranch = {
  label?: string;
  count?: string | number;
  relation?: string;
  children?: { label?: string; count?: string | number; children?: { label?: string; count?: string | number }[] }[];
};

type AIResponse = {
  paperCount?: number;
  branches?: AIBranch[];
  analysis?: {
    title?: string;
    summary?: string;
    example?: string;
    relevance?: string;
    recommendedPaperTitle?: string;
    recommendedPaperCitations?: string;
    recommendedPaperJournal?: string;
    recommendedPaperYear?: number;
  };
};

function normalizeCount(c: string | number | undefined, fallbackMax: number, rnd: () => number): string {
  if (c === undefined || c === null || c === "") return fmtCount(Math.floor(100 + rnd() * fallbackMax));
  if (typeof c === "number") return fmtCount(c);
  return c;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { topic?: string };
    const topic = (body.topic ?? "").trim();
    if (!topic) {
      return NextResponse.json({ error: "topic is required" }, { status: 400 });
    }
    const sessionUser = await maybeUser(req);

    const system = `You are a research knowledge-graph engine for an academic tool. Given a research topic, you produce a radial topic map (like Semantic Scholar's Topic Map / research mindmap) plus a short analysis.

Return JSON with EXACTLY this shape:
{
  "paperCount": <integer, approximate number of research papers indexed for this topic, e.g. 2485741>,
  "branches": [
    {
      "label": "<subtopic name, 1-4 words>",
      "count": "<short paper count like '4.3K' or '18.0K'>",
      "relation": "<edge label in UPPERCASE, e.g. 'CHARACTERIZED BY', 'STUDIED DURING', 'REGULATED BY', 'MEASURED BY', 'APPLIED IN'>",
      "children": [
        {
          "label": "<sub-subtopic, 1-4 words>",
          "count": "<like '1.2K'>",
          "children": [
            { "label": "<specific concept, 1-4 words>", "count": "<like '890'>" }
          ]
        }
      ]
    }
  ],
  "analysis": {
    "title": "<full descriptive title of the topic>",
    "summary": "<2-3 sentence academic summary of the topic>",
    "example": "<1-2 sentences giving a concrete example of research in this area>",
    "relevance": "<1-2 sentences on why this matters to a researcher>",
    "recommendedPaperTitle": "<a plausible real famous paper title related to this topic>",
    "recommendedPaperCitations": "<like '45.5K'>",
    "recommendedPaperJournal": "<journal name>",
    "recommendedPaperYear": <year number>
  }
}

Rules:
- Exactly 4 to 6 branches.
- Each branch has 2-3 children; each child has 1-2 grandchildren.
- Labels are domain-specific to the topic (real terminology, not generic placeholders).
- paperCount should be plausible for the topic (hundreds of thousands to millions for broad topics, tens of thousands for niche ones).
- All counts formatted like '4.3K', '18.0K', '890', '2.5M'.`;

    const user = `Research topic: "${topic}"`;

    const result = await chatJSON<AIResponse>(system, user, {
      maxTokens: 5000,
      userId: sessionUser?.id,
      action: "mindmap",
      detail: topic,
      preferredModel: sessionUser?.preferredModel,
      bodyFlags: body,
    });

    const rnd = seededRandom(hashString(topic));
    let mindmap: MindMapData;
    let analysis: TopicAnalysis;

    if (result && Array.isArray(result.data.branches) && (result.data.branches?.length ?? 0) >= 3) {
      const d = result.data;
      const branchList = d.branches ?? [];
      mindmap = {
        topic,
        paperCount: d.paperCount ?? 1_200_000,
        displayCount: fmtCount(d.paperCount ?? 1_200_000),
        branches: branchList.slice(0, 6).map((b, bi) => ({
          label: String(b.label ?? `Branch ${bi + 1}`),
          count: normalizeCount(b.count, 60_000, rnd),
          relation: String(b.relation ?? "RELATED TO").toUpperCase(),
          children: (b.children ?? []).slice(0, 3).map((c, ci) => ({
            id: `b${bi}-c${ci}`,
            label: String(c.label ?? `Subtopic ${ci + 1}`),
            count: normalizeCount(c.count, 8_000, rnd),
            children: (c.children ?? []).slice(0, 2).map((g, gi) => ({
              id: `b${bi}-c${ci}-g${gi}`,
              label: String(g.label ?? `Concept ${gi + 1}`),
              count: normalizeCount(g.count, 900, rnd),
            })),
          })),
        })),
        provider: result.provider,
      };
      const a = d.analysis ?? {};
      analysis = {
        title: a.title ?? topic,
        summary: a.summary ?? fallbackAnalysis(topic).summary,
        example: a.example ?? fallbackAnalysis(topic).example,
        relevance: a.relevance ?? fallbackAnalysis(topic).relevance,
        paperCountText: (d.paperCount ?? 1_200_000).toLocaleString("en-US"),
        recommendedPaper: {
          title: a.recommendedPaperTitle ?? fallbackAnalysis(topic).recommendedPaper.title,
          citations: a.recommendedPaperCitations ?? "12.4K",
          journal: a.recommendedPaperJournal,
          year: a.recommendedPaperYear,
        },
        provider: result.provider,
      };
    } else {
      mindmap = fallbackMindmap(topic);
      analysis = fallbackAnalysis(topic);
    }

    /* persist (best-effort) */
    try {
      const project = await getOrCreateUserProject(sessionUser);
      await db.mindMap.create({
        data: {
          projectId: project.id,
          topic,
          graph: JSON.stringify(mindmap),
          analysis: JSON.stringify(analysis),
        },
      });
      await db.searchQuery.create({
        data: { projectId: project.id, query: topic, tool: "topic-map" },
      });
    } catch {
      /* persistence is best-effort */
    }

    return NextResponse.json({ mindmap, analysis });
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Failed to generate mind map";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
