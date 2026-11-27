"use client";

import { useEffect, useState } from "react";
import { useEpigenStore } from "@/lib/store";
import LandingPage from "@/components/epigen/LandingPage";
import AppShell from "@/components/epigen/AppShell";
import LoginGate from "@/components/epigen/LoginGate";
import GuidedDemo from "@/components/epigen/GuidedDemo";
import { Loader2 } from "lucide-react";

export default function Home() {
  const view = useEpigenStore((s) => s.view);
  const refreshAuth = useEpigenStore((s) => s.refreshAuth);
  const [checking, setChecking] = useState(true);

  /* session check on first load — guests go straight to the homepage;
     the login gate (LoginGate) only appears when they trigger a research
     action like search / compare / agent */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await refreshAuth();
      if (!cancelled) setChecking(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshAuth]);

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-gray-50 via-blue-50/40 to-orange-50/50">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 bg-[#2563EB] rounded-full flex items-center justify-center text-white font-bold">
            e
          </div>
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading epigen46 v2…
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {view === "landing" ? <LandingPage /> : <AppShell />}
      <LoginGate />
      <GuidedDemo />
    </>
  );
}
