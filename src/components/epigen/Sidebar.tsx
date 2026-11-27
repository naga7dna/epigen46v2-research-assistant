"use client";

import { useState } from "react";
import {
  Bot,
  Boxes,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Columns3,
  Download,
  FileText,
  FolderOpen,
  Globe2,
  Lightbulb,
  Lock,
  Map,
  Network,
  PanelLeftClose,
  PenLine,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import type { ViewKind } from "@/lib/types";
import { cn } from "@/lib/utils";

const FIND_ITEMS: { key: ViewKind; label: string; icon: React.ElementType }[] = [
  { key: "topic-map", label: "Topic Map", icon: Map },
  { key: "search-papers", label: "Search Papers", icon: FileText },
  { key: "compare-papers", label: "Compare Papers", icon: Columns3 },
  { key: "related-papers", label: "Related Papers", icon: Network },
  { key: "brainstorm", label: "Brainstorm Topic", icon: Lightbulb },
  { key: "trends", label: "Research Trends", icon: TrendingUp },
];

const STAGE_ITEMS: { key: ViewKind; label: string; icon: React.ElementType; color: string }[] = [
  { key: "review", label: "Review", icon: ClipboardList, color: "#8B5CF6" },
  { key: "write", label: "Write", icon: PenLine, color: "#F59E0B" },
];

const DESIGN_ITEMS: { key: ViewKind; label: string; icon: React.ElementType }[] = [
  { key: "design", label: "Pipeline Designer", icon: Boxes },
];

const TOOL_ITEMS: { key: ViewKind; label: string; icon: React.ElementType }[] = [
  { key: "agent", label: "Research Agent", icon: Bot },
  { key: "export", label: "Findings & Export", icon: Download },
];

/* -------------------------------------------------------------------------- */
/*                                   RAIL                                     */
/* -------------------------------------------------------------------------- */

export function SidebarRail({
  onHover,
  onToggleExpand,
}: {
  onHover: () => void;
  onToggleExpand: () => void;
}) {
  const view = useEpigenStore((s) => s.view);
  const setView = useEpigenStore((s) => s.setView);
  const user = useEpigenStore((s) => s.user);
  const initials = (user?.username ?? "u").slice(0, 2).toUpperCase();

  const items: { key: ViewKind; label: string; icon: React.ElementType }[] = [
    ...FIND_ITEMS,
    ...STAGE_ITEMS,
    ...DESIGN_ITEMS,
    ...TOOL_ITEMS,
    ...(user?.isAdmin ? [{ key: "admin" as ViewKind, label: "Admin", icon: ShieldCheck }] : []),
  ];

  return (
    <aside
      onMouseEnter={onHover}
      className="hidden lg:flex w-14 shrink-0 bg-gray-50 border-r border-gray-200 flex-col items-center py-3 gap-1"
      aria-label="Sidebar (icons — hover to expand)"
    >
      <button
        onClick={onToggleExpand}
        title="Pin sidebar open"
        aria-label="Pin sidebar open"
        className="w-9 h-9 rounded-lg bg-[#2563EB] text-white flex items-center justify-center hover:bg-blue-700 transition-colors mb-2"
      >
        <span className="font-bold text-sm">{initials}</span>
      </button>

      <div className="w-8 border-t border-gray-200 mb-1" />

      {items.map((item) => {
        const Icon = item.icon;
        const active = view === item.key;
        return (
          <button
            key={item.key}
            onClick={() => setView(item.key)}
            title={item.label}
            aria-label={item.label}
            className={cn(
              "w-9 h-9 rounded-lg flex items-center justify-center transition-colors relative",
              active
                ? "bg-[#2563EB] text-white shadow-sm"
                : "text-gray-500 hover:bg-gray-200/70 hover:text-gray-800"
            )}
          >
            <Icon className="w-4 h-4" />
            {active && (
              <span className="absolute -left-[7px] top-1/2 -translate-y-1/2 w-1 h-5 bg-[#2563EB] rounded-r" />
            )}
          </button>
        );
      })}

      <div className="mt-auto">
        <button
          onClick={onToggleExpand}
          title="Show full sidebar"
          aria-label="Show full sidebar"
          className="w-9 h-9 rounded-lg flex items-center justify-center text-gray-400 hover:bg-gray-200/70 hover:text-gray-700 transition-colors"
        >
          <PanelLeftClose className="w-4 h-4 rotate-180" />
        </button>
      </div>
    </aside>
  );
}

/* -------------------------------------------------------------------------- */
/*                                   FULL                                     */
/* -------------------------------------------------------------------------- */

export default function Sidebar({
  onClose,
  onCollapse,
  overlay = false,
}: {
  onClose?: () => void;
  onCollapse?: () => void;
  overlay?: boolean;
}) {
  const view = useEpigenStore((s) => s.view);
  const setView = useEpigenStore((s) => s.setView);
  const project = useEpigenStore((s) => s.project);
  const topic = useEpigenStore((s) => s.topic);
  const user = useEpigenStore((s) => s.user);
  const initials = (user?.username ?? "u").slice(0, 2).toUpperCase();

  const [findOpen, setFindOpen] = useState(true);

  const isFindView = [
    "topic-map",
    "search-papers",
    "compare-papers",
    "related-papers",
    "brainstorm",
    "trends",
  ].includes(view);

  const navigate = (key: ViewKind) => {
    setView(key);
    onClose?.();
  };

  return (
    <aside
      className={cn(
        "w-[264px] shrink-0 bg-gray-50 border-r border-gray-200 flex flex-col overflow-y-auto epi-scroll",
        overlay
          ? "fixed lg:absolute inset-y-0 left-0 z-50 shadow-2xl"
          : "static"
      )}
    >
      {/* Mobile close header */}
      <div className="lg:hidden flex items-center justify-between px-3 pt-3">
        <img src="/epigen46-logo.png" alt="epigen46" className="h-6 w-auto" />
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-gray-600 p-1.5"
          aria-label="Close sidebar"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* logo + collapse control (desktop) */}
      <div className="hidden lg:flex items-center justify-between px-3 pt-3">
        <img src="/epigen46-logo.png" alt="epigen46" className="h-7 w-auto" />
        {onCollapse ? (
          <button
            onClick={onCollapse}
            title="Hide panel — hover the icon strip to bring it back"
            className="flex items-center gap-1 text-[10px] font-semibold text-gray-400 hover:text-gray-600 bg-white border border-gray-200 rounded-md px-1.5 py-1 transition-colors"
          >
            <PanelLeftClose className="w-3.5 h-3.5" />
            Hide
          </button>
        ) : (
          <span className="text-[10px] font-bold text-[#F59E0B]">v2</span>
        )}
      </div>

      {/* Workspace header */}
      <div className="p-3 border-b border-gray-200/70">
        <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-lg px-2.5 py-2 shadow-sm">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-orange-300 to-orange-500 flex items-center justify-center text-white text-[11px] font-bold shrink-0">
            {initials}
          </div>
          <div className="leading-tight overflow-hidden">
            <div className="text-[10px] text-gray-400 uppercase">Workspace</div>
            <div className="text-sm font-semibold text-gray-800 truncate">
              {user?.username ?? "My"}&apos;s Workspace
            </div>
          </div>
          <Lock className="w-3.5 h-3.5 text-gray-400 ml-auto shrink-0" />
        </div>
      </div>

      {/* Project card */}
      <div className="px-3 pt-3">
        <div className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider px-1 mb-1.5">
          Project
        </div>
        <div className="bg-white border border-gray-200 rounded-lg p-3 shadow-sm">
          <button
            onClick={() => navigate("review")}
            className="flex items-center justify-between w-full text-sm font-semibold text-gray-800 hover:text-[#2563EB] transition-colors"
          >
            <span className="truncate">{project.name}</span>
            <ChevronRight className="w-4 h-4 text-gray-400" />
          </button>
          <div className="flex items-center gap-1.5 mt-2 flex-wrap">
            <span className="bg-blue-100 text-blue-700 text-[10px] font-bold px-2 py-0.5 rounded-md">
              {project.paperCount} Papers
            </span>
            <span className="bg-green-100 text-green-700 text-[10px] font-bold px-2 py-0.5 rounded-md">
              {project.noteCount} Notes
            </span>
            {topic && (
              <span className="text-orange-500 text-[10px] font-bold px-1 truncate max-w-[120px]">
                “{topic.slice(0, 18)}{topic.length > 18 ? "…" : ""}”
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Feature cards */}
      <div className="px-3 pt-3 space-y-2">
        <button
          onClick={() => navigate("trends")}
          className="w-full flex items-center gap-3 bg-white border border-gray-200 rounded-lg p-3 shadow-sm hover:border-blue-300 transition-colors text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-sky-100 flex items-center justify-center shrink-0">
            <Globe2 className="w-4 h-4 text-sky-600" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold text-gray-800">Personalized Feed</div>
            <div className="text-[11px] text-gray-400">Updates & trending research</div>
          </div>
        </button>
        <button
          onClick={() => navigate("agent")}
          className="w-full flex items-center gap-3 bg-white border border-gray-200 rounded-lg p-3 shadow-sm hover:border-blue-300 transition-colors text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-violet-100 flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4 text-violet-600" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold text-gray-800">Research Agent</div>
            <div className="text-[11px] text-gray-400">Give one goal — it does the rest</div>
          </div>
        </button>
      </div>

      {/* FIND */}
      <nav className="px-3 pt-4">
        <div>
          <button
            onClick={() => setFindOpen((o) => !o)}
            className={cn(
              "w-full flex items-center gap-2 px-2 py-2 rounded-lg text-sm font-semibold transition-colors",
              isFindView
                ? "bg-[#2563EB] text-white"
                : "text-gray-700 hover:bg-gray-200/70"
            )}
          >
            <Search className="w-4 h-4" />
            <span className="flex-1 text-left">Find</span>
            {findOpen ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </button>
          {findOpen && (
            <div className="mt-1 ml-3 space-y-0.5 border-l-2 border-gray-200 pl-2">
              {FIND_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = view === item.key;
                return (
                  <button
                    key={item.key}
                    onClick={() => navigate(item.key)}
                    className={cn(
                      "w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-[13px] font-medium transition-colors",
                      active
                        ? "bg-[#2563EB] text-white shadow-sm"
                        : "text-gray-600 hover:bg-gray-200/70 hover:text-gray-800"
                    )}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Review & Write */}
        {STAGE_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.key;
          return (
            <button
              key={item.key}
              onClick={() => navigate(item.key)}
              className={cn(
                "w-full flex items-center gap-2 px-2 py-2 rounded-lg text-sm font-semibold transition-colors mt-1",
                active ? "text-white shadow-sm" : "text-gray-700 hover:bg-gray-200/70"
              )}
              style={active ? { backgroundColor: item.color } : undefined}
            >
              <Icon className="w-4 h-4" />
              <span className="flex-1 text-left">{item.label}</span>
            </button>
          );
        })}

        {/* DESIGN */}
        <div className="pt-4">
          <div className="flex items-center gap-2 px-2 py-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-widest">
            <Boxes className="w-3.5 h-3.5" /> Design
          </div>
          {DESIGN_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.key;
            return (
              <button
                key={item.key}
                onClick={() => navigate(item.key)}
                className={cn(
                  "w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-[13px] font-semibold transition-colors",
                  active
                    ? "bg-emerald-500 text-white shadow-sm"
                    : "text-gray-600 hover:bg-gray-200/70 hover:text-gray-800"
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="flex-1 text-left">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Agent & Export */}
        {TOOL_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.key;
          return (
            <button
              key={item.key}
              onClick={() => navigate(item.key)}
              className={cn(
                "w-full flex items-center gap-2 px-2 py-2 rounded-lg text-sm font-semibold transition-colors mt-1",
                active
                  ? "bg-gradient-to-r from-[#2563EB] to-violet-600 text-white shadow-sm"
                  : "text-gray-700 hover:bg-gray-200/70"
              )}
            >
              <Icon className="w-4 h-4" />
              <span className="flex-1 text-left">{item.label}</span>
            </button>
          );
        })}

        {/* Admin */}
        {user?.isAdmin && (
          <button
            onClick={() => navigate("admin")}
            className={cn(
              "w-full flex items-center gap-2 px-2 py-2 rounded-lg text-sm font-semibold transition-colors mt-1",
              view === "admin"
                ? "bg-gray-800 text-white"
                : "text-gray-700 hover:bg-gray-200/70"
            )}
          >
            <ShieldCheck className="w-4 h-4" />
            <span className="flex-1 text-left">Admin</span>
          </button>
        )}
      </nav>

      {/* Workspace tools */}
      <div className="px-3 pt-5 pb-6">
        <div className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider px-1 mb-1.5">
          Workspace Tools
        </div>
        <div className="space-y-0.5">
          <button
            onClick={() => window.dispatchEvent(new CustomEvent("epigen46:open-tour"))}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-[13px] font-medium text-gray-600 hover:bg-gray-200/70 hover:text-gray-800 transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            Help & demo tour
          </button>
          {user ? (
            <button
              onClick={() => window.dispatchEvent(new CustomEvent("epigen46:open-project-menu"))}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-[13px] font-medium text-gray-600 hover:bg-gray-200/70 hover:text-gray-800 transition-colors"
            >
              <FolderOpen className="w-4 h-4" />
              Manage Projects
            </button>
          ) : (
            <button
              onClick={() =>
                useEpigenStore.getState().openLoginGate(
                  "Sign in to create and switch between projects.",
                  () => useEpigenStore.getState().setView("topic-map"),
                  true
                )
              }
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-[13px] font-medium text-gray-600 hover:bg-gray-200/70 hover:text-gray-800 transition-colors"
            >
              <FolderOpen className="w-4 h-4" />
              Manage Projects
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
