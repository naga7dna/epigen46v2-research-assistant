import { NextRequest, NextResponse } from "next/server";
import { chatJSON, handoffResponse } from "@/lib/ai";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";

export const maxDuration = 120;

type Outline = {
  topic: string;
  sections: { heading: string; points: string[] }[];
};

function fallbackOutline(topic: string): Outline {
  return {
    topic,
    sections: [
      { heading: "Introduction", points: [`Motivation for studying ${topic}`, "Problem statement and scope", "Contribution summary"] },
      { heading: "Background & Related Work", points: ["Foundational literature", "Recent methodological advances", "Gaps in current knowledge"] },
      { heading: "Methodology", points: ["Study design and data sources", "Analytical framework", "Validation strategy"] },
      { heading: "Results", points: ["Main findings", "Secondary analyses", "Robustness checks"] },
      { heading: "Discussion", points: ["Interpretation of results", "Limitations", "Comparison with prior work"] },
      { heading: "Conclusion & Future Work", points: ["Key takeaways", "Open questions", "Next research steps"] },
    ],
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { topic?: string; papers?: string[] };
    const topic = (body.topic ?? "").trim();
    if (!topic) {
      return NextResponse.json({ error: "topic is required" }, { status: 400 });
    }
    const sessionUser = await maybeUser(req);

    const system = `You are an academic outline generator. Given a research topic${body.papers && body.papers.length ? " and a set of saved papers" : ""}, produce a paper outline.

Return JSON: { "sections": [ { "heading": "<section title>", "points": ["<bullet point>", "<bullet point>", "<bullet point>"] } ] }

Rules: 5-7 sections from Introduction to Conclusion; 2-4 specific points per section tied to the topic's domain.`;

    const user = `Topic: "${topic}"${body.papers?.length ? `\nSaved papers to incorporate:\n- ${body.papers.slice(0, 8).join("\n- ")}` : ""}`;

    const result = await chatJSON<{ sections?: { heading?: string; points?: string[] }[] }>(system, user, {
      maxTokens: 1600,
      userId: sessionUser?.id,
      action: "outline",
      detail: topic,
      preferredModel: sessionUser?.preferredModel,
      bodyFlags: body,
    });

    let outline: Outline;
    if (result && Array.isArray(result.data.sections) && result.data.sections.length >= 4) {
      outline = {
        topic,
        sections: result.data.sections
          .filter((s) => s.heading)
          .slice(0, 8)
          .map((s) => ({
            heading: String(s.heading),
            points: (s.points ?? []).slice(0, 4).map((p) => String(p)),
          })),
      };
    } else {
      outline = fallbackOutline(topic);
    }

    try {
      const project = await getOrCreateUserProject(sessionUser);
      await db.note.create({
        data: {
          projectId: project.id,
          title: `Outline — ${topic}`,
          kind: "outline",
          content: JSON.stringify(outline),
        },
      });
    } catch {
      /* best-effort */
    }

    return NextResponse.json({ outline });
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Outline failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
