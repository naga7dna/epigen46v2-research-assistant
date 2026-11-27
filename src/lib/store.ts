"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type {
  AITrace,
  AgentChatMessage,
  AgentCycleState,
  AgentRunSummary,
  AuthUser,
  CompareTableData,
  DocSummary,
  GapReport,
  HypothesisReport,
  MapStyle,
  MindMapData,
  ModelInfo,
  OwnKeyInfo,
  Paper,
  PipelineSummary,
  ProjectStats,
  ProjectSummary,
  ScamperCard,
  TopicAnalysis,
  ViewKind,
} from "./types";

export type SidebarMode = "expanded" | "rail";

type EpigenStore = {
  /* navigation */
  view: ViewKind;
  setView: (v: ViewKind) => void;

  /* auth */
  user: AuthUser | null;
  models: ModelInfo[];
  ownKeys: OwnKeyInfo[];
  lastUserId: string | null;
  setUser: (u: AuthUser | null) => void;
  setModels: (m: ModelInfo[]) => void;
  setOwnKeys: (k: OwnKeyInfo[]) => void;
  refreshAuth: () => Promise<AuthUser | null>;

  /* sidebar: expanded (full) or rail (icons-only, hover to expand) */
  sidebarMode: SidebarMode;
  setSidebarMode: (m: SidebarMode) => void;
  toggleSidebarMode: () => void;
  sidebarPinned: boolean;
  setSidebarPinned: (b: boolean) => void;

  /* active research topic */
  topic: string;
  setTopic: (t: string) => void;

  /* topic map */
  mindmap: MindMapData | null;
  mindmapLoading: boolean;
  mindmapError: string | null;
  selectedNodeLabel: string | null;
  mapStyle: MapStyle;
  setMindmap: (m: MindMapData | null) => void;
  setMindmapLoading: (b: boolean) => void;
  setMindmapError: (e: string | null) => void;
  selectNode: (label: string | null) => void;
  setMapStyle: (s: MapStyle) => void;

  /* topic analysis (right panel of topic map) */
  analysis: TopicAnalysis | null;
  analysisLoading: boolean;
  setAnalysis: (a: TopicAnalysis | null) => void;
  setAnalysisLoading: (b: boolean) => void;

  /* search papers */
  papersQuery: string;
  papers: Paper[];
  papersLoading: boolean;
  papersSearched: boolean;
  setPapersQuery: (q: string) => void;
  setPapers: (p: Paper[]) => void;
  setPapersLoading: (b: boolean) => void;
  setPapersSearched: (b: boolean) => void;

  /* related papers */
  relatedSeed: { title: string; abstract?: string } | null;
  relatedPapers: Paper[];
  relatedLoading: boolean;
  setRelatedSeed: (s: { title: string; abstract?: string } | null) => void;
  setRelatedPapers: (p: Paper[]) => void;
  setRelatedLoading: (b: boolean) => void;

  /* compare papers (Elicit-style) */
  comparePrompt: string;
  compareTable: CompareTableData | null;
  compareLoading: boolean;
  compareError: string | null;
  setComparePrompt: (p: string) => void;
  setCompareTable: (
    t:
      | CompareTableData
      | null
      | ((prev: CompareTableData | null) => CompareTableData | null)
  ) => void;
  setCompareLoading: (b: boolean) => void;
  setCompareError: (e: string | null) => void;
  goToCompare: (prompt: string) => void;

  /* research agent: gap & hypothesis results */
  gapReport: GapReport | null;
  hypothesisReport: HypothesisReport | null;
  setGapReport: (g?: GapReport | null) => void;
  setHypothesisReport: (h?: HypothesisReport | null) => void;

  /* research agent: LIVE run state — owned by agent-runner (module level, so
   * the run survives view switches in Full Agent mode); AgentView renders it */
  agentBusy: boolean;
  agentCycles: AgentCycleState[];
  setAgentBusy: (b: boolean) => void;
  setAgentCycles: (cycles: AgentCycleState[] | ((prev: AgentCycleState[]) => AgentCycleState[])) => void;
  /* dataset the user attached to the next agent run (CSV/XLSX, parsed
   * client-side in dataset-parse.ts) — consumed when the run starts */
  agentDataset: import("./dataset-parse").ParsedDataset | null;
  setAgentDataset: (d: import("./dataset-parse").ParsedDataset | null) => void;
  /* ChatGPT-style quick answers (non-Full-Agent mode): question + answer
   * pairs with the research papers the answer cited */
  agentChat: AgentChatMessage[];
  setAgentChat: (m: AgentChatMessage[] | ((prev: AgentChatMessage[]) => AgentChatMessage[])) => void;

  /* brainstorm */
  brainstormTopic: string;
  brainstormMode: "Topics" | "Questions";
  scamperCards: ScamperCard[];
  brainstormLoading: boolean;
  brainstormHistory: string[];
  setBrainstormTopic: (t: string) => void;
  setBrainstormMode: (m: "Topics" | "Questions") => void;
  setScamperCards: (c: ScamperCard[]) => void;
  setBrainstormLoading: (b: boolean) => void;
  pushBrainstormHistory: (t: string) => void;

  /* trends */
  trendDetailRank: number | null;
  openTrendDetail: (rank: number | null) => void;

  /* write stage outline */
  outline: { topic: string; sections: { heading: string; points: string[] }[] } | null;
  outlineLoading: boolean;
  setOutline: (o: { topic: string; sections: { heading: string; points: string[] }[] } | null) => void;
  setOutlineLoading: (b: boolean) => void;

  /* project */
  project: ProjectStats;
  savedPapers: Paper[];
  notesCount: number;
  setProject: (p: ProjectStats) => void;
  setSavedPapers: (p: Paper[]) => void;
  setNotesCount: (n: number) => void;
  refreshProject: () => Promise<void>;
  setSavedPaperScreen: (
    paperId: string,
    screenStatus: "included" | "excluded" | "maybe" | null,
    screenNote?: string
  ) => void;
  removeSavedPaper: (paperId: string) => void;

  /* multiple projects per user (TopBar workspace dropdown) */
  projects: ProjectSummary[];
  activeProjectId: string | null;
  projectSwitchAt: number;
  loadProjects: () => Promise<void>;
  createProject: (name: string) => Promise<boolean>;
  switchProject: (id: string) => Promise<void>;
  deleteProject: (id: string) => Promise<boolean>;
  /** reset all per-project state + reload everything from the (new) active project */
  activateProjectFresh: () => Promise<void>;

  /* AI thinking trace (ChatGPT/Gemini style activity feed) */
  aiTraces: AITrace[];
  addAITrace: (t: AITrace) => void;
  clearAITraces: () => void;
  aiTraceOpen: boolean;
  setAiTraceOpen: (b: boolean) => void;

  /* Write: documents */
  documents: DocSummary[];
  currentDocId: string | null;
  setDocuments: (d: DocSummary[]) => void;
  setCurrentDocId: (id: string | null) => void;
  upsertDocument: (d: DocSummary) => void;
  removeDocument: (id: string) => void;

  /* Research agent */
  agentRuns: AgentRunSummary[];
  setAgentRuns: (r: AgentRunSummary[]) => void;
  upsertAgentRun: (r: AgentRunSummary) => void;
  lastAgentGoal: string;
  setLastAgentGoal: (g: string) => void;

  /* Design: pipelines */
  pipelines: PipelineSummary[];
  setPipelines: (p: PipelineSummary[]) => void;
  currentPipelineId: string | null;
  setCurrentPipelineId: (id: string | null) => void;

  /* global helpers */
  goToSearch: (query: string) => void;
  openDocument: (docId: string) => void;

  /* ---- browser-style back/forward (Req 6) ---- */
  navHistory: ViewKind[];
  navIndex: number;
  goBack: () => void;
  goForward: () => void;
  resetNavHistory: () => void;

  /* ---- login gate: ask on search, never on open (Req 4) ---- */
  loginGate: { open: boolean; reason: string | null; retry: (() => void) | null };
  /** once the user chose "continue as guest", searches run without asking again */
  gateDismissed: boolean;
  /** reason + retry; guest-dismissal is bypassed with forced=true (explicit
   *  "Sign in" buttons must always show the form) */
  openLoginGate: (reason: string, retry?: () => void, forced?: boolean) => void;
  closeLoginGate: (asGuest?: boolean) => void;
};

export const useEpigenStore = create<EpigenStore>()(
  persist(
    (set, get) => ({
  view: "landing",
  /* every setView pushes here — powers the back/forward buttons (Req 6) */
  navHistory: [],
  navIndex: -1,
  setView: (v) => {
    const { view: cur, navHistory, navIndex } = get();
    if (v === cur) return;
    const base = navHistory.length ? navHistory.slice(0, navIndex + 1) : [cur];
    set({ view: v, navHistory: [...base, v], navIndex: base.length });
  },
  goBack: () => {
    const { navHistory, navIndex } = get();
    if (navIndex <= 0) return;
    const i = navIndex - 1;
    set({ view: navHistory[i], navIndex: i });
  },
  goForward: () => {
    const { navHistory, navIndex } = get();
    if (navIndex >= navHistory.length - 1) return;
    const i = navIndex + 1;
    set({ view: navHistory[i], navIndex: i });
  },
  resetNavHistory: () => {
    const cur = get().view;
    set({ navHistory: cur ? [cur] : [], navIndex: cur ? 0 : -1 });
  },

  /* ---- login gate (Req 4) ---- */
  loginGate: { open: false, reason: null, retry: null },
  gateDismissed: false,
  openLoginGate: (reason, retry, forced) => {
    const s = get();
    /* signed in, or already chose guest (unless forced) → run the action */
    if ((s.user || s.gateDismissed) && !forced) {
      retry?.();
      return;
    }
    set({ loginGate: { open: true, reason, retry: retry ?? null } });
  },
  closeLoginGate: (asGuest) => {
    set({
      loginGate: { open: false, reason: null, retry: null },
      ...(asGuest ? { gateDismissed: true } : {}),
    });
  },

  user: null,
  models: [],
  ownKeys: [],
  /* id of the last signed-in user (persisted) — lets us detect identity
     changes vs simple page reloads when restoring navigation state */
  lastUserId: null as string | null,
  setUser: (u) => set({ user: u, ...(u ? { lastUserId: u.id } : { lastUserId: null }) }),
  setModels: (m) => set({ models: m }),
  setOwnKeys: (k) => set({ ownKeys: k }),
  refreshAuth: async () => {
    try {
      const res = await fetch("/api/auth/me");
      if (!res.ok) {
        /* signed out (or session expired): reset navigation when the identity
           actually changed — a page reload keeps the same lastUserId */
        const prev = get().lastUserId;
        set({ user: null, models: [], ownKeys: [], lastUserId: null });
        if (prev) set({ view: "landing", sidebarMode: "expanded", navHistory: [], navIndex: -1 });
        return null;
      }
      const data = (await res.json()) as {
        user: AuthUser;
        models: ModelInfo[];
        ownKeys: OwnKeyInfo[];
      };
      const prev = get().lastUserId;
      set({ user: data.user, models: data.models ?? [], ownKeys: data.ownKeys ?? [], lastUserId: data.user.id });
      /* different account signed in → start fresh on the landing page */
      if (prev && prev !== data.user.id) set({ view: "landing", sidebarMode: "expanded" });
      return data.user;
    } catch {
      set({ user: null });
      return null;
    }
  },

  sidebarMode: "expanded",
  setSidebarMode: (m) => set({ sidebarMode: m }),
  toggleSidebarMode: () =>
    set((s) => ({ sidebarMode: s.sidebarMode === "expanded" ? "rail" : "expanded" })),
  sidebarPinned: false,
  setSidebarPinned: (b) => set({ sidebarPinned: b }),

  topic: "",
  setTopic: (t) => set({ topic: t }),

  mindmap: null,
  mindmapLoading: false,
  mindmapError: null,
  selectedNodeLabel: null,
  setMindmap: (m) => set({ mindmap: m }),
  setMindmapLoading: (b) => set({ mindmapLoading: b }),
  setMindmapError: (e) => set({ mindmapError: e }),
  selectNode: (label) => set({ selectedNodeLabel: label }),
  mapStyle: "cluster",
  setMapStyle: (s) => set({ mapStyle: s }),

  analysis: null,
  analysisLoading: false,
  setAnalysis: (a) => set({ analysis: a }),
  setAnalysisLoading: (b) => set({ analysisLoading: b }),

  papersQuery: "",
  papers: [],
  papersLoading: false,
  papersSearched: false,
  setPapersQuery: (q) => set({ papersQuery: q }),
  setPapers: (p) => set({ papers: p }),
  setPapersLoading: (b) => set({ papersLoading: b }),
  setPapersSearched: (b) => set({ papersSearched: b }),

  relatedSeed: null,
  relatedPapers: [],
  relatedLoading: false,
  setRelatedSeed: (s) => set({ relatedSeed: s }),
  setRelatedPapers: (p) => set({ relatedPapers: p }),
  setRelatedLoading: (b) => set({ relatedLoading: b }),

  comparePrompt: "",
  compareTable: null,
  compareLoading: false,
  compareError: null,
  setComparePrompt: (p) => set({ comparePrompt: p }),
  setCompareTable: (t) =>
    set((s) => ({
      compareTable:
        typeof t === "function"
          ? (t as (prev: CompareTableData | null) => CompareTableData | null)(s.compareTable)
          : t,
    })),
  setCompareLoading: (b) => set({ compareLoading: b }),
  setCompareError: (e) => set({ compareError: e }),
  goToCompare: (prompt) =>
    set({
      comparePrompt: prompt,
      compareTable: null,
      compareError: null,
      view: "compare-papers",
    }),

  /* research agent: gap & hypothesis results (set by pipeline/agent runs) */
  gapReport: null,
  hypothesisReport: null,
  setGapReport: (g) => set({ gapReport: g ?? null }),
  setHypothesisReport: (h) => set({ hypothesisReport: h ?? null }),

  /* research agent: live run state (module-level runner writes, AgentView reads) */
  agentBusy: false,
  agentCycles: [],
  setAgentBusy: (b) => set({ agentBusy: b }),
  setAgentCycles: (cycles) =>
    set((s) => ({ agentCycles: typeof cycles === "function" ? cycles(s.agentCycles) : cycles })),
  agentDataset: null,
  setAgentDataset: (d) => set({ agentDataset: d }),
  agentChat: [],
  setAgentChat: (m) => set((s) => ({ agentChat: typeof m === "function" ? m(s.agentChat) : m })),

  brainstormTopic: "",
  brainstormMode: "Topics",
  scamperCards: [],
  brainstormLoading: false,
  brainstormHistory: [],
  setBrainstormTopic: (t) => set({ brainstormTopic: t }),
  setBrainstormMode: (m) => set({ brainstormMode: m }),
  setScamperCards: (c) => set({ scamperCards: c }),
  setBrainstormLoading: (b) => set({ brainstormLoading: b }),
  pushBrainstormHistory: (t) =>
    set((s) => ({
      brainstormHistory: [t, ...s.brainstormHistory.filter((h) => h !== t)].slice(0, 12),
    })),

  trendDetailRank: null,
  openTrendDetail: (rank) => set({ trendDetailRank: rank }),

  outline: null,
  outlineLoading: false,
  setOutline: (o) => set({ outline: o }),
  setOutlineLoading: (b) => set({ outlineLoading: b }),

  project: { id: "", name: "My project", paperCount: 0, noteCount: 0 },
  savedPapers: [],
  notesCount: 0,
  setProject: (p) => set({ project: p }),
  setSavedPapers: (p) => set({ savedPapers: p }),
  setNotesCount: (n) => set({ notesCount: n }),
  refreshProject: async () => {
    try {
      const res = await fetch("/api/project");
      const data = await res.json();
      if (data.project) set({ project: data.project });
      if (data.savedPapers) set({ savedPapers: data.savedPapers });
      if (data.notesCount !== undefined) set({ notesCount: data.notesCount });
    } catch {
      /* offline is fine */
    }
  },
  setSavedPaperScreen: (paperId, screenStatus, screenNote) =>
    set((s) => ({
      savedPapers: s.savedPapers.map((p) =>
        p.id === paperId
          ? { ...p, screenStatus, screenNote: screenNote ?? p.screenNote }
          : p
      ),
    })),
  removeSavedPaper: (paperId) =>
    set((s) => ({
      savedPapers: s.savedPapers.filter((p) => p.id !== paperId),
    })),

  /* ------------------- multiple projects per user (Req 4) ------------------ */

  projects: [],
  activeProjectId: null,
  /* bumped on every switch → AppShell uses it as a key to remount views */
  projectSwitchAt: 0,
  loadProjects: async () => {
    try {
      const res = await fetch("/api/projects");
      if (!res.ok) return;
      const data = (await res.json()) as {
        projects?: ProjectSummary[];
        activeId?: string | null;
      };
      set({
        projects: data.projects ?? [],
        activeProjectId: data.activeId ?? null,
      });
    } catch {
      /* offline is fine */
    }
  },
  createProject: async (name) => {
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) return false;
      await get().loadProjects();
      await get().activateProjectFresh();
      return true;
    } catch {
      return false;
    }
  },
  switchProject: async (id) => {
    if (get().activeProjectId === id) return;
    try {
      await fetch("/api/projects", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
    } catch {
      /* cookie may already be set — continue */
    }
    set({ activeProjectId: id });
    await get().activateProjectFresh();
  },
  deleteProject: async (id) => {
    try {
      const res = await fetch(`/api/projects?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) return false;
      await get().loadProjects();
      await get().activateProjectFresh();
      return true;
    } catch {
      return false;
    }
  },
  /**
   * Wipe every in-memory piece of per-project state, then reload from the
   * newly active project. Views remount via AppShell's projectSwitchAt key,
   * so this only needs to clear the persisted/shared slices.
   */
  activateProjectFresh: async () => {
    set({
      projectSwitchAt: Date.now(),
      topic: "",
      mindmap: null,
      analysis: null,
      selectedNodeLabel: null,
      papers: [],
      papersSearched: false,
      relatedPapers: [],
      relatedSeed: null,
      compareTable: null,
      compareError: null,
      scamperCards: [],
      outline: null,
      documents: [],
      currentDocId: null,
      pipelines: [],
      currentPipelineId: null,
      agentRuns: [],
    });
    await Promise.all([
      get().refreshProject(),
      fetch("/api/documents")
        .then((r) => r.json())
        .then((d) => set({ documents: d.documents ?? [] }))
        .catch(() => {}),
      fetch("/api/pipelines")
        .then((r) => r.json())
        .then((d) => set({ pipelines: d.pipelines ?? [] }))
        .catch(() => {}),
      fetch("/api/agent")
        .then((r) => r.json())
        .then((d) => set({ agentRuns: d.runs ?? [] }))
        .catch(() => {}),
    ]);
  },

  aiTraces: [],
  addAITrace: (t) => set((s) => ({ aiTraces: [t, ...s.aiTraces].slice(0, 60) })),
  clearAITraces: () => set({ aiTraces: [] }),
  aiTraceOpen: false,
  setAiTraceOpen: (b) => set({ aiTraceOpen: b }),

  documents: [],
  currentDocId: null,
  setDocuments: (d) => set({ documents: d }),
  setCurrentDocId: (id) => set({ currentDocId: id }),
  upsertDocument: (d) =>
    set((s) => {
      const exists = s.documents.some((x) => x.id === d.id);
      return {
        documents: exists
          ? s.documents.map((x) => (x.id === d.id ? d : x))
          : [d, ...s.documents],
      };
    }),
  removeDocument: (id) =>
    set((s) => ({
      documents: s.documents.filter((x) => x.id !== id),
      currentDocId: s.currentDocId === id ? null : s.currentDocId,
    })),

  agentRuns: [],
  setAgentRuns: (r) => set({ agentRuns: r }),
  upsertAgentRun: (r) =>
    set((s) => {
      const exists = s.agentRuns.some((x) => x.id === r.id);
      return {
        agentRuns: exists ? s.agentRuns.map((x) => (x.id === r.id ? r : x)) : [r, ...s.agentRuns],
      };
    }),
  lastAgentGoal: "",
  setLastAgentGoal: (g) => set({ lastAgentGoal: g }),

  pipelines: [],
  setPipelines: (p) => set({ pipelines: p }),
  currentPipelineId: null,
  setCurrentPipelineId: (id) => set({ currentPipelineId: id }),

  goToSearch: (query) => {
    set({
      papersQuery: query,
      papers: [],
      papersSearched: false,
    });
    get().setView("search-papers");
  },
  openDocument: (docId) => {
    set({ currentDocId: docId });
    get().setView("write");
  },
    }),
    {
      name: "epigen46-v2-nav",
      storage: createJSONStorage(() => localStorage),
      /* persist only navigation essentials — reloads (or sandbox preview
         refreshes) keep the user on the same tool & topic */
      partialize: (s) => ({
        view: s.view,
        topic: s.topic,
        sidebarMode: s.sidebarMode,
        papersQuery: s.papersQuery,
        brainstormTopic: s.brainstormTopic,
        brainstormMode: s.brainstormMode,
        mapStyle: s.mapStyle,
        lastUserId: s.lastUserId,
        currentDocId: s.currentDocId,
        currentPipelineId: s.currentPipelineId,
        lastAgentGoal: s.lastAgentGoal,
      }),
    }
  )
);
