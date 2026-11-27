import { NextRequest, NextResponse } from "next/server";
import { chatJSON, handoffResponse } from "@/lib/ai";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";
import type { ScamperCard } from "@/lib/types";

export const maxDuration = 120;

export const SCAMPER_META: Record<string, { letter: string; title: string; question: string; color: string; icon: string }> = {
  substitute: { letter: "S", title: "Substitute", question: "What elements could be substituted?", color: "red", icon: "Repeat" },
  combine: { letter: "C", title: "Combine", question: "What ideas or components can be combined?", color: "orange", icon: "Link" },
  adapt: { letter: "A", title: "Adapt", question: "How can this be adapted from something else?", color: "yellow", icon: "Wrench" },
  modify: { letter: "M", title: "Modify", question: "What can be modified, magnified, or minified?", color: "green", icon: "SlidersHorizontal" },
  putToOtherUse: { letter: "P", title: "Put to other use", question: "How else can this be used?", color: "blue", icon: "ExternalLink" },
  eliminate: { letter: "E", title: "Eliminate", question: "What can be removed or simplified?", color: "purple", icon: "Scissors" },
  reverse: { letter: "R", title: "Reverse", question: "What if the order or approach were reversed?", color: "pink", icon: "ArrowLeftRight" },
};

const KEYS = Object.keys(SCAMPER_META);

function fallbackCards(topic: string, mode: "Topics" | "Questions"): ScamperCard[] {
  const t = topic.toLowerCase();
  const topicIdea: Record<string, string> = {
    substitute: `Study ${t} in a different population or model system to test generalizability.`,
    combine: `Combine ${t} with complementary data sources to uncover hidden interactions.`,
    adapt: `Adapt methods from a related discipline to study ${t} with fresh analytical tools.`,
    modify: `Shift the granularity of analysis in ${t} — e.g. from bulk to single-element resolution.`,
    putToOtherUse: `Use the datasets from ${t} to power predictive tools in an applied setting.`,
    eliminate: `Remove the most resource-intensive step in current ${t} workflows and test leaner designs.`,
    reverse: `Flip the usual hypothesis in ${t} and investigate the opposite mechanism.`,
  };
  const questionIdea: Record<string, string> = {
    substitute: `What if ${t} were studied in an entirely different context — would the findings hold?`,
    combine: `How do multiple factors in ${t} interact rather than act in isolation?`,
    adapt: `Can frameworks from adjacent fields better explain patterns in ${t}?`,
    modify: `Would changing the scale or resolution of ${t} analyses reveal new structure?`,
    putToOtherUse: `Could existing ${t} datasets answer questions they were never designed for?`,
    eliminate: `Which assumptions in current ${t} research could be dropped without loss of rigor?`,
    reverse: `What would we expect to see if the dominant explanation for ${t} were wrong?`,
  };
  return KEYS.map((k) => ({
    key: k,
    ...SCAMPER_META[k],
    idea: (mode === "Topics" ? topicIdea : questionIdea)[k],
  }));
}

type AICard = { key?: string; idea?: string };

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { topic?: string; mode?: "Topics" | "Questions" };
    const topic = (body.topic ?? "").trim();
    const mode = body.mode === "Questions" ? "Questions" : "Topics";
    if (!topic) {
      return NextResponse.json({ error: "topic is required" }, { status: 400 });
    }
    const sessionUser = await maybeUser(req);

    const system = `You are a research ideation engine using the SCAMPER method. Given a research topic, generate one creative, specific research ${mode === "Topics" ? "topic idea" : "research question"} for each SCAMPER letter.

Return JSON: { "cards": [ { "key": "substitute"|"combine"|"adapt"|"modify"|"putToOtherUse"|"eliminate"|"reverse", "idea": "<one concrete, domain-specific idea in 1-2 sentences>" } ] }

Rules:
- Include exactly one card per key (7 cards total, in this order: substitute, combine, adapt, modify, putToOtherUse, eliminate, reverse).
- Ideas must be specific to the given topic, using its real terminology.
- ${mode === "Topics" ? "Ideas are phrased as research topics." : "Ideas are phrased as research questions."}`;

    const user = `Research topic: "${topic}"\nMode: ${mode}`;

    const result = await chatJSON<{ cards?: AICard[] }>(system, user, {
      maxTokens: 1800,
      userId: sessionUser?.id,
      action: "brainstorm",
      detail: topic,
      preferredModel: sessionUser?.preferredModel,
      bodyFlags: body,
    });

    let cards: ScamperCard[];
    if (result && Array.isArray(result.data.cards) && result.data.cards.length >= 5) {
      const byKey = new Map<string, string>();
      for (const c of result.data.cards) {
        if (c.key && c.idea && SCAMPER_META[c.key]) {
          byKey.set(c.key, String(c.idea));
        }
      }
      cards = KEYS.map((k) => ({
        key: k,
        ...SCAMPER_META[k],
        idea: byKey.get(k) ?? fallbackCards(topic, mode)[KEYS.indexOf(k)].idea,
      }));
    } else {
      cards = fallbackCards(topic, mode);
    }

    try {
      const project = await getOrCreateUserProject(sessionUser);
      await db.searchQuery.create({
        data: { projectId: project.id, query: topic, tool: "brainstorm" },
      });
    } catch {
      /* best-effort */
    }

    return NextResponse.json({ cards, mode });
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Brainstorm failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
