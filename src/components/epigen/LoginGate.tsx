"use client";

import { useState } from "react";
import {
  ArrowRight,
  Compass,
  Loader2,
  LogIn,
  Lock,
  Search,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from "lucide-react";
import { useEpigenStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/**
 * LoginGate (Req 4) — the app opens without login. When a guest triggers a
 * research action (search, compare, agent…), this glass modal asks them to
 * sign in or create an account — with a one-tap "continue as guest" that
 * runs the action without asking again.
 */
export default function LoginGate() {
  const loginGate = useEpigenStore((s) => s.loginGate);
  const closeLoginGate = useEpigenStore((s) => s.closeLoginGate);
  const refreshAuth = useEpigenStore((s) => s.refreshAuth);
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!loginGate.open) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/auth/${mode === "signin" ? "login" : "signup"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Something went wrong. Try again.");
        setBusy(false);
        return;
      }
      await refreshAuth();
      closeLoginGate(false);
      /* signin → run the action that opened the gate; signup → straight into
       * the welcome demo (no pending action for a brand-new account) */
      if (mode === "signin") {
        loginGate.retry?.();
      } else {
        window.dispatchEvent(new Event("epigen46:open-tour"));
      }
      setBusy(false);
    } catch {
      setError("Network error — please try again.");
      setBusy(false);
    }
  }

  function guest() {
    closeLoginGate(true);
    loginGate.retry?.();
  }

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-[#04222B]/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-label="Sign in to continue"
    >
      <div className="w-full max-w-md epi-fade-up">
        {/* glass card, same visual language as the workspace */}
        <div className="rounded-3xl border border-white/15 bg-[#04222B]/95 backdrop-blur-2xl shadow-[0_24px_80px_-16px_rgba(0,0,0,0.7)] p-7">
          <div className="text-center mb-5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-teal-400/90 to-blue-500/90 border border-white/20 flex items-center justify-center mx-auto mb-4 shadow-lg">
              <Lock className="w-5 h-5 text-white" />
            </div>
            <h2 className="text-lg font-bold text-white">
              {mode === "signin" ? "Welcome back" : "Create your account"}
            </h2>
            {loginGate.reason && (
              <p className="text-[12px] text-teal-100/70 mt-1.5 flex items-center justify-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                {loginGate.reason}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1 bg-black/25 border border-white/10 rounded-xl p-1 mb-5" role="tablist">
            <button
              role="tab"
              aria-selected={mode === "signin"}
              onClick={() => { setMode("signin"); setError(null); }}
              className={cn(
                "flex items-center justify-center gap-1.5 py-2 rounded-lg text-[13px] font-semibold transition-all",
                mode === "signin" ? "bg-white text-[#0B5E5A] shadow" : "text-teal-100/60 hover:text-white"
              )}
            >
              <LogIn className="w-3.5 h-3.5" /> Sign in
            </button>
            <button
              role="tab"
              aria-selected={mode === "signup"}
              onClick={() => { setMode("signup"); setError(null); }}
              className={cn(
                "flex items-center justify-center gap-1.5 py-2 rounded-lg text-[13px] font-semibold transition-all",
                mode === "signup" ? "bg-white text-[#0B5E5A] shadow" : "text-teal-100/60 hover:text-white"
              )}
            >
              <UserPlus className="w-3.5 h-3.5" /> Sign up
            </button>
          </div>

          <form onSubmit={submit} className="space-y-3.5">
            <div>
              <label htmlFor="gate-username" className="block text-xs font-semibold text-teal-100/80 mb-1.5">
                Username
              </label>
              <input
                id="gate-username"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. researcher01"
                className="w-full bg-white/10 border border-white/20 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-teal-100/40 focus:outline-none focus:border-teal-300/70 focus:ring-2 focus:ring-teal-300/25 transition-all"
                required
              />
            </div>
            <div>
              <label htmlFor="gate-password" className="block text-xs font-semibold text-teal-100/80 mb-1.5">
                Password
              </label>
              <input
                id="gate-password"
                type="password"
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-white/10 border border-white/20 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-teal-100/40 focus:outline-none focus:border-teal-300/70 focus:ring-2 focus:ring-teal-300/25 transition-all"
                required
              />
            </div>

            {error && (
              <div role="alert" className="text-xs bg-rose-500/15 border border-rose-400/30 text-rose-200 rounded-xl px-3 py-2.5">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full bg-gradient-to-r from-teal-400 to-blue-500 hover:from-teal-300 hover:to-blue-400 disabled:opacity-60 text-white font-semibold text-sm rounded-xl py-2.5 transition-all shadow-lg shadow-teal-900/40 flex items-center justify-center gap-2"
            >
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {mode === "signin" ? "Signing in…" : "Creating account…"}
                </>
              ) : mode === "signin" ? (
                <>
                  <LogIn className="w-4 h-4" /> Sign in
                </>
              ) : (
                <>
                  <UserPlus className="w-4 h-4" /> Create account
                </>
              )}
            </button>
          </form>

          {/* one-tap guest continue — never blocks the user */}
          <div className="flex items-center gap-2.5 my-3.5">
            <span className="flex-1 h-px bg-white/10" />
            <span className="text-[10px] font-semibold text-teal-100/40 uppercase tracking-widest">or</span>
            <span className="flex-1 h-px bg-white/10" />
          </div>
          <button
            onClick={guest}
            className="w-full border border-white/15 hover:border-teal-300/50 hover:bg-white/5 text-white text-sm font-semibold rounded-xl py-2.5 flex items-center justify-center gap-2 transition-colors"
          >
            <Compass className="w-4 h-4 text-teal-300" /> Continue as guest
          </button>

          <p className="text-[11px] text-teal-100/50 mt-3.5 text-center leading-snug flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            Guests run live searches; projects & saving are kept for accounts.
          </p>
        </div>

        {/* tiny skip — just close, nothing runs */}
        <button
          onClick={() => closeLoginGate(false)}
          className="mx-auto mt-4 flex items-center gap-1 text-[12px] font-medium text-teal-100/50 hover:text-white transition-colors"
        >
          Maybe later <ArrowRight className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}
