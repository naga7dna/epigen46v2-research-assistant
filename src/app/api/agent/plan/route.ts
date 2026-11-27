import { NextRequest, NextResponse } from "next/server";
import { chatJSON, handoffResponse } from "@/lib/ai";
import { maybeUser } from "@/lib/auth";

export const maxDuration = 120;

type PlanStep = {
  tool?: string;
  title?: string;
  input?: string;
  why?: string;
};

const VALID_TOOLS = [
  "topic",
  "search",
  "related",
  "compare",
  "mindmap",
  "brainstorm",
  "trends",
  "screen",
  "summarize",
  "gap",
  "hypothesis",
  "analyze",
  "dataset",
  "draft",
  "export",
];

function fallbackPlan(goal: string): { steps: PlanStep[]; thinking: string } {
  return {
    steps: [
      { tool: "mindmap", title: "Map the topic", input: goal, why: "Understand the landscape before diving in" },
      { tool: "search", title: "Find key papers", input: goal, why: "Collect the core literature" },
      { tool: "screen", title: "Screen for relevance", input: `Papers relevant to: ${goal}. Include studies with direct evidence; exclude off-topic work.`, why: "Keep only studies that actually answer the goal" },
      { tool: "compare", title: "Compare the studies", input: goal, why: "Extract sample sizes, methods and outcomes side by side" },
      { tool: "draft", title: "Draft the report", input: goal, why: "Turn evidence into a structured document" },
    ],
    thinking: `The user wants: "${goal}". A safe path is to map the topic, search and screen the key literature, compare the studies on concrete dimensions, and finish with a written report.`,
  };
}

/** does the goal explicitly ask for a comparison / table / vs / side-by-side? */
function wantsComparison(goal: string): boolean {
  return /\b(compar\w*|versus|vs\.?|side[- ]by[- ]side|table|difference|differences|against)\b/i.test(goal);
}

/** POST { goal, context } → { steps, thinking } */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      goal?: string;
      context?: { topic?: string; savedPapers?: number; documents?: number; previousRuns?: string[]; datasetProfile?: string };
    };
    const goal = (body.goal ?? "").trim();
    if (!goal) return NextResponse.json({ error: "goal is required" }, { status: 400 });
    const sessionUser = await maybeUser(req);

    const system = `You are the planning module of a research agent inside an academic workspace. Decompose the user's research goal into a short sequence of concrete tool steps. Respond in English only.

Available tools:
- "mindmap": generate a topic map / landscape of a topic (input: a topic phrase)
- "search": search academic papers (input: a focused search query, max ~8 words, derived from the user's goal)
- "related": find papers related to one known paper (input: paper title)
- "compare": build a comparison table of papers on concrete dimensions (input: what to compare, e.g. "SGLT2 inhibitors vs GLP-1 agonists for heart failure: sample size, endpoint, effect size")
- "brainstorm": generate research ideas (input: topic)
- "trends": research-trend analysis (input: topic)
- "screen": screen papers for inclusion against criteria (input: the criteria, derived from what the user asked for)
- "summarize": summarize provided text (input: what to summarize)
- "gap": research gap detection — identifies understudied areas, missing populations, contradictory findings, methodological/dataset limitations; every finding carries an evidence tier and a missing search hit is never called novel (input: the research question)
- "hypothesis": generate structured testable hypotheses with rationale, evidence, mechanism, alternatives, confounders, validation strategy and confidence (input: the research question; best used after "gap" or "search")
- "analyze": run the scientific analysis engine — statistics and ML with assumption checks BEFORE any test is chosen; the AI only interprets, the numbers are computed deterministically (input: the analysis objective; use after "search"/"compare" when the user has data questions)
- "dataset": profile and document the user's ATTACHED CSV/XLSX file — column types, numeric summaries, head of data (input: what to examine in the dataset; the file itself is already attached to the run)
- "draft": write a full document from gathered evidence (input: what the document should cover — restate the user's goal)
- "export": export all findings (input: format hint)

Return JSON: { "thinking": "<2-4 sentences of first-person reasoning about how you will approach this goal>", "steps": [ { "tool": "<one of the tools>", "title": "<short step title>", "input": "<the exact input for that tool>", "why": "<one short sentence why this step helps>" } ] }

Rules:
- Respond in English only. All step titles, inputs and thinking must be in English.
- 4-7 steps; ALWAYS include at least one "search" (the agent needs real papers as evidence) and ALWAYS end with "draft" so results are written into a document.
- After a "search", include a "screen" step whose criteria come from the user's goal (what counts as relevant for them).
- EVERY step's input must be derived from the user's goal wording — self-contained, never "the same topic" or vague references. If the user typed specifics (drugs, outcomes, populations, time ranges, comparison dimensions), carry them into the inputs.
- COMPARISONS: if the goal asks for a comparison, a table, differences or an "X vs Y" view, use TWO OR MORE "compare" steps with DIFFERENT dimension families so the user gets a rich multi-angle comparison, e.g. one step "…: study design, sample size, population" and a second step "…: primary endpoint, effect size, adverse events, cost". Mirror whatever comparison dimensions the user explicitly asked for, and add complementary ones.
- use "gap" when the goal mentions gaps, novelty, understudied areas or what remains unknown; use "hypothesis" when the goal asks for hypotheses, predictions or testable ideas; use "analyze" when the goal mentions data, statistics, models or effect estimation.
- ATTACHED FILE: when the context includes an attached dataset, the FIRST step must be "dataset" (understand the file), include an "analyze" step whose objective references the user's goal and the dataset's columns, and derive comparisons/hypotheses from the actual column names and types given in the profile.`;

    const ctx = body.context ?? {};
    const user = `Goal: "${goal}"
Workspace context: active topic: ${ctx.topic || "(none)"}; ${ctx.savedPapers ?? 0} saved papers; ${ctx.documents ?? 0} documents${ctx.previousRuns?.length ? `; earlier agent goals this session: ${ctx.previousRuns.slice(0, 3).map((g) => `"${g}"`).join(", ")}` : ""}${ctx.datasetProfile ? `

ATTACHED FILE (CSV/XLSX the user uploaded for this run — profile it with "dataset", analyze it with "analyze"):
${ctx.datasetProfile}` : ""}`;

    const result = await chatJSON<{ thinking?: string; steps?: PlanStep[] }>(system, user, {
      maxTokens: 1600,
      userId: sessionUser?.id,
      action: "agent-plan",
      detail: goal,
      preferredModel: sessionUser?.preferredModel,
      bodyFlags: body,
    });

    let plan: { steps: PlanStep[]; thinking: string };
    if (
      result &&
      Array.isArray(result.data.steps) &&
      result.data.steps.length >= 2
    ) {
      plan = {
        thinking: result.data.thinking?.trim() || fallbackPlan(goal).thinking,
        steps: result.data.steps
          .filter((s) => s.tool && VALID_TOOLS.includes(String(s.tool)))
          .slice(0, 7)
          .map((s) => ({
            tool: String(s.tool),
            title: String(s.title ?? s.tool),
            input: String(s.input ?? "").trim() || goal, /* never blank — the user's goal is the input */
            why: String(s.why ?? ""),
          })),
      };
      if (plan.steps.length < 2) plan = fallbackPlan(goal);
    } else {
      plan = fallbackPlan(goal);
    }

    /* ---- hard guarantees the planner model might miss ---- */
    /* 1. a search step (real evidence) before drafting */
    if (!plan.steps.some((s) => s.tool === "search")) {
      plan.steps.unshift({
        tool: "search",
        title: "Find key papers",
        input: goal.slice(0, 120),
        why: "Gather real literature as evidence",
      });
    }
    /* 2. a screen step right after search, criteria from the goal */
    const searchIdx = plan.steps.findIndex((s) => s.tool === "search");
    if (searchIdx >= 0 && !plan.steps.some((s) => s.tool === "screen")) {
      plan.steps.splice(searchIdx + 1, 0, {
        tool: "screen",
        title: "Screen for relevance",
        input: `Papers directly relevant to: ${goal.slice(0, 200)}. Include studies with direct evidence; exclude off-topic work.`,
        why: "Keep only studies that answer the goal",
      });
    }
    /* 3. the run must end by writing the results into a document */
    if (plan.steps[plan.steps.length - 1]?.tool !== "draft") {
      plan.steps.push({
        tool: "draft",
        title: "Write the results into a document",
        input: goal,
        why: "Load every gathered result into a written report",
      });
    }
    /* 4. comparison goals get at least two compare steps with different
     *    dimension families — the user asked for a rich comparison */
    const compareSteps = plan.steps.filter((s) => s.tool === "compare");
    if (wantsComparison(goal) && compareSteps.length < 2) {
      const existing = compareSteps[0]?.input ?? goal;
      const insertAt = Math.max(
        plan.steps.findIndex((s) => s.tool === "compare") + 1,
        plan.steps.findIndex((s) => s.tool === "draft")
      );
      const second: PlanStep = {
        tool: "compare",
        title: "Compare outcomes & safety",
        input: `${existing.split(":")[0]}: primary endpoint, effect size with confidence interval, adverse events, dropout rate`,
        why: "Second comparison angle — outcomes and safety on top of study design",
      };
      const third: PlanStep = {
        tool: "compare",
        title: "Compare methods & quality",
        input: `${existing.split(":")[0]}: study design, blinding, follow-up duration, risk of bias, funding source`,
        why: "Third comparison angle — methodological quality side by side",
      };
      plan.steps.splice(insertAt, 0, second, third);
    }
    /* 5. an attached CSV/XLSX must be understood first and analyzed */
    if (ctx.datasetProfile) {
      if (!plan.steps.some((s) => s.tool === "dataset")) {
        plan.steps.unshift({
          tool: "dataset",
          title: "Understand the attached file",
          input: `Profile the attached dataset for the goal: ${goal.slice(0, 150)}`,
          why: "Know the columns, types and ranges before analyzing",
        });
      } else {
        /* dataset step must come FIRST */
        const di = plan.steps.findIndex((s) => s.tool === "dataset");
        if (di > 0) plan.steps.unshift(...plan.steps.splice(di, 1));
      }
      if (!plan.steps.some((s) => s.tool === "analyze")) {
        const draftIdx = plan.steps.findIndex((s) => s.tool === "draft");
        plan.steps.splice(draftIdx > 0 ? draftIdx : plan.steps.length, 0, {
          tool: "analyze",
          title: "Analyze the attached data",
          input: `Analyze the attached dataset for: ${goal.slice(0, 150)} — descriptive statistics, group comparisons and correlations on the numeric columns`,
          why: "Turn the user's own data into statistical results",
        });
      }
    }
    plan.steps = plan.steps.slice(0, 10); /* keep runs practical */

    return NextResponse.json({ ...plan, provider: result?.provider, model: result?.model });
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Plan failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
