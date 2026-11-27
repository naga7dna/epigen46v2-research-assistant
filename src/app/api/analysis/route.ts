import { NextRequest, NextResponse } from "next/server";
import { chatAI, handoffResponse } from "@/lib/ai";
import { maybeUser } from "@/lib/auth";

export const maxDuration = 120;

/** POST: short AI description of a subtopic clicked inside the topic map. */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { subtopic?: string; topic?: string };
    const subtopic = (body.subtopic ?? "").trim();
    const topic = (body.topic ?? "").trim();
    if (!subtopic) {
      return NextResponse.json({ error: "subtopic required" }, { status: 400 });
    }
    const sessionUser = await maybeUser(req);

    const system = `You are an academic topic annotator. In 2-3 sentences, describe the subtopic in the context of the parent research topic: what it covers, how researchers study it, and why it matters. Plain text, no markdown.`;
    const user = `Parent topic: "${topic || subtopic}"\nSubtopic: "${subtopic}"`;

    const result = await chatAI(
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      {
        maxTokens: 300,
        userId: sessionUser?.id,
        action: "analysis",
        detail: subtopic,
        preferredModel: sessionUser?.preferredModel,
        bodyFlags: body,
      }
    );

    const description =
      result?.text?.trim() ||
      `${subtopic} is a key facet of ${topic || "this research area"}. Researchers typically examine it through empirical studies, reviews, and methodological work, and it connects directly to the broader questions of the field.`;

    return NextResponse.json({ description });
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Analysis failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
