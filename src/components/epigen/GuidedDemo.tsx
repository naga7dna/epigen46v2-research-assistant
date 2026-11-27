"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Bot,
  ChevronLeft,
  ChevronRight,
  Compass,
  MousePointerClick,
  RotateCcw,
  Search,
  Sparkles,
  Workflow,
  X,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { ViewKind } from "@/lib/types";

/**
 * GuidedDemo (Req 1+3) — a real product demo, not a wall of text.
 *
 * For every step the tour NAVIGATES to the tab (`view`), waits for the target
 * element (`target`), then spotlights it: a dark overlay with a hole, a
 * pulsing ring, a "click here" pin and a tooltip card. Each step also renders
 * a small animated illustration so the demo feels alive.
 */

const STORAGE_KEY = "epigen46-v2-tour";

type Art = "welcome" | "map" | "find" | "review" | "write" | "design" | "agent" | "export" | "projects" | "nav" | "finale";

type Step = {
  view: ViewKind | "same";
  /** CSS selector of the element to pinpoint */
  target?: string;
  title: string;
  body: string;
  tip?: string;
  art: Art;
  color: string;
  /** alignment of the card relative to the target */
  side?: "right" | "left" | "top" | "bottom";
};

const STEPS: Step[] = [
  {
    view: "same",
    title: "Welcome to epigen46 v2 👋",
    body:
      "I'll walk you through the whole workspace — tab by tab, pointing at the exact spots to click. Nothing is being changed; this is a live demo of the real app.",
    tip: "Use ← → keys, or the buttons. Close anytime — restart from the sidebar (“Help & demo tour”).",
    art: "welcome",
    color: "from-blue-500 to-violet-500",
  },
  {
    view: "landing",
    target: 'input[aria-label="Research question"]',
    title: "Start with a question",
    body:
      "Everything begins here. Type any research question and press Enter — no signup needed to explore. When you actually search, you can sign in or continue as a guest.",
    tip: "Try the suggestion chips below the bar for instant demo topics.",
    art: "find",
    color: "from-blue-500 to-cyan-500",
    side: "bottom",
  },
  {
    view: "topic-map",
    target: '[data-tour="tm-actions"]',
    title: "Topic Map — your control room",
    body:
      "Your question becomes an interactive map (cluster / tree / radial / bento). Every part of the field is one click away — and these buttons forward your topic straight into the next stage.",
    tip: "“Generate content → Write” drafts a full document from this topic.",
    art: "map",
    color: "from-violet-500 to-fuchsia-500",
    side: "left",
  },
  {
    view: "search-papers",
    target: '[data-tour="search-input"]',
    title: "Find — 460M papers",
    body:
      "Search across every paper ever indexed; each result carries a source badge (PubMed, GEO, arXiv…). Bookmark papers to save them into your project.",
    tip: "Empty fields elsewhere auto-inherit what you searched here.",
    art: "find",
    color: "from-blue-500 to-cyan-500",
    side: "bottom",
  },
  {
    view: "compare-papers",
    target: '[data-tour="compare-prompt"]',
    title: "Compare — AI tables that behave",
    body:
      "Describe what to compare and the AI generates the columns as a smart table. Every cell is editable, and the whole table exports cleanly (Word/HTML/Markdown).",
    art: "review",
    color: "from-emerald-500 to-teal-500",
    side: "top",
  },
  {
    view: "review",
    target: '[data-tour="screen-criteria"]',
    title: "Review — screen with AI",
    body:
      "Bookmarked papers land on this board (In / Maybe / Out). Describe your inclusion criteria here, then let the AI screen every paper with a rationale you can override.",
    tip: "The trash icon on a card removes it from the project entirely.",
    art: "review",
    color: "from-amber-500 to-orange-500",
    side: "top",
  },
  {
    view: "review",
    target: '[data-tour="ai-screen"]',
    title: "One-click AI screening",
    body:
      "This button sends your criteria + papers to the AI. You get decisions with confidence scores, then apply or override them in bulk.",
    art: "review",
    color: "from-amber-500 to-orange-500",
    side: "left",
  },
  {
    view: "write",
    target: '[data-tour="write-generate"]',
    title: "Write — generate from your review",
    body:
      "Pick exactly which screened papers to cite, choose literature review or a full IMRaD paper, and the AI drafts it into a Google-Docs-style editor.",
    tip: "The AI bar below the title can continue, improve or shorten any selection.",
    art: "write",
    color: "from-orange-500 to-red-500",
    side: "bottom",
  },
  {
    view: "write",
    target: '[data-tour="write-editor"]',
    title: "A real editor, yours",
    body:
      "Rich text with styled citations (APA, MLA, IEEE…), insertable tables and autosave. Download as Word / HTML / Markdown whenever you like.",
    art: "write",
    color: "from-orange-500 to-red-500",
    side: "top",
  },
  {
    view: "design",
    target: '[data-tour="design-palette"]',
    title: "Design — build your own pipeline",
    body:
      "Drag blocks from this palette onto the canvas and connect them. Note saves a note, Outline writes into the editor, Output exports only what you tick in the format you pick.",
    tip: "Add several Output blocks to export several formats at once.",
    art: "design",
    color: "from-emerald-500 to-teal-500",
    side: "right",
  },
  {
    view: "design",
    target: '[data-tour="design-run"]',
    title: "Run it end to end",
    body:
      "Press Run and watch each block execute in order — search, compare, outline, draft, output — with live timing on every node.",
    art: "design",
    color: "from-emerald-500 to-teal-500",
    side: "left",
  },
  {
    view: "agent",
    target: '[data-tour="agent-goal"]',
    title: "Research Agent — one goal",
    body:
      "Type a goal like “map the microbiome-depression landscape and write a report”. The agent plans, searches, screens and writes — then hands you the document.",
    art: "agent",
    color: "from-fuchsia-500 to-pink-500",
    side: "top",
  },
  {
    view: "export",
    target: '[data-tour="export-html"]',
    title: "Take everything with you",
    body:
      "One button downloads the entire workspace — papers with screening, tables, maps, notes, documents, agent runs — as a single standalone HTML file that opens offline.",
    art: "export",
    color: "from-indigo-500 to-violet-500",
    side: "top",
  },
  {
    view: "same",
    target: '[data-tour="projects-chip"]',
    title: "Projects — as many as you need",
    body:
      "This chip is a switcher: create projects, jump between them, delete the ones you don't need. Papers, notes, documents and pipelines are scoped per project.",
    tip: "Same for the model picker next to it — switch Groq models live.",
    art: "projects",
    color: "from-slate-500 to-gray-600",
    side: "bottom",
  },
  {
    view: "same",
    target: '[data-tour="backforward"]',
    title: "Back / forward — one tap",
    body:
      "These tiny arrows walk your history: jumped somewhere else and want to return? One click. They work with Alt+← / Alt+→ too.",
    art: "nav",
    color: "from-blue-500 to-indigo-500",
    side: "bottom",
  },
  {
    view: "same",
    title: "You're ready 🚀",
    body:
      "That's the whole workspace: Find → Review → Write, plus pipelines, the agent and full export. Ask your first question — and enjoy the research.",
    tip: "Restart this demo anytime from the sidebar: “Help & demo tour”.",
    art: "finale",
    color: "from-blue-500 to-violet-500",
  },
];

/* -------------------------------------------------------------------------- */
/*  tiny animated illustrations (the "small video" feel)                      */
/* -------------------------------------------------------------------------- */
function DemoArt({ kind }: { kind: Art }) {
  const common = "w-full h-24 rounded-xl bg-gradient-to-br";
  switch (kind) {
    case "welcome":
    case "finale":
      return (
        <div className={cn(common, "from-blue-50 to-violet-50 border border-blue-100 relative overflow-hidden")}>
          <motion.div
            className="absolute inset-0 flex items-center justify-center gap-2"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
          >
            {[0, 1, 2].map((i) => (
              <motion.span
                key={i}
                className="w-2.5 h-2.5 rounded-full bg-[#2563EB]"
                animate={{ y: [0, -7, 0] }}
                transition={{ repeat: Infinity, duration: 0.9, delay: i * 0.15 }}
              />
            ))}
          </motion.div>
        </div>
      );
    case "map":
      return (
        <div className={cn(common, "from-violet-50 to-fuchsia-50 border border-violet-100 relative overflow-hidden")}>
          <svg viewBox="0 0 200 80" className="w-full h-full">
            {[
              [30, 40], [80, 20], [80, 60], [130, 40], [170, 25], [170, 60],
            ].map(([x, y], i) => (
              <motion.circle
                key={i}
                cx={x} cy={y} r={i === 0 ? 13 : 8}
                fill={i === 0 ? "#ddd6fe" : "#ede9fe"}
                stroke="#8b5cf6" strokeWidth="1.5"
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ delay: i * 0.12 }}
              />
            ))}
            <motion.path
              d="M30 40 Q55 30 80 20 M30 40 Q55 50 80 60 M80 20 Q105 30 130 40 M80 60 Q105 50 130 40 M130 40 Q150 32 170 25 M130 40 Q150 50 170 60"
              fill="none" stroke="#c4b5fd" strokeWidth="1.5"
              initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.2 }}
            />
          </svg>
        </div>
      );
    case "find":
      return (
        <div className={cn(common, "from-blue-50 to-cyan-50 border border-blue-100 relative overflow-hidden")}>
          <div className="absolute inset-0 flex items-center justify-center">
            <motion.div
              className="flex items-center gap-2 bg-white rounded-full border border-blue-200 shadow px-4 py-2"
              animate={{ scale: [1, 1.04, 1] }}
              transition={{ repeat: Infinity, duration: 1.6 }}
            >
              <Search className="w-4 h-4 text-[#2563EB]" />
              <motion.span
                className="w-16 h-2 rounded bg-blue-100 overflow-hidden relative"
              >
                <motion.span
                  className="absolute inset-y-0 w-6 bg-[#2563EB] rounded"
                  animate={{ x: [-24, 64] }}
                  transition={{ repeat: Infinity, duration: 1.4 }}
                />
              </motion.span>
            </motion.div>
          </div>
        </div>
      );
    case "review":
      return (
        <div className={cn(common, "from-amber-50 to-orange-50 border border-amber-100 relative overflow-hidden")}>
          <div className="absolute inset-0 flex items-center justify-center gap-3 px-6">
            {["In", "?", "Out"].map((l, i) => (
              <motion.div
                key={l}
                className={cn(
                  "w-12 h-16 rounded-lg border-2 flex items-center justify-center text-[11px] font-bold",
                  i === 0 ? "border-green-300 bg-green-50 text-green-700"
                  : i === 1 ? "border-amber-300 bg-amber-50 text-amber-700"
                  : "border-red-300 bg-red-50 text-red-700"
                )}
                initial={{ y: 14, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.15 * i }}
              >
                {l}
              </motion.div>
            ))}
            <motion.div
              className="w-14 h-14 rounded-xl bg-violet-100 border border-violet-200 flex items-center justify-center"
              animate={{ rotate: [0, -6, 6, 0] }}
              transition={{ repeat: Infinity, duration: 2 }}
            >
              <Sparkles className="w-5 h-5 text-violet-600" />
            </motion.div>
          </div>
        </div>
      );
    case "write":
      return (
        <div className={cn(common, "from-orange-50 to-red-50 border border-orange-100 relative overflow-hidden")}>
          <div className="absolute inset-0 p-4 space-y-2">
            <motion.div className="h-2 rounded bg-orange-200 w-3/4" initial={{ width: 0 }} animate={{ width: "75%" }} />
            <motion.div className="h-2 rounded bg-orange-100 w-full" initial={{ width: 0 }} animate={{ width: "100%" }} transition={{ delay: 0.15 }} />
            <motion.div className="h-2 rounded bg-orange-100 w-5/6" initial={{ width: 0 }} animate={{ width: "83%" }} transition={{ delay: 0.3 }} />
            <div className="flex gap-2 pt-1">
              <span className="text-[9px] font-bold bg-blue-100 text-blue-700 rounded px-1.5 py-0.5">Word</span>
              <span className="text-[9px] font-bold bg-gray-100 text-gray-600 rounded px-1.5 py-0.5">HTML</span>
              <span className="text-[9px] font-bold bg-gray-100 text-gray-600 rounded px-1.5 py-0.5">MD</span>
            </div>
          </div>
        </div>
      );
    case "design":
      return (
        <div className={cn(common, "from-emerald-50 to-teal-50 border border-emerald-100 relative overflow-hidden")}>
          <svg viewBox="0 0 200 80" className="w-full h-full">
            {([
              [30, 20, "#99f6e4"],
              [30, 55, "#99f6e4"],
              [100, 38, "#a7f3d0"],
              [165, 38, "#fde68a"],
            ] as [number, number, string][]).map(([x, y, fill], i) => (
              <g key={i}>
                <rect x={x - 22} y={y - 12} width="44" height="24" rx="7" fill={fill} stroke="#10b981" strokeWidth="1.5" />
              </g>
            ))}
            {[
              "M52 20 Q76 20 78 38", "M52 55 Q76 55 78 38", "M122 38 Q140 38 143 38",
            ].map((d, i) => (
              <motion.path key={i} d={d} fill="none" stroke="#34d399" strokeWidth="2" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.8, delay: 0.2 * i }} />
            ))}
            <motion.circle r="3.5" fill="#059669" animate={{ cx: [52, 78, 122, 143], cy: [20, 38, 38, 38] }} transition={{ duration: 2, repeat: Infinity }} />
          </svg>
        </div>
      );
    case "agent":
      return (
        <div className={cn(common, "from-fuchsia-50 to-pink-50 border border-fuchsia-100 relative overflow-hidden")}>
          <div className="absolute inset-0 flex items-center justify-center">
            <motion.div
              className="flex items-center gap-2 bg-white rounded-xl border border-fuchsia-200 px-4 py-2.5 shadow"
              animate={{ y: [0, -4, 0] }}
              transition={{ repeat: Infinity, duration: 1.8 }}
            >
              <Bot className="w-5 h-5 text-fuchsia-500" />
              <div className="space-y-1">
                <motion.div className="h-1.5 w-20 rounded bg-fuchsia-100" animate={{ width: ["30%", "90%"] }} transition={{ repeat: Infinity, duration: 1.6 }} />
                <motion.div className="h-1.5 w-14 rounded bg-pink-100" animate={{ width: ["20%", "70%"] }} transition={{ repeat: Infinity, duration: 1.6, delay: 0.2 }} />
              </div>
            </motion.div>
          </div>
        </div>
      );
    case "export":
      return (
        <div className={cn(common, "from-indigo-50 to-violet-50 border border-indigo-100 relative overflow-hidden")}>
          <div className="absolute inset-0 flex items-center justify-center">
            <motion.div
              className="bg-white border border-indigo-200 rounded-lg px-5 py-3 text-[11px] font-bold text-indigo-700 shadow"
              animate={{ y: [0, 6, 0] }}
              transition={{ repeat: Infinity, duration: 1.4 }}
            >
              ⬇ single-file.html
            </motion.div>
          </div>
        </div>
      );
    case "projects":
      return (
        <div className={cn(common, "from-slate-50 to-gray-100 border border-gray-200 relative overflow-hidden")}>
          <div className="absolute inset-0 flex items-center justify-center gap-2">
            {["A", "B", "C"].map((l, i) => (
              <motion.div
                key={l}
                className={cn(
                  "w-12 h-12 rounded-xl border-2 flex items-center justify-center text-sm font-bold",
                  i === 0 ? "border-orange-400 bg-orange-50 text-orange-700" : "border-gray-200 bg-white text-gray-400"
                )}
                animate={i === 0 ? { scale: [1, 1.08, 1] } : {}}
                transition={{ repeat: Infinity, duration: 1.6 }}
              >
                {l}
              </motion.div>
            ))}
          </div>
        </div>
      );
    case "nav":
      return (
        <div className={cn(common, "from-blue-50 to-indigo-50 border border-blue-100 relative overflow-hidden")}>
          <div className="absolute inset-0 flex items-center justify-center gap-3">
            <motion.div className="w-9 h-9 rounded-full bg-white border border-blue-200 flex items-center justify-center shadow" animate={{ x: [6, 0, 6] }} transition={{ repeat: Infinity, duration: 1.6 }}>
              <ChevronLeft className="w-4 h-4 text-blue-600" />
            </motion.div>
            <div className="w-20 h-2 rounded bg-blue-100" />
            <motion.div className="w-9 h-9 rounded-full bg-white border border-blue-200 flex items-center justify-center shadow" animate={{ x: [-6, 0, -6] }} transition={{ repeat: Infinity, duration: 1.6 }}>
              <ChevronRight className="w-4 h-4 text-blue-600" />
            </motion.div>
          </div>
        </div>
      );
  }
}

/* -------------------------------------------------------------------------- */
/*  component                                                                 */
/* -------------------------------------------------------------------------- */
export default function GuidedDemo() {
  const user = useEpigenStore((s) => s.user);
  const setView = useEpigenStore((s) => s.setView);
  const resetNavHistory = useEpigenStore((s) => s.resetNavHistory);

  const [idx, setIdx] = useState(-1); // -1 = closed
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [cardPos, setCardPos] = useState<{ left: number; top: number } | null>(null);
  const [missing, setMissing] = useState(false);
  const raf = useRef<number | null>(null);
  const poll = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const step = idx >= 0 && idx < STEPS.length ? STEPS[idx] : null;
  const last = idx === STEPS.length - 1;

  /* move to a step — event-driven (buttons/keys/auto-open), resets visuals
     immediately. Declared first: the login auto-open below calls it. */
  const goto = useCallback((n: number) => {
    setIdx((prev) => {
      if (n === prev) return prev;
      setBox(null);
      setCardPos(null);
      setMissing(false);
      return Math.max(0, Math.min(STEPS.length - 1, n));
    });
  }, []);

  /* which account already finished the tour — read once during first render */
  const [seenId, setSeenId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")?.forUser ?? null;
    } catch {
      return null;
    }
  });

  /* auto-open once per account: fires whether the user was already signed in
     at mount (page reload) or signs in while mounted (login gate). Reactive to
     user.id so a SECOND signup in the same tab (or switching accounts) also
     opens the tour, not only the first user appearance. */
  const [handledFor, setHandledFor] = useState<string | null>(null);
  if (user && user.id !== handledFor) {
    setHandledFor(user.id);
    if (seenId !== user.id && idx < 0) {
      goto(0);
    }
  }

  /* external open (sidebar link / events) */
  useEffect(() => {
    function onOpen() {
      goto(0);
    }
    window.addEventListener("epigen46:open-tour", onOpen);
    return () => window.removeEventListener("epigen46:open-tour", onOpen);
  }, [goto]);

  /* mark seen per user on ANY close (skip or finish) — otherwise the reactive
     auto-open re-fires whenever this component remounts on a view change */
  function close(finished: boolean) {
    if (user) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ forUser: user.id, at: Date.now(), finished }));
        setSeenId(user.id);
      } catch { /* storage blocked — tour just repeats */ }
    }
    setIdx(-1);
    setBox(null);
    setCardPos(null);
    /* leave a clean back/forward history after the demo */
    resetNavHistory();
  }

  /* navigate + resolve target for the current step */
  const resolve = useCallback(() => {
    if (!step) return;
    const el = step.target ? document.querySelector<HTMLElement>(step.target) : null;
    if (!el) {
      setMissing(true);
      setBox(null);
      setCardPos(null);
      return;
    }
    setMissing(false);
    const r = el.getBoundingClientRect();
    const pad = 10;
    const b = {
      x: Math.max(8, r.left - pad),
      y: Math.max(8, r.top - pad),
      w: Math.min(window.innerWidth - 16, r.width + pad * 2),
      h: Math.min(window.innerHeight - 16, r.height + pad * 2),
    };
    setBox(b);

    /* place the card where there's room */
    const cw = 380;
    const ch = 300;
    let left: number;
    let top: number;
    const side = step.side ?? "right";
    if (side === "right" && b.x + b.w + 16 + cw < window.innerWidth - 16) {
      left = b.x + b.w + 16;
      top = Math.min(window.innerHeight - ch - 16, Math.max(16, b.y - 20));
    } else if (side === "left" && b.x - 16 - cw > 16) {
      left = b.x - 16 - cw;
      top = Math.min(window.innerHeight - ch - 16, Math.max(16, b.y - 20));
    } else if (side === "top" && b.y - 16 - ch > 16) {
      left = Math.max(16, Math.min(window.innerWidth - cw - 16, b.x - 40));
      top = b.y - 16 - ch;
    } else {
      /* bottom / fallback: below the target, clamped */
      left = Math.max(16, Math.min(window.innerWidth - cw - 16, b.x - 40));
      top = Math.min(window.innerHeight - ch - 16, b.y + b.h + 16);
    }
    setCardPos({ left, top });
  }, [step]);

  useEffect(() => {
    if (!step) return;
    /* navigate to the tab of this step */
    if (step.view !== "same" && useEpigenStore.getState().view !== step.view) {
      setView(step.view);
    }
    /* wait for the target to mount (view switch remounts content) */
    let tries = 0;
    const tick = () => {
      const el = step.target ? document.querySelector<HTMLElement>(step.target) : null;
      if (el || !step.target) {
        resolve();
        return;
      }
      tries += 1;
      if (tries > 20) {
        setMissing(true);
        return;
      }
      poll.current = setTimeout(tick, 150);
    };
    poll.current = setTimeout(tick, 60);
    return () => {
      if (poll.current) clearTimeout(poll.current);
    };
  }, [idx, step, setView, resolve]);

  /* keep positions correct on resize/scroll */
  useEffect(() => {
    if (idx < 0) return;
    const on = () => {
      if (raf.current) cancelAnimationFrame(raf.current);
      raf.current = requestAnimationFrame(resolve);
    };
    window.addEventListener("resize", on);
    window.addEventListener("scroll", on, true);
    return () => {
      window.removeEventListener("resize", on);
      window.removeEventListener("scroll", on, true);
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [idx, resolve]);

  /* CLAMP the card inside the viewport — the estimated height (300px) is
     usually smaller than the real card (art + tip + buttons), which pushed
     the Next button below the fold on normal laptop sizes. Measure the real
     card after render and shift it up/left so everything stays visible. */
  useEffect(() => {
    if (idx < 0 || !cardPos) return;
    const clamp = () => {
      const el = cardRef.current;
      if (!el) return;
      const h = el.offsetHeight;
      const w = el.offsetWidth;
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      setCardPos((p) => {
        if (!p) return p;
        const left = Math.max(8, Math.min(p.left, vw - w - 8));
        const top = Math.max(8, Math.min(p.top, vh - h - 8));
        if (left === p.left && top === p.top) return p;
        return { left, top };
      });
    };
    clamp();
    /* re-clamp when the card content settles (fonts/images/animation) */
    const t1 = setTimeout(clamp, 60);
    const t2 = setTimeout(clamp, 350);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
    /* setCardPos returns the same object when nothing moves, so depending on
       cardPos cannot loop — and it lets the clamp react to resolve()'s update */
  }, [idx, step, cardPos]);

  /* also re-clamp when the window resizes while the card is mounted */
  useEffect(() => {
    if (idx < 0) return;
    const onResize = () => {
      const el = cardRef.current;
      if (!el) return;
      const h = el.offsetHeight;
      const w = el.offsetWidth;
      setCardPos((p) => {
        if (!p) return p;
        const left = Math.max(8, Math.min(p.left, window.innerWidth - w - 8));
        const top = Math.max(8, Math.min(p.top, window.innerHeight - h - 8));
        return { left, top };
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [idx]);

  /* keyboard: ← → between steps, Esc closes */
  useEffect(() => {
    if (idx < 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") goto(idx + 1);
      else if (e.key === "ArrowLeft") goto(idx - 1);
      else if (e.key === "Escape") close(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [idx]);

  if (!step) return null;

  return (
    <>
      {/* dark overlay with a hole for the target */}
      {box && (
        <>
          <motion.div
            key={`spot-${idx}`}
            className="fixed z-[92] pointer-events-none"
            style={{
              left: box.x,
              top: box.y,
              width: box.w,
              height: box.h,
              borderRadius: 14,
              boxShadow: "0 0 0 9999px rgba(2,16,28,0.62)",
            }}
            initial={false}
            animate={{ left: box.x, top: box.y, width: box.w, height: box.h }}
            transition={{ type: "spring", stiffness: 320, damping: 30 }}
          >
            {/* pulsing ring */}
            <div className="absolute inset-0 rounded-[14px] ring-2 ring-[#2563EB] animate-pulse pointer-events-none" />
          </motion.div>
          {/* click-here pin */}
          <div
            className="fixed z-[94] pointer-events-none"
            style={{ left: box.x + box.w - 6, top: box.y - 6 }}
          >
            <motion.div
              className="w-10 h-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#2563EB] shadow-xl flex items-center justify-center"
              animate={{ scale: [1, 1.15, 1] }}
              transition={{ repeat: Infinity, duration: 1.4 }}
            >
              <MousePointerClick className="w-5 h-5 text-white" />
            </motion.div>
          </div>
        </>
      )}

      {/* tooltip card */}
      <div
        ref={cardRef}
        className={cn(
          "fixed z-[93] w-[380px] max-w-[calc(100vw-32px)]",
          !cardPos && "inset-x-4 bottom-6 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:bottom-10"
        )}
        style={cardPos ? { left: cardPos.left, top: cardPos.top } : undefined}
      >
        <motion.div
          key={`card-${idx}`}
          initial={{ opacity: 0, y: 14, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.3 }}
          className="rounded-2xl overflow-hidden shadow-2xl border border-gray-200 bg-white"
        >
          <div className={cn("bg-gradient-to-r px-5 py-3.5 text-white flex items-center gap-3", step.color)}>
            <span className="text-[11px] font-bold bg-white/20 rounded-full px-2 py-0.5 tabular-nums shrink-0">
              {idx + 1}/{STEPS.length}
            </span>
            <h2 className="text-[15px] font-bold flex-1 truncate">{step.title}</h2>
            <button
              onClick={() => close(false)}
              aria-label="Close demo"
              className="p-1.5 rounded-lg hover:bg-white/20 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div
            className="p-4 overflow-y-auto"
            style={{ maxHeight: "calc(100vh - 200px)" }}
          >
            <DemoArt kind={step.art} />
            <p className="text-[13px] text-gray-700 leading-relaxed mt-3">{step.body}</p>
            {step.tip && (
              <p className="text-[11.5px] text-gray-500 mt-2 flex gap-1.5 bg-gray-50 border border-gray-100 rounded-lg px-2.5 py-2">
                <Compass className="w-3.5 h-3.5 text-[#2563EB] shrink-0 mt-0.5" />
                {step.tip}
              </p>
            )}
            {/* progress dots */}
            <div className="flex items-center gap-1 mt-3.5">
              {STEPS.map((_, i) => (
                <button
                  key={i}
                  onClick={() => goto(i)}
                  aria-label={`Step ${i + 1}`}
                  className={cn(
                    "h-1.5 rounded-full transition-all",
                    i === idx ? "w-6 bg-[#2563EB]" : "w-1.5 bg-gray-200 hover:bg-gray-300"
                  )}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 px-4 py-3 border-t border-gray-100 bg-gray-50/70">
            <button
              onClick={() => goto(0)}
              className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-200/70 rounded-lg transition-colors"
              title="Restart demo"
              aria-label="Restart demo"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => close(false)}
              className="text-[12px] font-semibold text-gray-500 hover:text-gray-700 px-1.5"
            >
              Skip
            </button>
            <div className="flex-1" />
            <button
              onClick={() => goto(idx - 1)}
              disabled={idx === 0}
              className="flex items-center gap-1 text-[12.5px] font-semibold text-gray-600 hover:bg-gray-200/70 disabled:opacity-40 px-2.5 py-1.5 rounded-lg transition-colors"
            >
              <ChevronLeft className="w-4 h-4" /> Previous
            </button>
            {last ? (
              <button
                onClick={() => close(true)}
                className="flex items-center gap-1.5 bg-[#2563EB] hover:bg-blue-700 text-white text-[12.5px] font-bold px-4 py-2 rounded-lg transition-colors"
              >
                <Workflow className="w-4 h-4" /> Start researching
              </button>
            ) : (
              <button
                onClick={() => goto(idx + 1)}
                className="flex items-center gap-1 bg-[#2563EB] hover:bg-blue-700 text-white text-[12.5px] font-bold px-4 py-2 rounded-lg transition-colors"
              >
                Next <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </motion.div>

        {missing && (
          <p className="text-[11px] text-gray-500 mt-2 bg-white border border-dashed border-gray-300 rounded-lg px-3 py-1.5">
            (This control isn't on this screen right now — the demo still applies.)
          </p>
        )}
      </div>
    </>
  );
}
