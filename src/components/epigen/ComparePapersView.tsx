"use client";

import { useEffect, useRef, useState } from "react";
import {
  BookmarkPlus,
  Check,
  ChevronRight,
  Columns3,
  Download,
  Loader2,
  Network,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { apiPost } from "@/lib/client-ai";
import type { CompareTableData } from "@/lib/types";
import { SourceBadge } from "./PaperList";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const EXAMPLES = [
  "Compare SGLT2 inhibitor outcomes in heart failure trials",
  "Compare ML methods for protein structure prediction with number of samples used",
  "Compare CRISPR delivery methods and their editing efficiency",
];

const LOADING_STEPS = [
  "Understanding your research question",
  "Designing the right columns for your comparison",
  "Screening academic sources (PubMed, GEO, arXiv…)",
  "Extracting data from each paper",
  "Synthesizing the results",
];

export default function ComparePapersView() {
  const {
    comparePrompt,
    setComparePrompt,
    compareTable,
    setCompareTable,
    compareLoading,
    setCompareLoading,
    compareError,
    setCompareError,
    setView,
    setRelatedSeed,
    sidebarMode,
  } = useEpigenStore();

  const autoRan = useRef(false);
  const [loadStep, setLoadStep] = useState(0);
  const [summaryOpen, setSummaryOpen] = useState(true);
  const [savingPapers, setSavingPapers] = useState(false);

  /* add-column form */
  const [addColumnOpen, setAddColumnOpen] = useState(false);
  const [newColName, setNewColName] = useState("");
  const [newColDesc, setNewColDesc] = useState("");
  const [columnBusy, setColumnBusy] = useState(false);

  /* add-paper */
  const [addingPaper, setAddingPaper] = useState(false);

  /* rename-column */
  const [renamingCol, setRenamingCol] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  /* inline cell editing */
  const [editingCell, setEditingCell] = useState<{ row: number; col: string } | null>(null);
  const [cellValue, setCellValue] = useState("");

  /* advance the fake workflow steps while loading */
  useEffect(() => {
    if (!compareLoading) {
      setLoadStep(0);
      return;
    }
    const t = setInterval(
      () => setLoadStep((s) => Math.min(s + 1, LOADING_STEPS.length - 1)),
      5000
    );
    return () => clearInterval(t);
  }, [compareLoading]);

  /* ------------------------------ generation ------------------------------ */

  async function generateTable(promptInput?: string) {
    const prompt = (promptInput ?? comparePrompt).trim();
    if (!prompt) {
      toast({ title: "Describe what you want to compare first" });
      return;
    }
    /* guests get the login gate once; accounts and chosen guests run through */
    if (!useEpigenStore.getState().user && !useEpigenStore.getState().gateDismissed) {
      useEpigenStore.getState().openLoginGate(
        "Sign in to build an AI comparison table — guests can continue too.",
        () => void generateTableAfter(prompt)
      );
      return;
    }
    await generateTableAfter(prompt);
  }

  async function generateTableAfter(prompt: string) {
    setComparePrompt(prompt);
    setCompareLoading(true);
    setCompareError(null);
    setCompareTable(null);
    setAddColumnOpen(false);
    try {
      const data = await apiPost<{ table?: CompareTableData; error?: string }>(
        "/api/compare",
        { prompt }
      );
      if (data.table) {
        setCompareTable(data.table);
        setSummaryOpen(true);
      } else {
        setCompareError(data.error ?? "Generation failed");
        toast({
          title: "Could not build the table",
          description: data.error ?? "Try rephrasing your prompt.",
          variant: "destructive",
        });
      }
    } catch {
      setCompareError("Network error");
      toast({ title: "Network error", description: "Please try again.", variant: "destructive" });
    } finally {
      setCompareLoading(false);
    }
  }

  /* auto-run ONCE on mount when arriving with a prompt from another view
     (mount-only deps so typing in the input never triggers generation) */
  useEffect(() => {
    if (comparePrompt && !compareTable && !compareLoading && !compareError && !autoRan.current) {
      autoRan.current = true;
      void generateTable(comparePrompt);
    }
  }, []);

  /* ------------------------------ mutations ------------------------------- */

  function updateTable(mutator: (t: CompareTableData) => CompareTableData) {
    setCompareTable((prev) => (prev ? mutator(prev) : prev));
  }

  async function submitNewColumn() {
    if (!compareTable) return;
    const name = newColName.trim();
    if (!name) {
      toast({ title: "Name the column first" });
      return;
    }
    const desc = newColDesc.trim() || undefined;
    const colId = `c-${Date.now()}`;

    /* optimistic insert with pending values */
    updateTable((t) => ({
      ...t,
      columns: [...t.columns, { id: colId, name, description: desc }],
      rows: t.rows.map((r) => ({ ...r, cells: { ...r.cells, [colId]: "…" } })),
    }));
    setAddColumnOpen(false);
    setNewColName("");
    setNewColDesc("");
    setColumnBusy(true);

    try {
      const data = await apiPost<{
        values?: { title: string; value: string }[];
      }>("/api/compare/column", {
        prompt: compareTable.prompt,
        column: { name, description: desc },
        existingColumns: compareTable.columns.map((c) => c.name),
        rows: compareTable.rows.map((r) => ({
          title: r.paper.title,
          authors: r.paper.authors,
          year: r.paper.year,
          abstract: r.paper.abstract,
        })),
      });
      if (Array.isArray(data.values) && data.values.length > 0) {
        const byTitle = new Map<string, string>();
        for (const v of data.values) if (v.title) byTitle.set(v.title, v.value);
        updateTable((t) => ({
          ...t,
          rows: t.rows.map((r) => ({
            ...r,
            cells: {
              ...r.cells,
              [colId]: byTitle.get(r.paper.title)?.trim() || "Not reported",
            },
          })),
        }));
        toast({
          title: `“${name}” column added`,
          description: `AI filled ${byTitle.size} cell value${byTitle.size === 1 ? "" : "s"}.`,
        });
      } else {
        updateTable((t) => ({
          ...t,
          rows: t.rows.map((r) => ({
            ...r,
            cells: { ...r.cells, [colId]: "—" },
          })),
        }));
        toast({
          title: "Column added",
          description: "AI could not fill the values — double-click cells to edit them.",
        });
      }
    } catch {
      updateTable((t) => ({
        ...t,
        rows: t.rows.map((r) => ({
          ...r,
          cells: { ...r.cells, [colId]: "—" },
        })),
      }));
      toast({ title: "Could not reach AI for values", description: "Column kept — edit cells manually." });
    } finally {
      setColumnBusy(false);
    }
  }

  function deleteColumn(colId: string) {
    updateTable((t) => ({
      ...t,
      columns: t.columns.filter((c) => c.id !== colId),
      rows: t.rows.map((r) => {
        const cells = { ...r.cells };
        delete cells[colId];
        return { ...r, cells };
      }),
    }));
  }

  function startRename(colId: string, currentName: string) {
    setRenamingCol(colId);
    setRenameValue(currentName);
  }

  async function commitRename(refill: boolean) {
    if (!compareTable || !renamingCol) return;
    const col = compareTable.columns.find((c) => c.id === renamingCol);
    const newName = renameValue.trim();
    setRenamingCol(null);
    if (!col || !newName || newName === col.name) return;

    updateTable((t) => ({
      ...t,
      columns: t.columns.map((c) => (c.id === col.id ? { ...c, name: newName } : c)),
    }));

    if (!refill) return;

    /* AI refills the renamed column */
    setColumnBusy(true);
    updateTable((t) => ({
      ...t,
      rows: t.rows.map((r) => ({
        ...r,
        cells: { ...r.cells, [col.id]: "…" },
      })),
    }));
    try {
      const data = await apiPost<{
        values?: { title: string; value: string }[];
      }>("/api/compare/column", {
        prompt: compareTable.prompt,
        column: { name: newName, description: col.description },
        existingColumns: compareTable.columns
          .filter((c) => c.id !== col.id)
          .map((c) => c.name),
        rows: compareTable.rows.map((r) => ({
          title: r.paper.title,
          authors: r.paper.authors,
          year: r.paper.year,
          abstract: r.paper.abstract,
        })),
      });
      if (Array.isArray(data.values)) {
        const byTitle = new Map<string, string>();
        for (const v of data.values) if (v.title) byTitle.set(v.title, v.value);
        updateTable((t) => ({
          ...t,
          rows: t.rows.map((r) => ({
            ...r,
            cells: {
              ...r.cells,
              [col.id]: byTitle.get(r.paper.title)?.trim() || "Not reported",
            },
          })),
        }));
        toast({ title: `“${newName}” values refreshed` });
      }
    } catch {
      toast({ title: "AI refill failed", description: "Old values kept.", variant: "destructive" });
      /* restore nothing — values were overwritten with …, so mark — */
      updateTable((t) => ({
        ...t,
        rows: t.rows.map((r) => ({
          ...r,
          cells: { ...r.cells, [col.id]: r.cells[col.id] === "…" ? "—" : r.cells[col.id] },
        })),
      }));
    } finally {
      setColumnBusy(false);
    }
  }

  async function addPaper() {
    if (!compareTable || addingPaper) return;
    setAddingPaper(true);
    try {
      const data = await apiPost<{
        paper?: CompareTableData["rows"][number]["paper"];
        cells?: Record<string, string>;
      }>("/api/compare/paper", {
        prompt: compareTable.prompt,
        columns: compareTable.columns.map((c) => ({
          name: c.name,
          description: c.description,
        })),
        existingTitles: compareTable.rows.map((r) => r.paper.title),
      });
      const p = data.paper;
      if (p && !compareTable.rows.some((r) => r.paper.title === p.title)) {
        const cells: Record<string, string> = {};
        for (const col of compareTable.columns) {
          cells[col.id] = data.cells?.[col.name]?.trim() || "—";
        }
        updateTable((t) => ({
          ...t,
          rows: [...t.rows, { paper: p, cells }],
          workflowSteps: [
            ...t.workflowSteps.slice(0, -1),
            `Synthesized ${t.rows.length + 1} results`,
          ],
        }));
        toast({ title: "Paper added", description: p.title });
      } else {
        toast({
          title: "Could not add another paper",
          description: "AI couldn't find a new relevant paper that isn't already in the table.",
          variant: "destructive",
        });
      }
    } catch {
      toast({ title: "Network error", variant: "destructive" });
    } finally {
      setAddingPaper(false);
    }
  }

  function deleteRow(rowIndex: number) {
    updateTable((t) => ({ ...t, rows: t.rows.filter((_, i) => i !== rowIndex) }));
  }

  function saveCell() {
    if (!compareTable || !editingCell) return;
    const { row, col } = editingCell;
    updateTable((t) => ({
      ...t,
      rows: t.rows.map((r, i) =>
        i === row ? { ...r, cells: { ...r.cells, [col]: cellValue } } : r
      ),
    }));
    setEditingCell(null);
  }

  /* ------------------------------ export/save ----------------------------- */

  function csvEscape(v: string) {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function downloadCSV() {
    if (!compareTable) return;
    const header = [
      "Paper",
      "Authors",
      "Year",
      "Journal",
      "Source",
      ...compareTable.columns.map((c) => c.name),
    ];
    const lines = [header.map(csvEscape).join(",")];
    for (const r of compareTable.rows) {
      lines.push(
        [
          r.paper.title,
          r.paper.authors ?? "",
          String(r.paper.year ?? ""),
          r.paper.journal ?? "",
          r.paper.source ?? "",
          ...compareTable.columns.map((c) => r.cells[c.id] ?? ""),
        ]
          .map(csvEscape)
          .join(",")
      );
    }
    const blob = new Blob(["\uFEFF" + lines.join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${compareTable.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function saveAllPapers() {
    if (!compareTable || compareTable.rows.length === 0 || savingPapers) return;
    setSavingPapers(true);
    let saved = 0;
    for (const [i, row] of compareTable.rows.entries()) {
      try {
        const res = await fetch("/api/project", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: `cmp-${Date.now()}-${i}`,
            title: row.paper.title,
            authors: row.paper.authors ?? "Unknown",
            year: row.paper.year ?? 2022,
            citationCount: row.paper.citationCount ?? 0,
            journal: row.paper.journal ?? "",
            openAccess: false,
            isNew: false,
            abstract: row.paper.abstract,
            source: row.paper.source,
          }),
        });
        const data = await res.json();
        if (data.ok) saved++;
      } catch {
        /* keep going */
      }
    }
    try {
      const refreshed = await fetch("/api/project").then((r) => r.json());
      if (refreshed.project) useEpigenStore.getState().setProject(refreshed.project);
      if (refreshed.savedPapers) useEpigenStore.getState().setSavedPapers(refreshed.savedPapers);
    } catch {
      /* fine */
    }
    toast({
      title: `${saved} paper${saved === 1 ? "" : "s"} saved to project`,
      description: "Available in the Review stage.",
    });
    setSavingPapers(false);
  }

  function openRelated(title: string, abstract?: string) {
    setRelatedSeed({ title, abstract });
    setView("related-papers");
  }

  /* -------------------------------- render -------------------------------- */

  const table = compareTable;

  return (
    <div className="flex-1 overflow-y-auto epi-scroll">
      <div
        className={`${sidebarMode === "rail" ? "max-w-[1800px]" : "max-w-6xl"} mx-auto p-4 sm:p-7 transition-all`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h1 className="font-serif-epi text-3xl font-semibold text-gray-800">
              Compare Papers
            </h1>
            <p className="text-sm text-gray-500 mt-1 leading-relaxed max-w-2xl">
              Describe what you want to compare — AI designs the columns (sample
              sizes, outcomes, doses, methods…) and fills the table from real
              papers. Edit, add or remove any column whenever you want.
            </p>
          </div>
          <span className="hidden sm:flex items-center gap-1.5 bg-blue-50 text-blue-700 text-xs font-semibold px-3 py-1.5 rounded-full whitespace-nowrap">
            <Sparkles className="w-3.5 h-3.5" /> Artifacts
          </span>
        </div>

        {/* Prompt bar */}
        <div
          className="bg-white border border-gray-200 rounded-xl shadow-sm p-3 mb-5 flex flex-col sm:flex-row gap-2.5"
          data-tour="compare-prompt"
        >
          <div className="flex-1 flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 focus-within:border-blue-300 transition-colors">
            <Columns3 className="w-4 h-4 text-gray-400 shrink-0" />
            <input
              value={comparePrompt}
              onChange={(e) => setComparePrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  autoRan.current = true;
                  void generateTable();
                }
              }}
              placeholder="e.g. Compare SGLT2 inhibitor outcomes in heart failure trials"
              className="flex-1 bg-transparent outline-none text-sm text-gray-800 min-w-0"
              aria-label="Comparison prompt"
            />
          </div>
          <button
            onClick={() => {
              autoRan.current = true;
              void generateTable();
            }}
            disabled={compareLoading}
            className="bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold px-5 py-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {compareLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            Generate Table
          </button>
        </div>

        {/* Example chips (only before first table) */}
        {!table && !compareLoading && (
          <div className="flex flex-wrap gap-2 mb-6">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                onClick={() => {
                  autoRan.current = true;
                  void generateTable(ex);
                }}
                className="text-xs bg-white border border-gray-200 hover:border-blue-300 hover:text-[#2563EB] text-gray-600 rounded-full px-3 py-1.5 transition-colors"
              >
                {ex}
              </button>
            ))}
          </div>
        )}

        {/* Loading: Elicit-style workflow */}
        {compareLoading && (
          <div className="epi-fade-up bg-white border border-gray-200 rounded-xl shadow-sm p-6 sm:p-8 mb-6">
            <div className="flex items-center gap-2 mb-5">
              <Loader2 className="w-4 h-4 text-[#2563EB] animate-spin" />
              <span className="text-sm font-semibold text-gray-700">
                Building your comparison table…
              </span>
            </div>
            <ol className="space-y-3 max-w-lg">
              {LOADING_STEPS.map((step, i) => {
                const done = i < loadStep;
                const active = i === loadStep;
                return (
                  <li key={step} className="flex items-center gap-2.5">
                    {done ? (
                      <Check className="w-4 h-4 text-green-500 shrink-0" />
                    ) : active ? (
                      <Loader2 className="w-4 h-4 text-[#2563EB] animate-spin shrink-0" />
                    ) : (
                      <span className="w-4 h-4 rounded-full border-2 border-gray-200 shrink-0" />
                    )}
                    <span
                      className={cn(
                        "text-sm",
                        done
                          ? "text-gray-500 line-through decoration-gray-300"
                          : active
                            ? "text-gray-800 font-medium"
                            : "text-gray-300"
                      )}
                    >
                      {step}
                    </span>
                  </li>
                );
              })}
            </ol>
            <div className="mt-6 w-full max-w-xl space-y-2.5">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="animate-pulse flex gap-3">
                  <div className="h-4 bg-gray-100 rounded w-1/4" />
                  <div className="h-4 bg-gray-100 rounded flex-1" />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Error */}
        {compareError && !compareLoading && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 mb-6">
            {compareError} — try again or rephrase your prompt.
          </div>
        )}

        {/* Result */}
        {table && !compareLoading && (
          <div className="epi-fade-up space-y-4">
            {/* Title + meta */}
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-serif-epi text-2xl font-semibold text-gray-800">
                {table.title}
              </h2>
              <span className="bg-blue-50 text-blue-700 text-[10px] font-bold px-2.5 py-1 rounded uppercase tracking-wide">
                {table.sourcesScreened} sources screened
              </span>
              <span className="bg-gray-100 text-gray-600 text-[10px] font-bold px-2.5 py-1 rounded uppercase tracking-wide">
                {table.rows.length} papers
              </span>
              {table.provider && (
                <span className="bg-violet-50 text-violet-600 text-[10px] font-bold px-2.5 py-1 rounded uppercase tracking-wide">
                  via {table.provider === "groq" ? "Groq" : "GLM"}
                </span>
              )}
            </div>

            {/* workflow steps done */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              {table.workflowSteps.map((s) => (
                <span
                  key={s}
                  className="flex items-center gap-1.5 text-xs text-gray-500"
                >
                  <Check className="w-3.5 h-3.5 text-green-500 shrink-0" />
                  {s}
                </span>
              ))}
            </div>

            {/* AI synthesis summary */}
            {table.summary && (
              <div className="bg-gradient-to-r from-blue-50 to-violet-50 border border-blue-100 rounded-xl p-4 sm:p-5">
                <button
                  onClick={() => setSummaryOpen((o) => !o)}
                  className="flex items-center gap-2 w-full text-left"
                >
                  <Sparkles className="w-4 h-4 text-[#2563EB] shrink-0" />
                  <span className="text-sm font-bold text-gray-800">AI Synthesis</span>
                  <ChevronRight
                    className={cn(
                      "w-4 h-4 text-gray-400 ml-auto transition-transform",
                      summaryOpen && "rotate-90"
                    )}
                  />
                </button>
                {summaryOpen && (
                  <div className="mt-3">
                    <p className="text-sm text-gray-700 leading-relaxed">
                      {table.summary}
                    </p>
                    {table.citations.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-3">
                        {table.citations.map((c) => (
                          <span
                            key={c}
                            className="text-[11px] font-medium text-gray-600 bg-white border border-gray-200 rounded-full px-2.5 py-1"
                          >
                            {c}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* toolbar */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setAddColumnOpen((o) => !o)}
                disabled={columnBusy}
                className="bg-white border border-gray-200 hover:border-blue-300 hover:text-[#2563EB] text-gray-700 text-xs font-semibold px-3.5 py-2 rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-60"
              >
                <Plus className="w-3.5 h-3.5" /> Add column
              </button>
              <button
                onClick={downloadCSV}
                className="bg-white border border-gray-200 hover:border-blue-300 hover:text-[#2563EB] text-gray-700 text-xs font-semibold px-3.5 py-2 rounded-lg flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" /> Download CSV
              </button>
              <button
                onClick={saveAllPapers}
                disabled={savingPapers}
                className="bg-white border border-gray-200 hover:border-green-300 hover:text-green-600 text-gray-700 text-xs font-semibold px-3.5 py-2 rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-60"
              >
                {savingPapers ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <BookmarkPlus className="w-3.5 h-3.5" />
                )}
                Save all papers
              </button>
              {columnBusy && (
                <span className="text-xs text-gray-400 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> AI is filling values…
                </span>
              )}
            </div>

            {/* add column form */}
            {addColumnOpen && (
              <div className="bg-white border border-blue-200 rounded-xl p-4 shadow-sm epi-fade-up">
                <div className="text-sm font-semibold text-gray-800 mb-1">
                  Add a new column
                </div>
                <p className="text-xs text-gray-500 mb-3">
                  Name what you want to extract — e.g. “Number of samples”, “Effect
                  on mortality”, “Dose”, “Study design”. AI fills it for every paper.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    autoFocus
                    value={newColName}
                    onChange={(e) => setNewColName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void submitNewColumn();
                      if (e.key === "Escape") setAddColumnOpen(false);
                    }}
                    placeholder="Column name (e.g. Number of samples)"
                    className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-400"
                    aria-label="New column name"
                  />
                  <input
                    value={newColDesc}
                    onChange={(e) => setNewColDesc(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void submitNewColumn();
                    }}
                    placeholder="Optional description for AI"
                    className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-400"
                    aria-label="Column description"
                  />
                  <button
                    onClick={() => void submitNewColumn()}
                    disabled={columnBusy}
                    className="bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold px-4 py-2 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    {columnBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Wand2 className="w-4 h-4" />
                    )}
                    Add + AI fill
                  </button>
                  <button
                    onClick={() => setAddColumnOpen(false)}
                    className="text-gray-400 hover:text-gray-600 p-2"
                    aria-label="Cancel"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* The table */}
            <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
              <div className="overflow-x-auto epi-scroll">
                <table className="w-full min-w-[880px] text-sm border-collapse">
                  <thead>
                    <tr className="bg-gray-50/90 border-b-2 border-gray-200">
                      <th className="sticky left-0 z-20 bg-gray-50 text-left font-bold text-gray-500 text-[11px] uppercase tracking-wide px-4 py-3 border-r border-gray-200 min-w-[240px]">
                        Paper
                      </th>
                      {table.columns.map((col) => (
                        <th
                          key={col.id}
                          className="text-left px-3 py-2.5 border-r border-gray-100 min-w-[150px] align-top"
                        >
                          {renamingCol === col.id ? (
                            <div className="flex items-center gap-1">
                              <input
                                autoFocus
                                value={renameValue}
                                onChange={(e) => setRenameValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") void commitRename(false);
                                  if (e.key === "Escape") setRenamingCol(null);
                                }}
                                className="w-full min-w-[80px] border border-blue-300 rounded px-1.5 py-1 text-xs font-semibold focus:outline-none focus:border-blue-500"
                                aria-label="Rename column"
                              />
                              <button
                                onClick={() => void commitRename(false)}
                                title="Save name"
                                className="text-gray-400 hover:text-green-600 p-0.5"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => void commitRename(true)}
                                title="Save + refill values with AI"
                                className="text-gray-400 hover:text-[#2563EB] p-0.5"
                              >
                                <Wand2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => setRenamingCol(null)}
                                title="Cancel"
                                className="text-gray-400 hover:text-gray-600 p-0.5"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="group flex items-center gap-1">
                              <span
                                className="font-bold text-gray-600 text-[11px] uppercase tracking-wide leading-snug"
                                title={col.description ?? col.name}
                              >
                                {col.name}
                              </span>
                              <button
                                onClick={() => startRename(col.id, col.name)}
                                className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-[#2563EB] transition-opacity p-0.5"
                                title="Rename column"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                onClick={() => deleteColumn(col.id)}
                                className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-red-500 transition-opacity p-0.5"
                                title="Delete column"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                          {col.description && (
                            <p className="text-[10px] font-normal text-gray-400 mt-0.5 normal-case tracking-normal line-clamp-2">
                              {col.description}
                            </p>
                          )}
                        </th>
                      ))}
                      <th className="px-3 py-2.5 min-w-[120px] align-top">
                        <button
                          onClick={() => setAddColumnOpen(true)}
                          className="text-[11px] font-bold text-gray-400 hover:text-[#2563EB] uppercase tracking-wide flex items-center gap-1 transition-colors"
                          title="Add a column"
                        >
                          <Plus className="w-3.5 h-3.5" /> Column
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row, ri) => (
                      <tr
                        key={row.paper.title + ri}
                        className="border-b border-gray-100 hover:bg-blue-50/30 transition-colors group"
                      >
                        {/* paper cell */}
                        <td className="sticky left-0 z-10 bg-white group-hover:bg-[#F0F6FF] transition-colors px-4 py-3 border-r border-gray-200 align-top">
                          <button
                            onClick={() => openRelated(row.paper.title, row.paper.abstract)}
                            className="text-left text-[13px] font-semibold text-gray-800 hover:text-[#2563EB] leading-snug transition-colors"
                            title="Find related papers"
                          >
                            {row.paper.title}
                          </button>
                          <p className="text-[11px] text-gray-500 mt-1">
                            {row.paper.authors} · {row.paper.year}
                            {row.paper.journal ? ` · ${row.paper.journal}` : ""}
                          </p>
                          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                            <SourceBadge source={row.paper.source} size="xs" />
                            <span className="text-[10px] text-gray-400">
                              {row.paper.citationCount} citations
                            </span>
                            <button
                              onClick={() => deleteRow(ri)}
                              className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-red-500 transition-opacity"
                              title="Remove row"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>

                        {/* data cells */}
                        {table.columns.map((col) => {
                          const isEditing =
                            editingCell?.row === ri && editingCell?.col === col.id;
                          const value = row.cells[col.id]?.trim() || "—";
                          return (
                            <td
                              key={col.id}
                              className="px-3 py-3 border-r border-gray-100 align-top text-[13px] text-gray-700"
                              onDoubleClick={() => {
                                setEditingCell({ row: ri, col: col.id });
                                setCellValue(value === "—" ? "" : value);
                              }}
                              title="Double-click to edit"
                            >
                              {isEditing ? (
                                <input
                                  autoFocus
                                  value={cellValue}
                                  onChange={(e) => setCellValue(e.target.value)}
                                  onBlur={saveCell}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") saveCell();
                                    if (e.key === "Escape") setEditingCell(null);
                                  }}
                                  className="w-full border border-blue-300 rounded px-1.5 py-1 text-[13px] focus:outline-none focus:border-blue-500"
                                />
                              ) : value === "…" ? (
                                <span className="inline-block h-3.5 bg-gray-100 rounded animate-pulse w-16" />
                              ) : (
                                <span className="leading-snug">{value}</span>
                              )}
                            </td>
                          );
                        })}

                        {/* empty cell under +Column header */}
                        <td className="px-3 py-3" />
                      </tr>
                    ))}

                    {/* add paper row */}
                    <tr>
                      <td
                        colSpan={table.columns.length + 2}
                        className="px-4 py-3 border-t border-gray-100"
                      >
                        <button
                          onClick={() => void addPaper()}
                          disabled={addingPaper}
                          className="text-xs font-semibold text-gray-400 hover:text-[#2563EB] flex items-center gap-1.5 transition-colors disabled:opacity-60"
                        >
                          {addingPaper ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Plus className="w-3.5 h-3.5" />
                          )}
                          {addingPaper ? "Finding another paper…" : "Add paper"}
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* footer hint */}
            <p className="text-xs text-gray-400 leading-relaxed">
              Double-click any cell to edit it · rename a column and choose{" "}
              <Wand2 className="w-3 h-3 inline text-gray-400" /> to refill values with AI ·
              click a paper title to find related papers · tables flow into Review when
              you save papers.
            </p>
          </div>
        )}

        {/* Empty state */}
        {!table && !compareLoading && !compareError && (
          <div className="bg-white border border-dashed border-gray-300 rounded-xl py-14 text-center px-6">
            <Columns3 className="w-10 h-10 text-gray-300 mb-3 mx-auto" />
            <p className="text-base font-medium text-gray-600">
              No comparison table yet
            </p>
            <p className="text-sm text-gray-400 mt-1 max-w-md mx-auto">
              Type what you want to compare above — e.g. “Compare vaccination
              strategies with number of samples used for analysis” — and AI will
              design the columns and fill the table from PubMed, GEO and other
              sources.
            </p>
            <div className="flex flex-wrap justify-center gap-2 mt-5">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  onClick={() => {
                    autoRan.current = true;
                    void generateTable(ex);
                  }}
                  className="text-xs bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-full px-3.5 py-2 transition-colors font-medium"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
