/* Shared types for epigen46 v2 */

export type ViewKind =
  | "landing"
  | "topic-map"
  | "search-papers"
  | "compare-papers"
  | "related-papers"
  | "brainstorm"
  | "trends"
  | "review"
  | "write"
  | "design"
  | "agent"
  | "export"
  | "admin";

/* ------------------------------ auth & models ----------------------------- */

export type AuthUser = {
  id: string;
  username: string;
  isAdmin: boolean;
  preferredModel: string | null;
};

export type ModelInfo = {
  id: string;
  modelId: string;
  name: string;
  provider: string;
};

export type OwnKeyInfo = {
  id: string;
  label: string | null;
  masked: string;
  fingerprint: string;
  isActive: boolean;
  createdAt: string;
};

export type MindMapNode = {
  id: string;
  label: string;
  count?: string;
  children?: MindMapNode[];
};

export type MindMapBranch = {
  label: string;
  count?: string;
  relation?: string;
  children?: MindMapNode[];
};

export type MindMapData = {
  topic: string;
  paperCount: number;
  displayCount: string;
  branches: MindMapBranch[];
  provider?: string;
};

/** selectable visualization styles for the Topic Map results */
export type MapStyle = "cluster" | "radial" | "tree" | "bento";

export type TopicAnalysis = {
  title: string;
  summary: string;
  example: string;
  relevance: string;
  paperCountText: string;
  recommendedPaper: {
    title: string;
    citations: string;
    journal?: string;
    year?: number;
  };
  provider?: string;
};

export type Paper = {
  id: string;
  title: string;
  authors: string;
  year: number;
  citationCount: number;
  journal?: string;
  openAccess: boolean;
  isNew: boolean;
  abstract?: string;
  url?: string;
  venue?: string;
  citedByText?: string;
  /* database the paper was retrieved from, e.g. PubMed, GEO, arXiv… */
  source?: string;
  /* review-stage screening state (server-backed for saved papers) */
  screenStatus?: ScreenStatus;
  screenNote?: string;
};

/* ------------------------- Compare papers (Elicit-style) ------------------------ */

export type CompareColumn = {
  id: string;
  name: string;
  description?: string;
};

export type ComparePaperRef = {
  title: string;
  authors?: string;
  year?: number;
  journal?: string;
  citationCount?: number;
  source?: string;
  url?: string;
  abstract?: string;
};

export type CompareRow = {
  paper: ComparePaperRef;
  /* columnId -> cell value */
  cells: Record<string, string>;
};

export type CompareTableData = {
  prompt: string;
  title: string;
  sourcesScreened: number;
  columns: CompareColumn[];
  rows: CompareRow[];
  summary: string;
  citations: string[];
  workflowSteps: string[];
  provider?: string;
};

/* ------------------------- Research Agent: gap / hypothesis ---------------- */

export type EvidenceTier =
  | "established"
  | "previously-reported"
  | "preliminary"
  | "potentially-unexplored"
  | "unvalidated-hypothesis";

export type GapFinding = {
  gapType: string;
  description: string;
  supportingPublications: { title: string; year: number | null; venue: string | null }[];
  existingEvidence: string;
  conflictingEvidence: string;
  knowledgeLimitations: string;
  tier: EvidenceTier;
  potentialNovelty: string;
  recommendedQuestions: string[];
  experimentalApproaches: string[];
  suggestedDatasets: string[];
};

export type GapReport = {
  question: string;
  landscapeSummary: string;
  findings: GapFinding[];
  noveltyDiscipline: string;
  sourcesScreened: number;
};

export type Hypothesis = {
  statement: string;
  rationale: string;
  supportingEvidence: string;
  publications: { title: string; year: number | null }[];
  datasets: string[];
  mechanism: string;
  expectedOutcomes: string[];
  alternativeExplanations: string[];
  confounders: string[];
  validationStrategy: string;
  limitations: string;
  confidence: "high" | "moderate" | "low";
  sources: string[];
};

export type HypothesisReport = {
  question: string;
  basis: string[];
  hypotheses: Hypothesis[];
};

/* -------- Research Agent: live run state (survives view switches) -------- */

export type AgentCycleState = {
  goal: string;
  phase: "planning" | "executing" | "reporting" | "done" | "error";
  planThinking: string;
  planSeconds?: number;
  steps: AgentStepLog[];
  documentId?: string | null;
  docTitle?: string;
  error?: string;
  fullAgent?: boolean;
};

export type ScamperCard = {
  key: string;
  letter: string;
  title: string;
  question: string;
  color: string; // tailwind-ish key
  icon: string; // lucide icon name key handled client-side
  idea: string;
};

export type Trend = {
  rank: number;
  topic: string;
  growthPct: number;
  growthText: string;
  prevPapers: number;
  currentPapers: number;
  badgeColor: string;
  themes: { label: string; count: number }[];
  topPapers: {
    rank: number;
    title: string;
    journal: string;
    year: number;
    citations: number;
    spark: number[];
  }[];
  institutions: string[];
  authors: { name: string; affiliation: string; papers: number; cites?: number }[];
};

export type ProjectStats = {
  id: string;
  name: string;
  paperCount: number;
  noteCount: number;
};

/* multiple projects per user (TopBar workspace dropdown) */
export type ProjectSummary = {
  id: string;
  name: string;
  paperCount: number;
  noteCount: number;
};

export type SearchHistoryItem = {
  query: string;
  tool: string;
  createdAt: string;
};

/* ------------------------------ Write: documents --------------------------- */

export type DocSummary = {
  id: string;
  title: string;
  kind: string; // doc | agent-report | draft
  updatedAt: string;
  createdAt: string;
  words: number;
  preview: string;
  /* included by the documents API for downloads */
  content?: string;
};

export type DocFull = DocSummary & { content: string };

/* ---------------------------- Review: screening ---------------------------- */

export type ScreenStatus = "included" | "excluded" | "maybe" | null;

export type ScreenDecision = {
  title: string;
  decision: "included" | "excluded" | "maybe";
  rationale: string;
  confidence: number; // 0-100
};

export type PaperAnalysis = {
  title: string;
  summary: string;
  keyFindings: string[];
  quotes: string[];
  methods?: string;
  provider?: string;
};

export type NoteItem = {
  id: string;
  title: string;
  content: string;
  kind: string; // note | analysis | brainstorm | outline | paper-note
  createdAt: string;
};

/* ------------------------------ Design: pipelines --------------------------- */

export type PipelineToolId =
  | "topic"
  | "search"
  | "related"
  | "compare"
  | "mindmap"
  | "brainstorm"
  | "trends"
  | "screen"
  | "summarize"
  | "note"
  | "outline"
  | "draft"
  | "document"
  | "output"
  | "export"
  | "gap"
  | "hypothesis"
  | "analyze"
  | "dataset";

export type PipelineNode = {
  id: string;
  tool: PipelineToolId;
  title: string;
  x: number;
  y: number;
  config: Record<string, string | boolean | number>;
};

export type PipelineEdge = {
  id: string;
  from: string; // node id
  to: string; // node id
};

export type PipelineGraph = {
  nodes: PipelineNode[];
  edges: PipelineEdge[];
};

export type PipelineSummary = {
  id: string;
  name: string;
  nodeCount: number;
  updatedAt: string;
};

export type RunStatus = "idle" | "queued" | "running" | "done" | "error";

export type NodeRunState = {
  status: RunStatus;
  summary?: string;
  error?: string;
  startedAt?: number;
  durationMs?: number;
};

/* ------------------------------ Research Agent ------------------------------ */

export type AgentStep = {
  tool: PipelineToolId;
  title: string;
  input: string;
  why: string;
};

export type AgentPlan = {
  steps: AgentStep[];
  thinking: string;
};

export type AgentStepLog = {
  step: AgentStep;
  status: RunStatus;
  summary?: string;
  error?: string;
  artifacts?: string[];
  durationMs?: number;
};

export type AgentRunSummary = {
  id: string;
  goal: string;
  status: string;
  createdAt: string;
  documentId?: string | null;
  stepCount: number;
};

/* ChatGPT-style quick answer (Research Agent, non-Full-Agent mode) */
export type AgentChatPaper = {
  title: string;
  authors?: string;
  year?: number | null;
  journal?: string;
  citationCount?: number | null;
  url?: string | null;
};

export type AgentChatMessage = {
  id: string;
  question: string;
  answer: string; /* markdown */
  papers?: AgentChatPaper[];
  datasetSummary?: string;
  at: number;
};

/* ------------------------------ AI thinking trace --------------------------- */

export type AITrace = {
  id: string;
  at: number;
  action: string;
  detail: string;
  provider: "groq" | "glm" | "groq-browser" | "glm-fallback";
  model: string;
  autoSwitched?: boolean;
  tokensIn?: number;
  tokensOut?: number;
  durationMs?: number;
  /* first-person reasoning narration, ChatGPT/Gemini style */
  thinking?: string;
  steps?: string[];
};
