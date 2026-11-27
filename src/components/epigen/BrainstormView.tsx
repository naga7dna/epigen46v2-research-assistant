"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  Bookmark,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  History as HistoryIcon,
  Lightbulb,
  Link as LinkIcon,
  Loader2,
  Repeat,
  Scissors,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Wrench,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { apiPost } from "@/lib/client-ai";
import type { ScamperCard } from "@/lib/types";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const ICONS: Record<string, React.ElementType> = {
  Repeat,
  Link: LinkIcon,
  Wrench,
  SlidersHorizontal,
  ExternalLink,
  Scissors,
  ArrowLeftRight,
};

const COLOR_CLASSES: Record<string, { bg: string; ring: string }> = {
  red: { bg: "bg-red-500", ring: "bg-red-50 border-red-200" },
  orange: { bg: "bg-orange-500", ring: "bg-orange-50 border-orange-200" },
  yellow: { bg: "bg-yellow-500", ring: "bg-yellow-50 border-yellow-200" },
  green: { bg: "bg-green-600", ring: "bg-green-50 border-green-200" },
  blue: { bg: "bg-blue-600", ring: "bg-blue-50 border-blue-200" },
  purple: { bg: "bg-purple-600", ring: "bg-purple-50 border-purple-200" },
  pink: { bg: "bg-pink-500", ring: "bg-pink-50 border-pink-200" },
};

function CardIcon({ card }: { card: ScamperCard }) {
  const Icon = ICONS[card.icon] ?? Sparkles;
  const color = COLOR_CLASSES[card.color] ?? COLOR_CLASSES.blue;
  return (
    <div
      className={cn("w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0", color.bg)}
    >
      <Icon className="w-5 h-5" />
    </div>
  );
}

export default function BrainstormView() {
  const {
    brainstormTopic,
    setBrainstormTopic,
    brainstormMode,
    setBrainstormMode,
    scamperCards,
    setScamperCards,
    brainstormLoading,
    setBrainstormLoading,
    brainstormHistory,
    pushBrainstormHistory,
    goToSearch,
    setNotesCount,
    topic,
    sidebarMode,
  } = useEpigenStore();

  const [modeOpen, setModeOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [starred, setStarred] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const autoRan = useRef(false);

  async function generate(topicInput?: string, modeInput?: "Topics" | "Questions") {
    const topic = (topicInput ?? brainstormTopic).trim();
    const mode = modeInput ?? brainstormMode;
    if (!topic) {
      toast({ title: "Enter a topic to brainstorm" });
      return;
    }
    setBrainstormTopic(topic);
    setBrainstormLoading(true);
    try {
      const data = await apiPost<{ cards?: ScamperCard[]; error?: string }>(
        "/api/brainstorm",
        { topic, mode }
      );
      if (data.cards) {
        setScamperCards(data.cards);
        pushBrainstormHistory(topic);
      } else {
        toast({ title: "Brainstorm failed", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error", variant: "destructive" });
    } finally {
      setBrainstormLoading(false);
    }
  }

  /* Regenerate a single card */
  async function regenerateCard(card: ScamperCard) {
    if (!brainstormTopic.trim()) return;
    setRefreshing(card.key);
    try {
      const data = await apiPost<{ cards?: ScamperCard[] }>("/api/brainstorm", {
        topic: brainstormTopic,
        mode: brainstormMode,
      });
      if (data.cards) {
        const fresh = (data.cards as ScamperCard[]).find((c) => c.key === card.key);
        if (fresh) {
          setScamperCards(scamperCards.map((c) => (c.key === card.key ? fresh : c)));
          toast({ title: `${card.title} refreshed` });
        }
      }
    } catch {
      toast({ title: "Could not refresh this idea", variant: "destructive" });
    } finally {
      setRefreshing(null);
    }
  }

  async function saveIdea(card: ScamperCard) {
    try {
      const res = await fetch("/api/project/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `Idea (${card.title}) — ${brainstormTopic}`,
          content: card.idea,
          kind: "brainstorm",
        }),
      });
      const data = await res.json();
      if (data.noteCount !== undefined) setNotesCount(data.noteCount);
      toast({ title: "Idea saved", description: "Added to your project notes (Review stage)." });
    } catch {
      toast({ title: "Could not save idea", variant: "destructive" });
    }
  }

  function copyIdea(card: ScamperCard) {
    navigator.clipboard?.writeText(card.idea);
    setCopied(card.key);
    setTimeout(() => setCopied(null), 1500);
    toast({ title: "Copied to clipboard" });
  }

  /* Prefill from the active topic (cross-stage connection) */
  useEffect(() => {
    if (!brainstormTopic.trim() && topic.trim()) {
      setBrainstormTopic(topic);
    }
     
  }, []);

  /* Auto-generate when arriving from another view with a topic set */
  useEffect(() => {
    const seed = (brainstormTopic.trim() || topic.trim()) as string;
    if (seed && scamperCards.length === 0 && !autoRan.current) {
      autoRan.current = true;
      void generate(seed);
    }
     
  }, [brainstormTopic]);

  return (
    <div className="flex-1 overflow-y-auto epi-scroll">
      <div
        className={`${sidebarMode === "rail" ? "max-w-5xl" : "max-w-3xl"} mx-auto p-5 sm:p-7 transition-all`}
      >
        {/* Header */}
        <div className="text-center mb-6">
          <h1 className="font-serif-epi text-3xl font-semibold text-gray-800">
            Brainstorm Topic
          </h1>
          <p className="text-sm text-gray-500 mt-1.5">
            Unlock Fresh Ideas: Enter Your Keywords to Spark Creativity!
          </p>
        </div>

        {/* Input card */}
        <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-4 mb-6">
          <div className="flex flex-col sm:flex-row gap-3">
            {/* Mode dropdown */}
            <div className="relative shrink-0">
              <button
                onClick={() => setModeOpen((o) => !o)}
                className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5 text-sm text-gray-700 hover:bg-gray-100 transition-colors w-full sm:w-auto"
              >
                <Sparkles className="w-4 h-4 text-[#2563EB]" />
                <span className="text-gray-400">Generate Topics or Questions?</span>
                <span className="font-semibold">{brainstormMode}</span>
                <ChevronDown className="w-4 h-4 text-gray-400" />
              </button>
              {modeOpen && (
                <div className="absolute z-20 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg py-1 w-44">
                  {(["Topics", "Questions"] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => {
                        setBrainstormMode(m);
                        setModeOpen(false);
                        if (brainstormTopic.trim() && scamperCards.length > 0) {
                          void generate(brainstormTopic, m);
                        }
                      }}
                      className={cn(
                        "w-full text-left px-3.5 py-2 text-sm hover:bg-gray-50",
                        m === brainstormMode ? "font-semibold text-[#2563EB]" : "text-gray-600"
                      )}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Topic input */}
            <div className="flex-1 flex items-center gap-2 border-b-2 border-gray-200 focus-within:border-[#2563EB] px-1 py-1.5 transition-colors">
              <Lightbulb className="w-4 h-4 text-[#F59E0B] shrink-0" />
              <input
                value={brainstormTopic}
                onChange={(e) => setBrainstormTopic(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && generate()}
                placeholder="e.g. Gene expression profiles of endometrium from women across the menstrual cycle"
                className="flex-1 bg-transparent outline-none text-sm text-gray-800 min-w-0"
                aria-label="Brainstorm topic"
              />
            </div>
          </div>

          {/* Buttons */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 mt-4">
            <button
              onClick={() => generate()}
              disabled={brainstormLoading}
              className="bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold px-5 py-2.5 rounded-full flex items-center gap-1.5 transition-colors"
            >
              {brainstormLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Lightbulb className="w-4 h-4" />
              )}
              Generate Ideas
            </button>
            <button
              onClick={() => {
                if (brainstormTopic.trim()) goToSearch(brainstormTopic.trim());
              }}
              className="border border-[#2563EB] text-[#2563EB] hover:bg-blue-50 text-sm font-semibold px-4 py-2.5 rounded-full transition-colors"
            >
              Advanced Search
            </button>
            <div className="relative">
              <button
                onClick={() => setHistoryOpen((o) => !o)}
                className="border border-[#2563EB] text-[#2563EB] hover:bg-blue-50 text-sm font-semibold px-4 py-2.5 rounded-full flex items-center gap-1.5 transition-colors"
              >
                <HistoryIcon className="w-4 h-4" /> History
              </button>
              {historyOpen && (
                <div className="absolute z-20 mt-1 right-0 bg-white border border-gray-200 rounded-lg shadow-lg py-1 w-72 max-h-64 overflow-y-auto epi-scroll">
                  {brainstormHistory.length === 0 ? (
                    <p className="px-3.5 py-2.5 text-xs text-gray-400">No history yet</p>
                  ) : (
                    brainstormHistory.map((h) => (
                      <button
                        key={h}
                        onClick={() => {
                          setHistoryOpen(false);
                          void generate(h);
                        }}
                        className="w-full text-left px-3.5 py-2 text-xs text-gray-600 hover:bg-gray-50 truncate"
                      >
                        {h}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* SCAMPER cards */}
        {brainstormLoading ? (
          <div className="flex flex-col items-center justify-center py-14 bg-white rounded-xl border border-gray-200">
            <div className="flex items-center gap-1.5 mb-4">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="w-2.5 h-2.5 rounded-full bg-[#F59E0B] epi-dot"
                  style={{ animationDelay: `${i * 0.2}s` }}
                />
              ))}
            </div>
            <p className="text-sm font-medium text-gray-600">
              Applying SCAMPER to “{brainstormTopic.slice(0, 48)}
              {brainstormTopic.length > 48 ? "…" : ""}”…
            </p>
          </div>
        ) : scamperCards.length > 0 ? (
          <div className="space-y-4">
            {scamperCards.map((card, idx) => {
              const color = COLOR_CLASSES[card.color] ?? COLOR_CLASSES.blue;
              return (
                <div
                  key={card.key}
                  className="epi-fade-up bg-white border border-gray-200 rounded-xl p-5 shadow-sm"
                  style={{ animationDelay: `${Math.min(idx * 0.06, 0.5)}s` }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <CardIcon card={card} />
                      <div className="min-w-0">
                        <h3 className="text-base font-bold text-gray-800 flex items-center gap-2">
                          {card.title}
                          <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded border", color.ring, "text-gray-500")}>
                            {card.letter}
                          </span>
                        </h3>
                        <p className="text-[13px] text-[#2563EB] font-medium">
                          {card.question}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => regenerateCard(card)}
                        className="p-1.5 rounded-md text-gray-400 hover:text-[#2563EB] hover:bg-blue-50 transition-colors"
                        title="Regenerate this idea"
                        aria-label="Regenerate"
                      >
                        {refreshing === card.key ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Repeat className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        onClick={() => copyIdea(card)}
                        className="p-1.5 rounded-md text-gray-400 hover:text-[#2563EB] hover:bg-blue-50 transition-colors"
                        title="Copy"
                        aria-label="Copy"
                      >
                        {copied === card.key ? (
                          <Check className="w-4 h-4 text-green-600" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        onClick={() => saveIdea(card)}
                        className="p-1.5 rounded-md text-gray-400 hover:text-[#2563EB] hover:bg-blue-50 transition-colors"
                        title="Save to project notes"
                        aria-label="Save"
                      >
                        <Bookmark className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => goToSearch(card.idea)}
                        className="p-1.5 rounded-md text-gray-400 hover:text-[#2563EB] hover:bg-blue-50 transition-colors"
                        title="Search papers for this idea"
                        aria-label="Search papers"
                      >
                        <Search className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() =>
                          setStarred((s) => {
                            const next = new Set(s);
                            if (next.has(card.key)) next.delete(card.key);
                            else next.add(card.key);
                            return next;
                          })
                        }
                        className="p-1.5 rounded-md transition-colors"
                        title="Star"
                        aria-label="Star"
                      >
                        <Star
                          className={cn(
                            "w-4 h-4",
                            starred.has(card.key)
                              ? "fill-yellow-400 text-yellow-400"
                              : "text-gray-400 hover:text-yellow-400"
                          )}
                        />
                      </button>
                    </div>
                  </div>
                  <div className={cn("mt-3.5 rounded-lg border px-4 py-3", color.ring)}>
                    <p className="text-sm text-gray-700 leading-relaxed">{card.idea}</p>
                  </div>
                  <button
                    onClick={() => goToSearch(card.idea)}
                    className="mt-3 text-xs font-semibold text-[#2563EB] hover:underline flex items-center gap-1"
                  >
                    Find papers for this idea <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-14 bg-white rounded-xl border border-dashed border-gray-300 text-center px-6">
            <Lightbulb className="w-10 h-10 text-gray-300 mb-3" />
            <p className="text-base font-medium text-gray-600">No ideas yet</p>
            <p className="text-sm text-gray-400 mt-1 max-w-sm">
              Enter a topic above and hit <span className="font-semibold">Generate Ideas</span> —
              the SCAMPER engine will produce seven creative angles.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
