"use client";

import { useState, useEffect } from "react";
import {
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FolderOpen,
  KeyRound,
  Loader2,
  LogOut,
  Menu,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import {
  getLastAIInfo,
  invalidateCredentials,
  validateKeyInBrowser,
} from "@/lib/client-ai";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import type { ViewKind } from "@/lib/types";

export default function TopBar() {
  const goToSearch = useEpigenStore((s) => s.goToSearch);
  const setView = useEpigenStore((s) => s.setView);
  const view = useEpigenStore((s) => s.view);
  const toggleSidebarMode = useEpigenStore((s) => s.toggleSidebarMode);
  const user = useEpigenStore((s) => s.user);
  const models = useEpigenStore((s) => s.models);
  const ownKeys = useEpigenStore((s) => s.ownKeys);
  const refreshAuth = useEpigenStore((s) => s.refreshAuth);
  const setUser = useEpigenStore((s) => s.setUser);
  const setOwnKeys = useEpigenStore((s) => s.setOwnKeys);
  const [globalQuery, setGlobalQuery] = useState("");

  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [keyDialogOpen, setKeyDialogOpen] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newKeyLabel, setNewKeyLabel] = useState("");
  const [addingKey, setAddingKey] = useState(false);
  const [lastUsed, setLastUsed] = useState<{ provider: "groq" | "glm"; model: string } | null>(null);

  /* projects (workspace dropdown) */
  const projects = useEpigenStore((s) => s.projects);
  const activeProjectId = useEpigenStore((s) => s.activeProjectId);
  const loadProjects = useEpigenStore((s) => s.loadProjects);
  const createProject = useEpigenStore((s) => s.createProject);
  const switchProject = useEpigenStore((s) => s.switchProject);
  const deleteProject = useEpigenStore((s) => s.deleteProject);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [creatingProject, setCreatingProject] = useState(false);
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);

  useEffect(() => {
    if (user) loadProjects();
  }, [user?.id, loadProjects, user]);

  /* sidebar "Manage Projects" → open the dropdown */
  useEffect(() => {
    function onOpen() {
      setProjectMenuOpen(true);
      setModelMenuOpen(false);
      setUserMenuOpen(false);
    }
    window.addEventListener("epigen46:open-project-menu", onOpen);
    return () => window.removeEventListener("epigen46:open-project-menu", onOpen);
  }, []);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0];

  /* back/forward history (Req 6) */
  const navHistory = useEpigenStore((s) => s.navHistory);
  const navIndex = useEpigenStore((s) => s.navIndex);
  const goBack = useEpigenStore((s) => s.goBack);
  const goForward = useEpigenStore((s) => s.goForward);
  const canBack = navIndex > 0;
  const canForward = navIndex >= 0 && navIndex < navHistory.length - 1;

  /* keyboard: Alt+← / Alt+→ — instant single-click return between tabs */
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!e.altKey) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        useEpigenStore.getState().goBack();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        useEpigenStore.getState().goForward();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function handleCreateProject() {
    const name = newProjectName.trim();
    if (!name || creatingProject) return;
    setCreatingProject(true);
    try {
      const ok = await createProject(name);
      if (ok) {
        toast.success(`Project “${name}” created — you're now working in it`);
        setNewProjectName("");
        setProjectMenuOpen(false);
      } else {
        toast.error("Could not create the project");
      }
    } finally {
      setCreatingProject(false);
    }
  }

  async function handleDeleteProject(id: string, name: string) {
    if (deletingProjectId) return;
    if (!confirm(`Delete project “${name}”? Its papers, notes, documents and pipelines go with it.`))
      return;
    setDeletingProjectId(id);
    try {
      const ok = await deleteProject(id);
      if (ok) {
        toast.success("Project deleted — switched to your other project");
        setProjectMenuOpen(false);
      } else {
        toast.error("Couldn't delete — you need at least one project");
      }
    } finally {
      setDeletingProjectId(null);
    }
  }

  const preferred = user?.preferredModel ?? null;
  const preferredModel = models.find((m) => m.modelId === preferred);
  const initials = (user?.username ?? "u").slice(0, 2).toUpperCase();

  async function pickModel(modelId: string | null) {
    if (!user) return;
    setModelMenuOpen(false);
    if ((user.preferredModel ?? null) === modelId) return;
    try {
      const res = await fetch("/api/user/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferredModel: modelId }),
      });
      if (!res.ok) throw new Error();
      setUser({ ...user, preferredModel: modelId });
      toast.success(
        modelId
          ? `Model set to ${models.find((m) => m.modelId === modelId)?.name ?? modelId}`
          : "Model set to Auto — switches automatically on rate limits"
      );
    } catch {
      toast.error("Couldn't save model preference");
    }
  }

  async function addKey() {
    if (!newKey.trim() || addingKey) return;
    setAddingKey(true);
    try {
      /* the server IP is blocked by Groq's CDN — verify from the browser */
      const check = await validateKeyInBrowser(newKey.trim());
      const res = await fetch("/api/user/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: newKey.trim(),
          label: newKeyLabel.trim(),
          clientValidation: {
            outcome: check.outcome,
            modelCount: "modelCount" in check ? check.modelCount : undefined,
            reason: "reason" in check ? check.reason : undefined,
          },
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        validation?: { valid: boolean; reason?: string; modelCount?: number };
      };
      if (!res.ok) {
        toast.error(data.error ?? "Failed to add key");
        setAddingKey(false);
        return;
      }
      if (data.validation?.valid) {
        toast.success(
          check.outcome === "valid"
            ? `Groq key added & verified (${data.validation.modelCount} models available)`
            : "Groq key added — it will be verified on first use"
        );
      } else {
        toast.warning(
          `Key added but not verified (${data.validation?.reason ?? "rejected"}) — it stays inactive until valid`
        );
      }
      setNewKey("");
      setNewKeyLabel("");
      setKeyDialogOpen(false);
      invalidateCredentials();
      await refreshAuth();
    } catch {
      toast.error("Network error adding key");
    } finally {
      setAddingKey(false);
    }
  }

  async function removeOwnKey(id: string) {
    try {
      const res = await fetch(`/api/user/keys?id=${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setOwnKeys(ownKeys.filter((k) => k.id !== id));
      invalidateCredentials();
      toast.success("Key removed");
    } catch {
      toast.error("Couldn't remove key");
    }
  }

  async function signOut() {
    setUserMenuOpen(false);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    await refreshAuth();
  }

  return (
    <div className="shrink-0 z-30">
      {/* Main toolbar */}
      <div className="bg-white border-b border-gray-200 h-14 flex items-center gap-2 sm:gap-3 px-3 sm:px-4">
        {/* Logo + workspace */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            onClick={toggleSidebarMode}
            aria-label="Toggle sidebar"
            title="Show / hide the left panel"
            className="text-[#2563EB] hover:bg-blue-50 p-1.5 rounded-md transition-colors"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div
            onClick={() => setView("landing")}
            className="flex items-center gap-2 cursor-pointer shrink-0"
            title="Back to home"
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === "Enter" && setView("landing")}
          >
            <img src="/epigen46-logo.png" alt="epigen46" className="h-8 w-auto" />
            <span className="font-bold text-sm tracking-tight whitespace-nowrap hidden sm:inline text-[#F59E0B]">
              v2
            </span>
          </div>

          {/* Back / forward (Req 6) — tiny chevrons, one click returns to the previous tab */}
          <div
            className="flex items-center bg-gray-100 hover:bg-gray-200/70 rounded-lg p-0.5 gap-0.5 transition-colors"
            data-tour="backforward"
            role="group"
            aria-label="Back and forward"
          >
            <button
              onClick={goBack}
              disabled={!canBack}
              aria-label="Back to previous tab"
              title="Back (Alt+←)"
              className={cn(
                "p-1.5 rounded-md transition-colors",
                canBack
                  ? "text-gray-700 hover:bg-white hover:shadow-sm"
                  : "text-gray-300 cursor-default"
              )}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={goForward}
              disabled={!canForward}
              aria-label="Forward to next tab"
              title="Forward (Alt+→)"
              className={cn(
                "p-1.5 rounded-md transition-colors",
                canForward
                  ? "text-gray-700 hover:bg-white hover:shadow-sm"
                  : "text-gray-300 cursor-default"
              )}
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Workspace = project switcher (Req 4) — hidden for guests */}
          {user ? (
          <div className="relative hidden md:block" data-tour="projects-chip">
            <button
              onClick={() => {
                setProjectMenuOpen((o) => !o);
                setModelMenuOpen(false);
                setUserMenuOpen(false);
              }}
              className="flex items-center gap-2 bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded-lg px-2 py-1.5 max-w-[210px] transition-colors"
              title="Switch, create or delete projects"
            >
              <div className="w-6 h-6 bg-white rounded flex items-center justify-center text-[10px] font-bold text-orange-700 border border-orange-300 shrink-0">
                {initials}
              </div>
              <div className="leading-tight overflow-hidden text-left">
                <div className="text-[9px] text-gray-500 uppercase">Project</div>
                <div className="text-xs font-semibold text-gray-800 truncate">
                  {activeProject?.name ?? "—"}
                </div>
              </div>
              <ChevronDown className="w-3 h-3 text-gray-400 shrink-0" />
            </button>

            {projectMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setProjectMenuOpen(false)}
                />
                <div className="absolute left-0 mt-2 w-80 bg-white border border-gray-200 rounded-xl shadow-xl z-50 overflow-hidden">
                  <div className="px-3 py-2.5 border-b border-gray-100">
                    <div className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                      <FolderOpen className="w-3.5 h-3.5 text-[#F59E0B]" /> My projects
                    </div>
                    <p className="text-[10px] text-gray-400 mt-0.5">
                      Papers, notes, documents & pipelines are per-project
                    </p>
                  </div>
                  <div className="max-h-60 overflow-y-auto py-1">
                    {projects.map((p) => (
                      <div
                        key={p.id}
                        className={cn(
                          "group flex items-center gap-2 px-3 py-2 hover:bg-gray-50 transition-colors",
                          p.id === activeProjectId && "bg-orange-50/70"
                        )}
                      >
                        <button
                          onClick={() => {
                            setProjectMenuOpen(false);
                            if (p.id !== activeProjectId) {
                              switchProject(p.id);
                              toast.success(`Switched to “${p.name}”`);
                            }
                          }}
                          className="flex-1 min-w-0 text-left"
                        >
                          <div className="text-[13px] font-semibold text-gray-800 truncate">
                            {p.name}
                            {p.id === activeProjectId && (
                              <span className="ml-1.5 text-[9px] font-bold text-orange-600 uppercase">
                                active
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-gray-400">
                            {p.paperCount} papers · {p.noteCount} notes
                          </div>
                        </button>
                        <button
                          onClick={() => handleDeleteProject(p.id, p.name)}
                          disabled={deletingProjectId === p.id}
                          title="Delete project"
                          aria-label={`Delete project ${p.name}`}
                          className="p-1.5 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-md opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          {deletingProjectId === p.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="border-t border-gray-100 p-3">
                    <div className="flex gap-1.5">
                      <input
                        value={newProjectName}
                        onChange={(e) => setNewProjectName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleCreateProject();
                        }}
                        placeholder="New project name…"
                        className="flex-1 border border-gray-200 rounded-lg px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-orange-400"
                      />
                      <button
                        onClick={handleCreateProject}
                        disabled={!newProjectName.trim() || creatingProject}
                        className="bg-[#F59E0B] hover:bg-[#D97706] disabled:opacity-50 text-white text-[12px] font-bold px-3 rounded-lg flex items-center gap-1 transition-colors"
                      >
                        {creatingProject ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        Create
                      </button>
                    </div>
                    <p className="text-[10px] text-gray-400 mt-2 leading-snug">
                      Creating switches you into the new project instantly.
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>
          ) : (
            /* guests see a premium sign-in chip instead of the project switcher */
            <button
              onClick={() =>
                useEpigenStore.getState().openLoginGate(
                  "Sign in to keep your projects in sync across devices.",
                  () => useEpigenStore.getState().setView("topic-map"),
                  true
                )
              }
              className="hidden md:flex items-center gap-1.5 bg-gradient-to-r from-teal-400 to-blue-500 hover:from-teal-300 hover:to-blue-400 text-white text-xs font-bold px-3.5 py-1.5 rounded-lg transition-colors shadow-md shadow-teal-600/20"
            >
              <KeyRound className="w-3.5 h-3.5" /> Sign in
            </button>
          )}
        </div>

        {/* Global search */}
        <div className="flex-1 max-w-2xl mx-auto">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && globalQuery.trim()) {
                  goToSearch(globalQuery.trim());
                }
              }}
              placeholder="Type to search across all your research..."
              className="w-full bg-gray-50 border border-gray-200 rounded-full py-2 pl-10 pr-4 text-sm focus:outline-none focus:border-blue-400 focus:bg-white transition-all"
            />
          </div>
        </div>

        {/* Right actions */}
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          {/* Model selector */}
          <div className="relative">
            <button
              onClick={() => {
                setModelMenuOpen((o) => !o);
                setUserMenuOpen(false);
                setLastUsed(getLastAIInfo());
              }}
              className="flex items-center gap-1.5 border border-gray-200 hover:border-blue-300 hover:bg-blue-50/60 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-gray-700 transition-colors"
              title="Choose which AI model answers your requests"
            >
              <Cpu className="w-3.5 h-3.5 text-[#2563EB]" />
              <span className="hidden sm:inline max-w-[150px] truncate">
                {preferredModel ? preferredModel.name : "Auto (Groq first)"}
              </span>
              <ChevronDown className="w-3 h-3 text-gray-400" />
            </button>

            {modelMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setModelMenuOpen(false)}
                />
                <div className="absolute right-0 mt-2 w-80 bg-white border border-gray-200 rounded-xl shadow-xl z-50 overflow-hidden">
                  <div className="px-3 py-2.5 border-b border-gray-100">
                    <div className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 text-[#2563EB]" /> AI model
                    </div>
                    <p className="text-[10px] text-gray-400 mt-0.5">
                      Groq first — auto-switches on rate limits, GLM as fallback
                    </p>
                    {lastUsed && (
                      <p className="text-[10px] mt-1 flex items-center gap-1.5">
                        <span
                          className={cn(
                            "w-1.5 h-1.5 rounded-full",
                            lastUsed.provider === "groq" ? "bg-orange-500" : "bg-blue-500"
                          )}
                        />
                        <span className="text-gray-500">Last used:</span>
                        <span className="font-semibold text-gray-700">
                          {lastUsed.provider === "groq" ? "GROQ" : "GLM"} · {lastUsed.model}
                        </span>
                      </p>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto epi-scroll py-1">
                    <button
                      onClick={() => pickModel(null)}
                      className={cn(
                        "w-full flex items-center gap-2.5 px-3 py-2 text-left text-[13px] hover:bg-gray-50 transition-colors",
                        !preferred && "text-[#2563EB] font-semibold bg-blue-50/50"
                      )}
                    >
                      <Zap className="w-3.5 h-3.5 shrink-0" />
                      <span className="flex-1">
                        Auto (Groq first)
                        <span className="block text-[10px] text-gray-400 font-normal">
                          Your Groq models — switches on limit, then GLM
                        </span>
                      </span>
                    </button>
                    {models.map((m) => (
                      <button
                        key={m.id}
                        onClick={() => pickModel(m.modelId)}
                        className={cn(
                          "w-full flex items-center gap-2.5 px-3 py-2 text-left text-[13px] hover:bg-gray-50 transition-colors",
                          preferred === m.modelId && "text-[#2563EB] font-semibold bg-blue-50/50"
                        )}
                      >
                        {m.provider === "glm" ? (
                          <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#F59E0B]" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 shrink-0 text-gray-400" />
                        )}
                        <span className="flex-1 truncate">
                          {m.name}
                          <span className="block text-[10px] text-gray-400 font-normal truncate">
                            {m.provider === "glm" ? "built-in · server-side" : m.modelId}
                          </span>
                        </span>
                      </button>
                    ))}
                    {models.length === 0 && (
                      <p className="px-3 py-3 text-xs text-gray-400">
                        No models enabled — ask your admin.
                      </p>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Admin shortcut */}
          {user?.isAdmin && (
            <button
              onClick={() => setView("admin")}
              title="Admin — models, keys & usage"
              className={cn(
                "p-2 rounded-md transition-colors",
                view === "admin"
                  ? "bg-[#2563EB] text-white"
                  : "text-gray-500 hover:bg-blue-50 hover:text-[#2563EB]"
              )}
            >
              <ShieldCheck className="w-4.5 h-4.5" />
            </button>
          )}

          <div className="hidden lg:block text-gray-400 relative">
            <Bell className="w-5 h-5 hover:text-gray-700 cursor-pointer" />
            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-red-500 rounded-full" />
          </div>

          {/* Avatar + user menu */}
          <div className="relative">
            <button
              onClick={() => {
                setUserMenuOpen((o) => !o);
                setModelMenuOpen(false);
              }}
              className="flex items-center gap-1.5 group"
              aria-label="Account menu"
            >
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-orange-300 to-orange-500 flex items-center justify-center text-white text-xs font-bold group-hover:ring-2 group-hover:ring-orange-200 transition-all">
                {initials}
              </div>
              <ChevronDown className="w-3 h-3 text-gray-400 hidden sm:block" />
            </button>

            {userMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setUserMenuOpen(false)}
                />
                <div className="absolute right-0 mt-2 w-72 bg-white border border-gray-200 rounded-xl shadow-xl z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-orange-300 to-orange-500 flex items-center justify-center text-white text-sm font-bold">
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-gray-800 truncate">
                        {user?.username}
                      </div>
                      <div className="text-[11px] text-gray-400 flex items-center gap-1">
                        {user?.isAdmin ? (
                          <>
                            <ShieldCheck className="w-3 h-3 text-[#2563EB]" /> Administrator
                          </>
                        ) : (
                          "Member"
                        )}
                      </div>
                    </div>
                  </div>

                  {/* my groq keys */}
                  <div className="px-3 py-2.5 border-b border-gray-100">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wide flex items-center gap-1.5">
                        <KeyRound className="w-3 h-3" /> My Groq keys
                      </span>
                      <button
                        onClick={() => {
                          setUserMenuOpen(false);
                          setKeyDialogOpen(true);
                        }}
                        className="flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:bg-blue-50 px-1.5 py-0.5 rounded"
                      >
                        <Plus className="w-3 h-3" /> Add
                      </button>
                    </div>
                    {ownKeys.length === 0 ? (
                      <p className="text-[11px] text-gray-400 leading-snug px-0.5">
                        No personal keys. Add a free Groq key to raise rate limits.
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {ownKeys.map((k) => (
                          <div
                            key={k.id}
                            className="flex items-center gap-2 bg-gray-50 border border-gray-100 rounded-md px-2 py-1.5"
                          >
                            <span
                              className={cn(
                                "w-1.5 h-1.5 rounded-full shrink-0",
                                k.isActive ? "bg-green-500" : "bg-gray-300"
                              )}
                              title={k.isActive ? "Active" : "Inactive"}
                            />
                            <span className="text-[11px] text-gray-700 font-mono truncate flex-1">
                              {k.masked}
                            </span>
                            <button
                              onClick={() => removeOwnKey(k.id)}
                              className="text-[10px] text-gray-400 hover:text-red-500 font-semibold"
                            >
                              remove
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {user?.isAdmin && (
                    <button
                      onClick={() => {
                        setUserMenuOpen(false);
                        setView("admin");
                      }}
                      className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors text-left"
                    >
                      <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
                      Admin panel
                    </button>
                  )}
                  <button
                    onClick={signOut}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 transition-colors text-left border-t border-gray-100"
                  >
                    <LogOut className="w-4 h-4" /> Sign out
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Add Groq key dialog */}
      {keyDialogOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4"
          onClick={() => !addingKey && setKeyDialogOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Add Groq key"
          >
            <div className="flex items-center gap-2.5 mb-1">
              <div className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center">
                <KeyRound className="w-4.5 h-4.5 text-[#2563EB]" />
              </div>
              <h2 className="text-lg font-bold text-gray-900">Add your Groq key</h2>
            </div>
            <p className="text-xs text-gray-500 leading-relaxed mb-4">
              Free keys come from{" "}
              <span className="font-semibold text-gray-700">console.groq.com</span> → API
              Keys. Your key is verified immediately, added to the request pool, and visible
              to the admin. More keys = higher rate limits for everyone.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                  API key
                </label>
                <input
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  placeholder="gsk_..."
                  className="w-full border border-gray-200 rounded-lg px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                  Label <span className="text-gray-400 font-normal">(optional)</span>
                </label>
                <input
                  value={newKeyLabel}
                  onChange={(e) => setNewKeyLabel(e.target.value)}
                  placeholder="e.g. my free tier key"
                  className="w-full border border-gray-200 rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button
                onClick={() => setKeyDialogOpen(false)}
                disabled={addingKey}
                className="px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={addKey}
                disabled={!newKey.trim().startsWith("gsk_") || addingKey}
                className="px-4 py-2 bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors flex items-center gap-2"
              >
                {addingKey ? "Verifying…" : "Add & verify key"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
