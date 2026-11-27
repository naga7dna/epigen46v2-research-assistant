"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Cpu,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Zap,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { invalidateCredentials, validateKeyInBrowser } from "@/lib/client-ai";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

/* --------------------------------- types ---------------------------------- */

type AdminUserRow = {
  id: string;
  username: string;
  isAdmin: boolean;
  preferredModel: string | null;
  createdAt: string;
  lastActiveAt: string;
  activityCount: number;
  keyCount: number;
  tokensIn: number;
  tokensOut: number;
};

type AdminActivityRow = {
  id: string;
  username: string;
  action: string;
  detail: string | null;
  provider: string | null;
  model: string | null;
  autoSwitched: boolean;
  tokensIn: number;
  tokensOut: number;
  createdAt: string;
};

type AdminKeyRow = {
  id: string;
  provider: string;
  label: string | null;
  masked: string;
  fingerprint: string;
  isActive: boolean;
  createdAt: string;
  owner: string;
};

type AdminModelRow = {
  id: string;
  modelId: string;
  name: string;
  provider: string;
  enabled: boolean;
  sortOrder: number;
};

/* ------------------------------- helpers ---------------------------------- */

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

const ACTION_LABELS: Record<string, string> = {
  login: "Signed in",
  logout: "Signed out",
  signup: "Signed up",
  "search-papers": "Search Papers",
  "compare-papers": "Compare Papers",
  "compare-column": "Compare Column",
  "compare-paper": "Compare Add Paper",
  "related-papers": "Related Papers",
  brainstorm: "Brainstorm",
  mindmap: "Topic Map",
  analysis: "Topic Analysis",
  trends: "Research Trends",
  outline: "Outline / Write",
};

/* ------------------------------ main view --------------------------------- */

export default function AdminView() {
  const user = useEpigenStore((s) => s.user);
  const [tab, setTab] = useState("users");

  /* overview data */
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [recent, setRecent] = useState<AdminActivityRow[]>([]);
  const [summary, setSummary] = useState<{
    totalUsers: number;
    totalActivities: number | string;
    totalTokensIn: number;
    totalTokensOut: number;
  } | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);

  /* keys */
  const [keys, setKeys] = useState<AdminKeyRow[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newKeyLabel, setNewKeyLabel] = useState("");
  const [addingKey, setAddingKey] = useState(false);

  /* models */
  const [models, setModels] = useState<AdminModelRow[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [newModelId, setNewModelId] = useState("");
  const [newModelName, setNewModelName] = useState("");
  const [addingModel, setAddingModel] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const res = await fetch("/api/admin/overview");
      if (!res.ok) throw new Error();
      const data = await res.json();
      setUsers(data.users ?? []);
      setRecent(data.recent ?? []);
      setSummary(data.summary ?? null);
    } catch {
      toast.error("Failed to load overview");
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const loadKeys = useCallback(async () => {
    setLoadingKeys(true);
    try {
      const res = await fetch("/api/admin/keys");
      if (!res.ok) throw new Error();
      const data = await res.json();
      setKeys(data.keys ?? []);
    } catch {
      toast.error("Failed to load keys");
    } finally {
      setLoadingKeys(false);
    }
  }, []);

  const loadModels = useCallback(async () => {
    setLoadingModels(true);
    try {
      const res = await fetch("/api/admin/models");
      if (!res.ok) throw new Error();
      const data = await res.json();
      setModels(data.models ?? []);
    } catch {
      toast.error("Failed to load models");
    } finally {
      setLoadingModels(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);
  useEffect(() => {
    if (tab === "keys" && keys.length === 0) loadKeys();
    if (tab === "models" && models.length === 0) loadModels();
  }, [tab, keys.length, models.length, loadKeys, loadModels]);

  /* ------------------------------ key actions ----------------------------- */

  async function addKey() {
    if (!newKey.trim().startsWith("gsk_") || addingKey) return;
    setAddingKey(true);
    try {
      /* the server IP is blocked by Groq's CDN — verify from the browser */
      const check = await validateKeyInBrowser(newKey.trim());
      const res = await fetch("/api/admin/keys", {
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
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed to add key");
        return;
      }
      toast.success(
        data.validation?.valid
          ? check.outcome === "valid"
            ? `Key added & verified (${data.validation.modelCount} models available)`
            : "Key added — verified on first use"
          : `Key added but not verified (${data.validation?.reason ?? "rejected"}) — stays inactive`
      );
      setNewKey("");
      setNewKeyLabel("");
      invalidateCredentials();
      loadKeys();
    } catch {
      toast.error("Network error");
    } finally {
      setAddingKey(false);
    }
  }

  async function toggleKey(k: AdminKeyRow) {
    try {
      const res = await fetch("/api/admin/keys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: k.id, isActive: !k.isActive }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed");
        return;
      }
      setKeys((ks) => ks.map((x) => (x.id === k.id ? data.key : x)));
    } catch {
      toast.error("Network error");
    }
  }

  async function deleteKey(k: AdminKeyRow) {
    try {
      const res = await fetch(`/api/admin/keys?id=${k.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed");
        return;
      }
      setKeys((ks) => ks.filter((x) => x.id !== k.id));
      toast.success("Key deleted");
    } catch {
      toast.error("Network error");
    }
  }

  /* ----------------------------- model actions ---------------------------- */

  async function addModel() {
    if (!newModelId.trim() || addingModel) return;
    setAddingModel(true);
    try {
      const res = await fetch("/api/admin/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelId: newModelId.trim(), name: newModelName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed to add model");
        return;
      }
      toast.success(
        data.validation?.knownModel
          ? `Model added — verified on Groq`
          : `Model added, but not found in the key's model list (double-check the id)`
      );
      setNewModelId("");
      setNewModelName("");
      loadModels();
    } catch {
      toast.error("Network error");
    } finally {
      setAddingModel(false);
    }
  }

  async function toggleModel(m: AdminModelRow) {
    try {
      const res = await fetch("/api/admin/models", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: m.id, enabled: !m.enabled }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed");
        loadModels();
        return;
      }
      setModels((ms) => ms.map((x) => (x.id === m.id ? data.model : x)));
    } catch {
      toast.error("Network error");
    }
  }

  async function deleteModel(m: AdminModelRow) {
    try {
      const res = await fetch(`/api/admin/models?id=${m.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed");
        return;
      }
      setModels((ms) => ms.filter((x) => x.id !== m.id));
      toast.success("Model removed");
    } catch {
      toast.error("Network error");
    }
  }

  /* -------------------------------- render -------------------------------- */

  if (!user?.isAdmin) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="text-center">
          <ShieldCheck className="w-10 h-10 text-gray-300 mx-auto mb-3" />
          <p className="text-sm text-gray-500">Admin access required.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto epi-scroll">
      <div className="max-w-6xl mx-auto p-5 sm:p-7">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h1 className="font-serif-epi text-3xl font-semibold text-gray-800">Admin</h1>
            <p className="text-sm text-gray-500 mt-1 leading-relaxed">
              Manage AI models &amp; API keys, and keep an eye on activity and token
              consumption across all users.
            </p>
          </div>
          <button
            onClick={() => {
              loadOverview();
              loadKeys();
              loadModels();
            }}
            className="flex items-center gap-1.5 bg-white border border-gray-200 text-gray-700 text-xs font-semibold px-3.5 py-2 rounded-lg shadow-sm hover:bg-gray-50 transition-colors shrink-0"
          >
            <RefreshCw className={cn("w-3.5 h-3.5", loadingOverview && "animate-spin")} />
            Refresh
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1 bg-gray-100 rounded-lg p-1 mb-5 max-w-lg" role="tablist">
          {[
            { id: "users", label: "Users & Activity", icon: Activity },
            { id: "models", label: "AI Models", icon: Cpu },
            { id: "keys", label: "API Keys", icon: KeyRound },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  "flex items-center justify-center gap-1.5 py-2 px-2 rounded-md text-xs sm:text-sm font-semibold transition-colors",
                  tab === t.id ? "bg-white text-[#2563EB] shadow-sm" : "text-gray-500 hover:text-gray-700"
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t.label}</span>
                <span className="sm:hidden">{t.id === "users" ? "Users" : t.id === "models" ? "Models" : "Keys"}</span>
              </button>
            );
          })}
        </div>

        {/* ------------------------- USERS & ACTIVITY ------------------------ */}
        {tab === "users" && (
          <div className="space-y-6">
            {/* summary chips */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: "Users", value: summary ? String(summary.totalUsers) : "—" },
                { label: "Logged actions", value: summary ? String(summary.totalActivities) : "—" },
                { label: "Tokens in", value: summary ? fmtTokens(summary.totalTokensIn) : "—" },
                { label: "Tokens out", value: summary ? fmtTokens(summary.totalTokensOut) : "—" },
              ].map((s) => (
                <div key={s.label} className="bg-white border border-gray-200 rounded-xl p-4">
                  <div className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                    {s.label}
                  </div>
                  <div className="text-xl font-bold text-gray-800 mt-1">{s.value}</div>
                </div>
              ))}
            </div>

            {/* users table */}
            <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100">
                <h2 className="text-sm font-bold text-gray-800">Users &amp; consumption</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 text-left text-[11px] uppercase tracking-wider text-gray-500">
                      <th className="px-4 py-2.5 font-semibold">User</th>
                      <th className="px-4 py-2.5 font-semibold">Role</th>
                      <th className="px-4 py-2.5 font-semibold">Model</th>
                      <th className="px-4 py-2.5 font-semibold">Joined</th>
                      <th className="px-4 py-2.5 font-semibold">Last active</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Tokens in</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Tokens out</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Keys</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadingOverview && users.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-gray-400">
                          <Loader2 className="w-5 h-5 animate-spin mx-auto" />
                        </td>
                      </tr>
                    ) : (
                      users.map((u) => (
                        <tr key={u.id} className="border-t border-gray-100 hover:bg-gray-50/60">
                          <td className="px-4 py-2.5 font-semibold text-gray-800">
                            {u.username}
                          </td>
                          <td className="px-4 py-2.5">
                            {u.isAdmin ? (
                              <span className="inline-flex items-center gap-1 bg-blue-50 text-[#2563EB] text-[10px] font-bold px-2 py-0.5 rounded-md">
                                <ShieldCheck className="w-3 h-3" /> ADMIN
                              </span>
                            ) : (
                              <span className="bg-gray-100 text-gray-500 text-[10px] font-bold px-2 py-0.5 rounded-md">
                                MEMBER
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-gray-600 text-xs">
                            {u.preferredModel ? (
                              <span className="font-mono">{u.preferredModel}</span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-gray-500">
                                <Zap className="w-3 h-3" /> auto
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-gray-500 text-xs">{fmtDate(u.createdAt)}</td>
                          <td className="px-4 py-2.5 text-gray-500 text-xs">{fmtTime(u.lastActiveAt)}</td>
                          <td className="px-4 py-2.5 text-right text-gray-700">{u.activityCount}</td>
                          <td className="px-4 py-2.5 text-right text-gray-700">{fmtTokens(u.tokensIn)}</td>
                          <td className="px-4 py-2.5 text-right text-gray-700">{fmtTokens(u.tokensOut)}</td>
                          <td className="px-4 py-2.5 text-right text-gray-700">{u.keyCount}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* recent activity */}
            <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                <h2 className="text-sm font-bold text-gray-800">Recent activity</h2>
                <span className="text-[11px] text-gray-400">last 100 actions</span>
              </div>
              <div className="max-h-96 overflow-y-auto epi-scroll">
                <table className="w-full text-sm">
                  <thead className="sticky top-0">
                    <tr className="bg-gray-50 text-left text-[11px] uppercase tracking-wider text-gray-500">
                      <th className="px-4 py-2.5 font-semibold">Time</th>
                      <th className="px-4 py-2.5 font-semibold">User</th>
                      <th className="px-4 py-2.5 font-semibold">Action</th>
                      <th className="px-4 py-2.5 font-semibold">Detail</th>
                      <th className="px-4 py-2.5 font-semibold">Model</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Tokens</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-gray-400 text-xs">
                          No activity yet — use the tools and it shows up here.
                        </td>
                      </tr>
                    ) : (
                      recent.map((r) => (
                        <tr key={r.id} className="border-t border-gray-100 hover:bg-gray-50/60">
                          <td className="px-4 py-2 text-gray-500 text-xs whitespace-nowrap">{fmtTime(r.createdAt)}</td>
                          <td className="px-4 py-2 text-gray-700 font-medium">{r.username}</td>
                          <td className="px-4 py-2">
                            <span className="bg-blue-50 text-blue-700 text-[10px] font-bold px-2 py-0.5 rounded-md whitespace-nowrap">
                              {ACTION_LABELS[r.action] ?? r.action}
                            </span>
                            {r.autoSwitched && (
                              <span
                                className="ml-1.5 bg-amber-50 text-amber-600 text-[10px] font-bold px-1.5 py-0.5 rounded-md"
                                title="A rate limit forced a model switch"
                              >
                                auto-switch
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-gray-500 text-xs max-w-[260px] truncate">
                            {r.detail ?? "—"}
                          </td>
                          <td className="px-4 py-2 text-xs text-gray-500 whitespace-nowrap">
                            {r.provider === "glm"
                              ? "GLM (built-in)"
                              : r.provider === "groq"
                                ? `Groq · ${(r.model ?? "").replace("openai/", "").replace("meta-llama/", "") || "groq"}`
                                : (r.model ?? r.provider ?? "—")}
                          </td>
                          <td className="px-4 py-2 text-right text-gray-600 text-xs whitespace-nowrap">
                            ↑{fmtTokens(r.tokensIn)} ↓{fmtTokens(r.tokensOut)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ------------------------------ MODELS ----------------------------- */}
        {tab === "models" && (
          <div className="space-y-5">
            <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                <h2 className="text-sm font-bold text-gray-800">AI models</h2>
                <span className="text-[11px] text-gray-400">
                  Groq is the default — requests auto-switch down this list on rate limits, with GLM as the server-side fallback
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 text-left text-[11px] uppercase tracking-wider text-gray-500">
                      <th className="px-4 py-2.5 font-semibold">Model</th>
                      <th className="px-4 py-2.5 font-semibold">Model ID</th>
                      <th className="px-4 py-2.5 font-semibold">Order</th>
                      <th className="px-4 py-2.5 font-semibold">Enabled</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* always-available built-in GLM model (locked row) */}
                    <tr className="border-t border-gray-100 bg-amber-50/40">
                      <td className="px-4 py-2.5 font-semibold text-gray-800">
                        GLM 4.6 (built-in)
                        <span className="ml-2 text-[10px] font-bold bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded uppercase tracking-wide">
                          fallback
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-gray-500 text-xs font-mono">glm-4.6</td>
                      <td className="px-4 py-2.5 text-gray-500 text-xs">—</td>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-1.5 text-xs text-gray-500">
                          <Lock className="w-3.5 h-3.5 text-gray-400" /> always on
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right text-[11px] text-gray-400">
                        server-side
                      </td>
                    </tr>
                    {loadingModels && models.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-gray-400">
                          <Loader2 className="w-5 h-5 animate-spin mx-auto" />
                        </td>
                      </tr>
                    ) : (
                      models.map((m) => (
                        <tr key={m.id} className="border-t border-gray-100 hover:bg-gray-50/60">
                          <td className="px-4 py-2.5 font-semibold text-gray-800">{m.name}</td>
                          <td className="px-4 py-2.5 text-gray-500 text-xs font-mono">{m.modelId}</td>
                          <td className="px-4 py-2.5 text-gray-500 text-xs">{m.sortOrder}</td>
                          <td className="px-4 py-2.5">
                            <button
                              onClick={() => toggleModel(m)}
                              className={cn(
                                "relative w-10 h-5 rounded-full transition-colors",
                                m.enabled ? "bg-green-500" : "bg-gray-300"
                              )}
                              role="switch"
                              aria-checked={m.enabled}
                              aria-label={`Toggle ${m.name}`}
                            >
                              <span
                                className={cn(
                                  "absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all",
                                  m.enabled ? "left-[22px]" : "left-0.5"
                                )}
                              />
                            </button>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              onClick={() => deleteModel(m)}
                              className="text-gray-400 hover:text-red-500 p-1.5 rounded-md hover:bg-red-50 transition-colors"
                              aria-label={`Delete ${m.name}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* add model */}
            <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-4">
              <h3 className="text-sm font-bold text-gray-800 mb-3 flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-[#2563EB]" /> Add a model
              </h3>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={newModelId}
                  onChange={(e) => setNewModelId(e.target.value)}
                  placeholder="model id, e.g. moonshotai/kimi-k2-instruct"
                  className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                />
                <input
                  value={newModelName}
                  onChange={(e) => setNewModelName(e.target.value)}
                  placeholder="display name (optional)"
                  className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                />
                <button
                  onClick={addModel}
                  disabled={!newModelId.trim() || addingModel}
                  className="bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg px-4 py-2 transition-colors whitespace-nowrap"
                >
                  {addingModel ? "Checking…" : "Add model"}
                </button>
              </div>
              <p className="text-[11px] text-gray-400 mt-2">
                The model id is verified against Groq&apos;s model list using the first active key.
              </p>
            </div>
          </div>
        )}

        {/* ------------------------------- KEYS ------------------------------ */}
        {tab === "keys" && (
          <div className="space-y-5">
            <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                <h2 className="text-sm font-bold text-gray-800">Groq API keys</h2>
                <span className="text-[11px] text-gray-400">
                  all active keys share the request load — more keys, fewer rate limits
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 text-left text-[11px] uppercase tracking-wider text-gray-500">
                      <th className="px-4 py-2.5 font-semibold">Label</th>
                      <th className="px-4 py-2.5 font-semibold">Key</th>
                      <th className="px-4 py-2.5 font-semibold">Owner</th>
                      <th className="px-4 py-2.5 font-semibold">Added</th>
                      <th className="px-4 py-2.5 font-semibold">Active</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadingKeys && keys.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-gray-400">
                          <Loader2 className="w-5 h-5 animate-spin mx-auto" />
                        </td>
                      </tr>
                    ) : (
                      keys.map((k) => (
                        <tr key={k.id} className="border-t border-gray-100 hover:bg-gray-50/60">
                          <td className="px-4 py-2.5 font-semibold text-gray-800">{k.label ?? "—"}</td>
                          <td className="px-4 py-2.5 text-gray-500 text-xs font-mono">{k.masked}</td>
                          <td className="px-4 py-2.5 text-gray-600 text-xs">{k.owner}</td>
                          <td className="px-4 py-2.5 text-gray-500 text-xs">{fmtDate(k.createdAt)}</td>
                          <td className="px-4 py-2.5">
                            <button
                              onClick={() => toggleKey(k)}
                              className={cn(
                                "relative w-10 h-5 rounded-full transition-colors",
                                k.isActive ? "bg-green-500" : "bg-gray-300"
                              )}
                              role="switch"
                              aria-checked={k.isActive}
                              aria-label={`Toggle ${k.label ?? k.masked}`}
                            >
                              <span
                                className={cn(
                                  "absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all",
                                  k.isActive ? "left-[22px]" : "left-0.5"
                                )}
                              />
                            </button>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              onClick={() => deleteKey(k)}
                              className="text-gray-400 hover:text-red-500 p-1.5 rounded-md hover:bg-red-50 transition-colors"
                              aria-label="Delete key"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* add key */}
            <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-4">
              <h3 className="text-sm font-bold text-gray-800 mb-3 flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-[#2563EB]" /> Add a key
              </h3>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  placeholder="gsk_..."
                  className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                />
                <input
                  value={newKeyLabel}
                  onChange={(e) => setNewKeyLabel(e.target.value)}
                  placeholder="label (optional)"
                  className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                />
                <button
                  onClick={addKey}
                  disabled={!newKey.trim().startsWith("gsk_") || addingKey}
                  className="bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg px-4 py-2 transition-colors whitespace-nowrap"
                >
                  {addingKey ? "Verifying…" : "Add & verify"}
                </button>
              </div>
              <p className="text-[11px] text-gray-400 mt-2">
                Keys are verified against Groq instantly; invalid keys stay inactive until fixed.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
