import { NextRequest, NextResponse } from "next/server";
import { chatAI, handoffResponse } from "@/lib/ai";
import { maybeUser } from "@/lib/auth";
import { TRENDS } from "@/lib/trends-data";

export const maxDuration = 120;

/* ------------------------------ AI synthesis ------------------------------ */

const synthesisCache = new Map<string, string>();

function fallbackSynthesis(topic: string): string {
  const trend = TRENDS.find((t) => t.topic === topic);
  if (!trend) return "";
  const inst = trend.institutions.slice(0, 3).join(", ");
  return `The year-over-year growth in ${trend.topic.toLowerCase()} was ${trend.growthText}. Driving institutions in this field include ${inst}. Key themes span ${trend.themes
    .slice(0, 3)
    .map((th) => th.label)
    .join(", ")}, with the most-cited recent work focusing on ${trend.topPapers[0].title.toLowerCase()}.`;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { topic?: string };
    const topic = (body.topic ?? "").trim();
    if (!topic) {
      return NextResponse.json({ error: "topic is required" }, { status: 400 });
    }
    const trend = TRENDS.find((t) => t.topic === topic);
    if (!trend) {
      return NextResponse.json({ error: "unknown trend" }, { status: 404 });
    }

    const cached = synthesisCache.get(topic);
    if (cached) return NextResponse.json({ synthesis: cached });

    const sessionUser = await maybeUser(req);

    const system = `You are an AI research-trend analyst. Write a 2-3 sentence synthesis of why a research field is surging. Mention the growth stat, 2-3 leading institutions, and the dominant themes. Plain text only, no markdown.`;
    const user = `Field: "${trend.topic}". Year-over-year growth: ${trend.growthText} (${trend.prevPapers.toLocaleString()} → ${trend.currentPapers.toLocaleString()} papers). Top institutions: ${trend.institutions.slice(0, 3).join(", ")}. Themes: ${trend.themes.map((t) => t.label).join(", ")}. Most cited paper: "${trend.topPapers[0].title}" (${trend.topPapers[0].citations} citations).`;

    const result = await chatAI(
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      {
        maxTokens: 300,
        userId: sessionUser?.id,
        action: "trends",
        detail: topic,
        preferredModel: sessionUser?.preferredModel,
        bodyFlags: body,
      }
    );

    const synthesis = result?.text?.trim() || fallbackSynthesis(topic);
    synthesisCache.set(topic, synthesis);
    return NextResponse.json({ synthesis });
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Synthesis failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ trends: TRENDS, refreshed: "OCT 26, 2026" });
}
