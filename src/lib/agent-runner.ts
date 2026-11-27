/**
 * Research Agent runner — module level, OUTSIDE React.
 *
 * Full Agent mode switches the workspace to each tool's view while a step
 * runs; that unmounts AgentView, so the run loop cannot live in component
 * state (it would die on the first view switch). Instead the loop lives here
 * and writes progress into the zustand store, which AgentView renders
 * whenever it is mounted.
 */

import { useEpigenStore } from "./store";
import { apiPost } from "./client-ai";
import { executeStep } from "./pipeline-engine";
import type {
  AgentChatMessage,
  AgentCycleState,
  AgentPlan,
  AgentStep,
  AgentStepLog,
  CompareTableData,
  Paper,
  PipelineToolId,
  ViewKind,
} from "./types";

/* which workspace tab each agent tool lives in */
const TOOL_VIEW: Partial<Record<PipelineToolId, ViewKind>> = {
  mindmap: "topic-map",
  topic: "topic-map",
  search: "search-papers",
  related: "related-papers",
  compare: "compare-papers",
  brainstorm: "brainstorm",
  trends: "trends",
  screen: "review",
  summarize: "review",
  note: "review",
  outline: "write",
  draft: "write",
  document: "write",
  output: "write",
  gap: "agent",
  hypothesis: "agent",
  analyze: "agent",
  export: "export",
};

function patchCycle(i: number, patch: Partial<AgentCycleState>) {
  useEpigenStore.getState().setAgentCycles((cs) => cs.map((c, idx) => (idx === i ? { ...c, ...patch } : c)));
}

function patchStep(i: number, si: number, patch: Partial<AgentStepLog>) {
  useEpigenStore
    .getState()
    .setAgentCycles((cs) =>
      cs.map((c, idx) =>
        idx === i ? { ...c, steps: c.steps.map((s, j) => (j === si ? { ...s, ...patch } : s)) } : c
      )
    );
}

let running = false;

export function isAgentRunning(): boolean {
  return running;
}

/** ChatGPT-style quick answer: one grounded chat call, no pipeline. */
async function quickAnswer(question: string, dataset: import("./dataset-parse").ParsedDataset | null): Promise<void> {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  /* optimistic bubble so the user sees their question immediately */
  useEpigenStore.getState().setAgentChat((m) => [
    ...m,
    { id, question, answer: "", papers: [], at: Date.now() },
  ]);
  try {
    const history = useEpigenStore
      .getState()
      .agentChat.filter((m) => m.answer)
      .slice(-6)
      .map((m) => ({ role: "user" as const, content: m.question }));
    const data = await apiPost<{
      answer?: string;
      papers?: AgentChatMessage["papers"];
      error?: string;
    }>("/api/agent/chat", {
      question,
      history,
      datasetProfile: dataset?.profileText,
    });
    useEpigenStore.getState().setAgentChat((m) =>
      m.map((msg) =>
        msg.id === id
          ? {
              ...msg,
              answer: data.answer ?? `Sorry — ${data.error ?? "the answer failed"}.`,
              papers: data.papers ?? [],
              datasetSummary: dataset ? `${dataset.name}: ${dataset.rowCount} rows × ${dataset.columnCount} columns` : undefined,
            }
          : msg
      )
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "The answer failed";
    useEpigenStore.getState().setAgentChat((m) =>
      m.map((x) => (x.id === id ? { ...x, answer: `Sorry — ${msg}.` } : x))
    );
  } finally {
    /* the attachment was consumed by this question */
    if (dataset) useEpigenStore.getState().setAgentDataset(null);
  }
}

/** Launch a run. Callers: AgentView (Run button / examples / retry callback).
 *
 * fullAgent=true  → the full pipeline: plan → steps (opening each tab) → report
 * fullAgent=false → ChatGPT-style: one grounded answer with real papers,
 *                   rendered as a chat bubble in the agent view */
export async function startAgentRun(goal: string, fullAgent: boolean): Promise<void> {
  const trimmed = goal.trim();
  if (!trimmed || running) return;
  running = true;

  const store = useEpigenStore.getState();
  store.setAgentBusy(true);
  store.setLastAgentGoal(trimmed);

  /* the attached CSV/XLSX (if any) — parsed in the browser before this call */
  const dataset = store.agentDataset;

  if (!fullAgent) {
    await quickAnswer(trimmed, dataset);
    return;
  }

  const cycle: AgentCycleState = {
    goal: trimmed,
    phase: "planning",
    planThinking: "",
    steps: [],
    fullAgent,
  };
  store.setAgentCycles((cs) => [...cs, cycle]);
  /* patchCycle computes from the CURRENT array; the index of the new cycle is
   * the pre-append length (same trick the old component version used) */
  const i = useEpigenStore.getState().agentCycles.length - 1;

  /* persist the run shell */
  let runId: string | null = null;
  try {
    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ goal: trimmed, status: "running", log: [] }),
    });
    const data = await res.json();
    if (res.ok && data.run) {
      runId = data.run.id;
      useEpigenStore.getState().upsertAgentRun(data.run);
    }
  } catch {
    /* persistence is best-effort */
  }

  try {
    /* 1. plan */
    const storeNow = useEpigenStore.getState();
    const planStarted = Date.now();
    const planData = await apiPost<AgentPlan & { error?: string }>("/api/agent/plan", {
      goal: trimmed,
      context: {
        topic: storeNow.topic,
        savedPapers: storeNow.savedPapers.length,
        documents: storeNow.documents.length,
        previousRuns: storeNow.agentRuns.slice(0, 3).map((r) => r.goal),
        datasetProfile: dataset?.profileText,
      },
    });
    if (planData.error || !planData.steps?.length) {
      throw new Error(planData.error ?? "Could not build a plan");
    }
    patchCycle(i, {
      planThinking: planData.thinking ?? "",
      planSeconds: Math.round((Date.now() - planStarted) / 1000),
      phase: "executing",
      steps: planData.steps.map((s) => ({ step: s, status: "queued" as const })),
    });

    /* 2. execute steps sequentially. The attached CSV/XLSX rides along in
     * upstream[0] so the dataset/analyze/draft tools all see it. */
    const upstream: Record<string, unknown>[] = [];
    if (dataset) upstream.push({ dataset });
    let documentId: string | null = null;
    let docTitle: string | undefined;
    let hadDraft = false;
    const logs: AgentStepLog[] = [];

    for (let si = 0; si < planData.steps.length; si++) {
      const step: AgentStep = planData.steps[si];
      patchStep(i, si, { status: "running" });

      /* FULL AGENT: open the tab where this tool lives so the user watches
       * the workspace fill with values; gap/hypothesis/analyze narrate here */
      const stepView = TOOL_VIEW[step.tool];
      if (fullAgent && stepView) {
        const st = useEpigenStore.getState();
        if (st.view !== stepView) st.setView(stepView);
      }

      const started = Date.now();
      try {
        const outcome = await executeStep({ tool: step.tool, input: step.input, title: step.title }, upstream as never[]);
        upstream.push(outcome.data);
        if (outcome.data.documentId) {
          documentId = outcome.data.documentId;
          docTitle = outcome.data.docTitle;
        }
        if (step.tool === "draft") hadDraft = true;

        /* ALWAYS load the step's values into the store (not only in Full
         * Agent mode): the workspace tabs must contain the real results */
        {
          const st = useEpigenStore.getState();
          const d = outcome.data;
          if (d.mindmap) st.setMindmap(d.mindmap);
          if (d.compare) st.setCompareTable(d.compare);
          if (d.gap) st.setGapReport(d.gap);
          if (d.hypotheses) st.setHypothesisReport(d.hypotheses);
          if (d.papers?.length && (step.tool === "search" || step.tool === "related")) {
            st.setPapers(d.papers);
            /* auto-save the found papers into the project so the Review tab
             * (screening) has studies to work with — the agent must produce
             * results into each stage, not only display them. One POST per
             * paper (the API upserts by title) */
            for (const p of d.papers.slice(0, 10)) {
              try {
                const res = await fetch("/api/project", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(p),
                });
                if (!res.ok) break; /* endpoint trouble — stop hammering */
              } catch {
                break;
              }
            }
            useEpigenStore.getState().refreshProject();
          }
        }

        const log: AgentStepLog = {
          step,
          status: "done",
          summary: outcome.summary,
          artifacts: outcome.artifacts,
          durationMs: Date.now() - started,
        };
        logs.push(log);
        patchStep(i, si, log);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Step failed";
        const log: AgentStepLog = { step, status: "error", error: msg, durationMs: Date.now() - started };
        logs.push(log);
        patchStep(i, si, log);
        /* a failed step shouldn't kill the whole run — continue */
      }
    }

    /* 3. final report if the plan didn't already draft one */
    if (!hadDraft) {
      patchCycle(i, { phase: "reporting" });
      if (fullAgent) {
        const st = useEpigenStore.getState();
        if (st.view !== "agent") st.setView("agent");
      }
      try {
        const papers = upstream.flatMap((u) => (u as { papers?: Paper[] }).papers ?? []);
        const compareTables = upstream
          .map((u) => (u as { compare?: CompareTableData | null }).compare ?? null)
          .filter((t): t is CompareTableData => !!t);
        const compare = compareTables.at(-1) ?? null;
        const gap = (upstream.find((u) => (u as { gap?: unknown }).gap) as { gap?: unknown } | undefined)?.gap ?? undefined;
        const hypotheses =
          (upstream.find((u) => (u as { hypotheses?: unknown }).hypotheses) as { hypotheses?: unknown } | undefined)
            ?.hypotheses ?? undefined;
        const analysis =
          (upstream.find((u) => (u as { analysis?: unknown }).analysis) as { analysis?: unknown } | undefined)
            ?.analysis ?? undefined;
        const report = await apiPost<{ html?: string; documentId?: string; error?: string }>("/api/agent/report", {
          goal: trimmed,
          artifacts: {
            topic: useEpigenStore.getState().topic,
            papers,
            compare,
            compares: compareTables,
            mindmap: useEpigenStore.getState().mindmap,
            gap,
            hypotheses,
            analysis,
            dataset: dataset
              ? {
                  name: dataset.name,
                  rowCount: dataset.rowCount,
                  columnCount: dataset.columnCount,
                  columns: dataset.columns,
                  rows: dataset.rows.slice(0, 8),
                  profileText: dataset.profileText,
                }
              : undefined,
            summaries: logs.filter((l) => l.status === "done").map((l) => l.summary ?? ""),
          },
        });
        if (report.documentId) {
          documentId = report.documentId;
          docTitle = `Agent report — ${trimmed.slice(0, 60)}`;
          try {
            const res = await fetch(`/api/documents/${documentId}`);
            const dd = await res.json();
            if (dd.document) useEpigenStore.getState().upsertDocument(dd.document);
          } catch {
            /* best effort */
          }
        }
      } catch {
        /* report is best-effort */
      }
    }

    patchCycle(i, { phase: "done", documentId, docTitle });

    /* the run is over — bring the user back to the Research Agent view with
     * the full output (steps, results panels, links to the document) */
    {
      const st = useEpigenStore.getState();
      if (st.view !== "agent") st.setView("agent");
      /* the attachment was consumed by this run */
      if (dataset) st.setAgentDataset(null);
    }

    /* 4. persist the finished run */
    if (runId) {
      try {
        const res = await fetch("/api/agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: runId, goal: trimmed, status: "done", log: logs, documentId }),
        });
        const data = await res.json();
        if (res.ok && data.run) useEpigenStore.getState().upsertAgentRun(data.run);
      } catch {
        /* best effort */
      }
    }

    /* refresh documents + project counters */
    fetch("/api/documents")
      .then((r) => r.json())
      .then((d) => useEpigenStore.getState().setDocuments(d.documents ?? []))
      .catch(() => {});
    useEpigenStore.getState().refreshProject();
  } catch (e) {
    const msg = e instanceof Error ? e.message : "The agent run failed";
    patchCycle(i, { phase: "error", error: msg });
    if (runId) {
      fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: runId, goal: trimmed, status: "error", log: [] }),
      }).catch(() => {});
    }
  } finally {
    running = false;
    useEpigenStore.getState().setAgentBusy(false);
  }
}
