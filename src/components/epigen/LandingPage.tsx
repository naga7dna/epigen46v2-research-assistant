"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  FileOutput,
  FolderOpen,
  Layers,
  Map as MapIcon,
  PenLine,
  Search,
  ShieldCheck,
  Sparkles,
  Workflow,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { apiPost } from "@/lib/client-ai";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [
  "Graduate burnout",
  "Intermittent fasting",
  "Why startups fail",
  "Pre-registration",
];

const TRUSTED = ["Stanford", "MIT", "Oxford", "Max Planck", "ETH Zürich", "Cambridge"];

/* -------------------------------------------------------------------------- */
/*  decorative animated mind map for the hero                                 */
/* -------------------------------------------------------------------------- */
function HeroMindMap() {
  const nodes = [
    { x: 300, y: 130, r: 46, fill: "#FEF08A", stroke: "#EAB308", label: "Explainable AI (XAI)" },
    { x: 170, y: 250, r: 38, fill: "#FBCFE8", stroke: "#EC4899", label: "Transparency" },
    { x: 250, y: 380, r: 40, fill: "#BFDBFE", stroke: "#3B82F6", label: "AI Ethics" },
    { x: 420, y: 300, r: 44, fill: "#D1FAE5", stroke: "#10B981", label: "Mitigation Strategies" },
    { x: 90, y: 120, r: 30, fill: "#F1F5F9", stroke: "#94A3B8", label: "Bias & Fairness", faint: true },
    { x: 480, y: 90, r: 28, fill: "#F1F5F9", stroke: "#94A3B8", label: "Accountability", faint: true },
    { x: 460, y: 430, r: 28, fill: "#F1F5F9", stroke: "#94A3B8", label: "Privacy & Security", faint: true },
  ];
  const edges: [number, number][] = [
    [0, 1], [1, 2], [0, 3], [2, 3], [4, 1], [5, 0], [6, 3],
  ];
  return (
    <svg viewBox="0 0 560 520" className="w-full h-auto max-w-[520px]" aria-hidden="true">
      {edges.map(([a, b], i) => {
        const na = nodes[a];
        const nb = nodes[b];
        const mx = (na.x + nb.x) / 2;
        const my = (na.y + nb.y) / 2 - 30;
        return (
          <motion.path
            key={i}
            d={`M ${na.x} ${na.y} Q ${mx} ${my} ${nb.x} ${nb.y}`}
            fill="none"
            stroke="#CBD5E1"
            strokeWidth={1.5}
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ delay: 0.3 + 0.1 * i, duration: 0.6 }}
          />
        );
      })}
      {nodes.map((n, i) => (
        <motion.g
          key={i}
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.15 * i, duration: 0.4, ease: "easeOut" }}
        >
          <circle cx={n.x} cy={n.y} r={n.r} fill={n.fill} stroke={n.stroke} strokeWidth={2} opacity={n.faint ? 0.45 : 1} />
          <text x={n.x} y={n.y + 4} textAnchor="middle" fontSize={n.faint ? 9 : 10.5} fontWeight={500} fill={n.faint ? "#64748B" : "#1E293B"} opacity={n.faint ? 0.7 : 1}>
            {n.label.split(" ").length > 2 ? n.label.split(" ").slice(0, 2).join(" ") : n.label}
          </text>
          {n.label.split(" ").length > 2 && (
            <text x={n.x} y={n.y + 16} textAnchor="middle" fontSize={n.faint ? 9 : 10.5} fontWeight={500} fill={n.faint ? "#64748B" : "#1E293B"}>
              {n.label.split(" ").slice(2).join(" ")}
            </text>
          )}
        </motion.g>
      ))}
    </svg>
  );
}

/* animated counter used in the stats strip */
function Stat({ value, suffix, label }: { value: string; suffix?: string; label: string }) {
  return (
    <div className="text-center px-4">
      <div className="text-xl sm:text-2xl font-bold text-gray-900 tabular-nums">
        {value}
        {suffix && <span className="text-[#2563EB]">{suffix}</span>}
      </div>
      <div className="text-[11px] font-medium text-gray-400 mt-0.5">{label}</div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  homepage                                                                  */
/* -------------------------------------------------------------------------- */
export default function LandingPage() {
  const [query, setQuery] = useState("");
  const setTopic = useEpigenStore((s) => s.setTopic);
  const setView = useEpigenStore((s) => s.setView);
  const setMindmap = useEpigenStore((s) => s.setMindmap);
  const setMindmapLoading = useEpigenStore((s) => s.setMindmapLoading);
  const mindmapLoading = useEpigenStore((s) => s.mindmapLoading);
  const user = useEpigenStore((s) => s.user);
  const openLoginGate = useEpigenStore((s) => s.openLoginGate);

  /* one flow for every entry point: guests get the login gate, then it runs */
  function handleGo(topicInput?: string) {
    const q = (topicInput ?? query).trim();
    if (!q) {
      toast({ title: "Type a research question first", description: "Try one of the suggestions below the search bar." });
      return;
    }
    setQuery(q);
    openLoginGate("Sign in to generate your mindmap — guests can continue too.", () => reallyGo(q));
  }

  async function reallyGo(q: string) {
    setTopic(q);
    setMindmap(null);
    setMindmapLoading(true);
    setView("topic-map");
    try {
      const data = await apiPost<{ mindmap?: never; analysis?: never }>("/api/mindmap", { topic: q });
      if (data.mindmap) setMindmap(data.mindmap);
      if (data.analysis) useEpigenStore.getState().setAnalysis(data.analysis);
    } catch {
      toast({ title: "Could not generate the mind map", description: "Please try again." });
    } finally {
      setMindmapLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-white font-sans-epi">
      {/* ---------------- header ---------------- */}
      <header className="sticky top-0 z-40 border-b border-gray-100/80 bg-white/85 backdrop-blur-xl">
        <div className="mx-auto max-w-6xl px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img src="/epigen46-logo.png" alt="epigen46" className="h-9 w-auto" />
            <span className="text-xl font-bold tracking-tight">
              <span className="text-[#F59E0B]">v2</span>
            </span>
          </div>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-gray-600">
            <a href="#home" className="hover:text-gray-900">Home</a>
            <a href="#features" className="hover:text-gray-900 flex items-center gap-1">
              Features <ChevronDown className="w-3.5 h-3.5" />
            </a>
            <a href="#uses" className="hover:text-gray-900 flex items-center gap-1">
              Uses <ChevronDown className="w-3.5 h-3.5" />
            </a>
            <a href="#pricing" className="hover:text-gray-900">Pricing</a>
            <a href="#about" className="hover:text-gray-900">About Us</a>
          </nav>
          <div className="flex items-center gap-3">
            {user ? (
              <button
                onClick={() => setView("topic-map")}
                className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold px-4 py-2 rounded-full transition-colors shadow-lg shadow-blue-600/20"
              >
                Open Workspace
              </button>
            ) : (
              <>
                <button
                  onClick={() =>
                    openLoginGate(
                      "Sign in to keep your projects in sync across devices.",
                      () => setView("topic-map"),
                      true
                    )
                  }
                  className="text-sm font-medium text-gray-600 hover:text-gray-900"
                >
                  Sign In
                </button>
                <button
                  onClick={() => handleGo("How does climate change affect coral reefs?")}
                  className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold px-4 py-2 rounded-full transition-colors shadow-lg shadow-blue-600/20 flex items-center gap-1.5"
                >
                  Start for Free <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="home" className="flex-1">
        {/* ---------------- hero ---------------- */}
        <section className="relative overflow-hidden">
          {/* premium ambient background */}
          <div aria-hidden className="absolute inset-0 bg-[radial-gradient(900px_420px_at_80%_-10%,rgba(37,99,235,0.10),transparent_60%),radial-gradient(700px_400px_at_10%_110%,rgba(245,158,11,0.10),transparent_60%)]" />
          <div className="relative mx-auto max-w-6xl px-4 pt-16 pb-12 grid lg:grid-cols-2 gap-12 items-center">
            <div>
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5 }}
              >
                <div className="inline-flex items-center gap-1.5 bg-blue-50 border border-blue-100 text-[#2563EB] text-[11px] font-bold px-3 py-1.5 rounded-full mb-5">
                  <Sparkles className="w-3 h-3" />
                  AI by GLM + Groq — 460M papers indexed
                </div>
                <h1 className="text-4xl sm:text-5xl lg:text-[3.4rem] font-medium leading-[1.1] text-gray-900 mb-5">
                  Research starts with{" "}
                  <span className="font-serif-epi italic text-[#2563EB]">a question</span>
                </h1>
                <p className="text-lg text-gray-600 leading-relaxed mb-7 max-w-lg">
                  Type a topic. Get an interactive mindmap. Find papers, surface gaps,
                  and turn questions into citable answers — in minutes, not weeks.
                </p>

                {/* search — the only place that asks for login */}
                <div className="flex items-center rounded-full border border-gray-200 shadow-lg shadow-gray-200/60 bg-white pl-5 pr-1.5 py-1.5 max-w-xl focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100 transition-all">
                  <Search className="w-4 h-4 text-gray-400 shrink-0" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleGo()}
                    placeholder="Try: How does climate change affect coral reefs?"
                    className="flex-1 bg-transparent outline-none px-3 text-sm text-gray-800 placeholder:text-gray-400 min-w-0"
                    aria-label="Research question"
                  />
                  <button
                    onClick={() => handleGo()}
                    disabled={mindmapLoading}
                    className="bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-70 text-white text-sm font-semibold px-5 py-2.5 rounded-full transition-colors flex items-center gap-1.5 shrink-0"
                  >
                    {mindmapLoading ? "Generating…" : <>View mindmap <ArrowRight className="w-4 h-4" /></>}
                  </button>
                </div>

                <p className="text-sm text-gray-500 mt-3">
                  No signup to explore · sign in when you search
                </p>

                <div className="flex flex-wrap items-center gap-2 mt-6">
                  <span className="text-xs font-semibold text-gray-500">Try a question:</span>
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => handleGo(s)}
                      className="bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-medium px-3.5 py-1.5 rounded-full transition-colors"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </motion.div>
            </div>

            <div id="features" className="hidden lg:flex justify-center items-center relative">
              {/* floating premium chips around the map */}
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.6 }}
                className="absolute -top-2 right-6 z-10 bg-white border border-gray-100 shadow-xl rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5"
              >
                <span className="w-8 h-8 rounded-xl bg-emerald-100 flex items-center justify-center">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                </span>
                <div className="leading-tight">
                  <div className="text-[12px] font-bold text-gray-800">Evidence screened</div>
                  <div className="text-[10px] text-gray-400">AI include / exclude with rationale</div>
                </div>
              </motion.div>
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.9 }}
                className="absolute -bottom-2 left-2 z-10 bg-white border border-gray-100 shadow-xl rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5"
              >
                <span className="w-8 h-8 rounded-xl bg-violet-100 flex items-center justify-center">
                  <Workflow className="w-4 h-4 text-violet-600" />
                </span>
                <div className="leading-tight">
                  <div className="text-[12px] font-bold text-gray-800">Pipelines that run</div>
                  <div className="text-[10px] text-gray-400">Design it once, export forever</div>
                </div>
              </motion.div>
              <HeroMindMap />
            </div>
          </div>

          {/* stats strip */}
          <div className="relative border-t border-gray-100 bg-white/60">
            <div className="mx-auto max-w-6xl px-4 py-6 flex flex-wrap items-center justify-center divide-x divide-gray-100">
              <Stat value="460" suffix="M" label="papers indexed" />
              <Stat value="4" suffix="ms" label="median search" />
              <Stat value="6" suffix="+" label="AI models on tap" />
              <Stat value="10" suffix=" tools" label="one workspace" />
            </div>
          </div>
        </section>

        {/* ---------------- trusted by ---------------- */}
        <section id="about" className="border-t border-gray-100 py-10">
          <div className="mx-auto max-w-6xl px-4 text-center">
            <p className="text-xs font-semibold tracking-[0.2em] text-gray-400 mb-5">TRUSTED BY RESEARCHERS AT</p>
            <div className="flex flex-wrap justify-center items-center gap-x-10 gap-y-3 text-gray-300 font-serif-epi text-lg">
              {TRUSTED.map((t) => (
                <span key={t} className="select-none">{t}</span>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------- three stages ---------------- */}
        <section id="uses" className="py-14">
          <div className="mx-auto max-w-6xl px-4">
            <div className="flex items-end justify-between mb-8 gap-4 flex-wrap">
              <div>
                <h2 className="text-2xl sm:text-3xl font-semibold text-gray-900 mb-2">
                  One workspace, three stages
                </h2>
                <p className="text-gray-500 max-w-2xl">
                  Every step is connected — what you find feeds your review, and your
                  review feeds your writing.
                </p>
              </div>
              <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-bold text-gray-400 bg-gray-50 border border-gray-100 px-3 py-1.5 rounded-full">
                <Layers className="w-3.5 h-3.5" /> data flows left → right
              </span>
            </div>
            <div className="grid sm:grid-cols-3 gap-5">
              {[
                {
                  step: "01", title: "Find", icon: MapIcon, color: "#2563EB", chip: "bg-blue-50 text-blue-700",
                  desc: "Map any topic into an interactive mindmap, search 460M papers, brainstorm with SCAMPER, and track fast-growing fields.",
                },
                {
                  step: "02", title: "Review", icon: ShieldCheck, color: "#8B5CF6", chip: "bg-violet-50 text-violet-700",
                  desc: "Screen papers with AI (include / maybe / out with rationale), compare studies in smart tables, and keep every insight as a note.",
                },
                {
                  step: "03", title: "Write", icon: PenLine, color: "#F59E0B", chip: "bg-amber-50 text-amber-700",
                  desc: "Turn your outline into IMRaD drafts with AI — every claim linked back to the papers you reviewed. Export in one click.",
                },
              ].map((c, i) => (
                <motion.div
                  key={c.step}
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-40px" }}
                  transition={{ delay: 0.08 * i, duration: 0.45 }}
                  className="group border border-gray-100 rounded-2xl p-6 bg-white shadow-sm hover:shadow-xl hover:-translate-y-0.5 transition-all"
                >
                  <div className="flex items-center justify-between mb-4">
                    <span className={cn("text-[11px] font-bold px-2 py-1 rounded-full", c.chip)}>{c.step}</span>
                    <span
                      className="w-9 h-9 rounded-xl flex items-center justify-center"
                      style={{ backgroundColor: `${c.color}14` }}
                    >
                      <c.icon className="w-4.5 h-4.5" style={{ color: c.color, width: 18, height: 18 }} />
                    </span>
                  </div>
                  <h3 className="text-lg font-semibold text-gray-900 mb-2">{c.title}</h3>
                  <p className="text-sm text-gray-500 leading-relaxed">{c.desc}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------- power tools ---------------- */}
        <section className="py-14 bg-gray-50/70 border-y border-gray-100">
          <div className="mx-auto max-w-6xl px-4">
            <h2 className="text-2xl sm:text-3xl font-semibold text-gray-900 mb-2">
              And four power tools on top
            </h2>
            <p className="text-gray-500 mb-8 max-w-2xl">
              The things researchers usually build spreadsheets and scripts for — built in, visual, and connected to the same data.
            </p>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {[
                {
                  icon: Workflow, color: "#10B981", title: "Pipeline Designer",
                  desc: "Drag blocks, connect them, press Run. Empty fields auto-fill from upstream nodes.",
                },
                {
                  icon: Bot, color: "#8B5CF6", title: "Research Agent",
                  desc: "Give it one goal — it plans, searches, screens and writes the report itself.",
                },
                {
                  icon: FileOutput, color: "#F59E0B", title: "Any-file Output",
                  desc: "Pick the elements, pick the format: HTML, Word, Markdown, JSON — or straight into the editor.",
                },
                {
                  icon: FolderOpen, color: "#2563EB", title: "Multi Projects",
                  desc: "Unlimited projects per account. Papers, notes, documents and pipelines stay separate.",
                },
              ].map((f, i) => (
                <motion.div
                  key={f.title}
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-40px" }}
                  transition={{ delay: 0.06 * i, duration: 0.4 }}
                  className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm"
                >
                  <span
                    className="w-10 h-10 rounded-xl flex items-center justify-center mb-4"
                    style={{ backgroundColor: `${f.color}14` }}
                  >
                    <f.icon className="w-5 h-5" style={{ color: f.color }} />
                  </span>
                  <h3 className="text-[15px] font-semibold text-gray-900 mb-1.5">{f.title}</h3>
                  <p className="text-[13px] text-gray-500 leading-relaxed">{f.desc}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------- CTA band ---------------- */}
        <section id="pricing" className="py-16">
          <div className="mx-auto max-w-6xl px-4">
            <div className="relative overflow-hidden rounded-3xl bg-[#04222B] text-white px-8 py-12 sm:px-14">
              <div aria-hidden className="absolute inset-0 bg-[radial-gradient(700px_300px_at_80%_-20%,rgba(45,212,191,0.25),transparent_60%),radial-gradient(500px_300px_at_10%_120%,rgba(37,99,235,0.35),transparent_60%)]" />
              <div className="relative max-w-xl">
                <h2 className="text-2xl sm:text-3xl font-semibold mb-3">
                  Ask your first question in 10 seconds
                </h2>
                <p className="text-white/70 mb-7 leading-relaxed">
                  No signup to explore. When you search, you can sign in — or continue as a guest
                  and keep everything running live. Accounts add projects, saving and export history.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    onClick={() => handleGo("How does climate change affect coral reefs?")}
                    className="bg-white text-[#04222B] text-sm font-bold px-6 py-3 rounded-full hover:bg-teal-50 transition-colors flex items-center gap-2 shadow-lg"
                  >
                    Start for free <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() =>
                      openLoginGate(
                        "Sign in to keep your projects in sync across devices.",
                        () => setView("topic-map"),
                        true
                      )
                    }
                    className="border border-white/25 hover:bg-white/10 text-white text-sm font-semibold px-6 py-3 rounded-full transition-colors"
                  >
                    I already have an account
                  </button>
                </div>
                <p className="text-[12px] text-white/40 mt-6 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" /> Free tier · your data stays in your projects
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ---------------- footer ---------------- */}
      <footer id="contact" className="border-t border-gray-100 mt-auto">
        <div className="mx-auto max-w-6xl px-4 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-gray-400">
          <span>© 2026 epigen46 v2 — Research, made conversational.</span>
          <div className="flex items-center gap-5">
            <a href="#pricing" className="hover:text-gray-600">Pricing</a>
            <a href="#about" className="hover:text-gray-600">About</a>
            <a href="#contact" className="hover:text-gray-600">Contact</a>
            <span className="flex items-center gap-1 text-[#F59E0B]">
              <Sparkles className="w-3.5 h-3.5" /> AI by GLM + Groq
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
