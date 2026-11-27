"use client";

import { useEffect, useRef, useState } from "react";
import { useEpigenStore } from "@/lib/store";
import TopBar from "./TopBar";
import Sidebar, { SidebarRail } from "./Sidebar";
import TopicMapView from "./TopicMapView";
import SearchPapersView from "./SearchPapersView";
import ComparePapersView from "./ComparePapersView";
import RelatedPapersView from "./RelatedPapersView";
import BrainstormView from "./BrainstormView";
import TrendsView from "./TrendsView";
import { ReviewView } from "./ReviewView";
import { WriteView } from "./WriteView";
import DesignView from "./DesignView";
import AgentView from "./AgentView";
import ExportView from "./ExportView";
import AdminView from "./AdminView";
import { FeedbackTab } from "./FloatingWidgets";
import AIDrawer from "./AIDrawer";

export default function AppShell() {
  const view = useEpigenStore((s) => s.view);
  const setProject = useEpigenStore((s) => s.setProject);
  const setSavedPapers = useEpigenStore((s) => s.setSavedPapers);
  const setNotesCount = useEpigenStore((s) => s.setNotesCount);
  const sidebarMode = useEpigenStore((s) => s.sidebarMode);
  const setSidebarMode = useEpigenStore((s) => s.setSidebarMode);
  /* bumps on every project switch → remounts all views with fresh data */
  const projectSwitchAt = useEpigenStore((s) => s.projectSwitchAt);

  /* loading flags that should maximize the working area */
  const papersLoading = useEpigenStore((s) => s.papersLoading);
  const compareLoading = useEpigenStore((s) => s.compareLoading);
  const relatedLoading = useEpigenStore((s) => s.relatedLoading);
  const brainstormLoading = useEpigenStore((s) => s.brainstormLoading);
  const mindmapLoading = useEpigenStore((s) => s.mindmapLoading);

  const [railHover, setRailHover] = useState(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* Collapse the sidebar (rail = icons only) by default on small screens */
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      if (window.innerWidth < 1024) setSidebarMode("rail");
    });
    return () => cancelAnimationFrame(raf);
  }, [setSidebarMode]);

  /* Auto-collapse the left panel whenever a search / generation starts so the
     results get the maximum screen (hover the icon strip to bring it back). */
  const searchStarted =
    papersLoading || compareLoading || relatedLoading || brainstormLoading || mindmapLoading;
  useEffect(() => {
    if (searchStarted && useEpigenStore.getState().sidebarMode === "expanded") {
      setSidebarMode("rail");
    }
  }, [searchStarted, setSidebarMode]);

  /* rail hover-expand helpers (small leave-delay keeps the panel stable) */
  function enterRail() {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    setRailHover(true);
  }
  function leaveRail() {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setRailHover(false), 180);
  }

  /* Load project state (saved papers, counts) on mount */
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/project");
        const data = await res.json();
        if (data.project) setProject(data.project);
        if (data.savedPapers) setSavedPapers(data.savedPapers);
        if (data.notesCount !== undefined) setNotesCount(data.notesCount);
      } catch {
        /* offline is fine */
      }
    })();
  }, [setProject, setSavedPapers, setNotesCount]);

  const rail = sidebarMode === "rail";

  return (
    <div className="h-screen flex flex-col bg-[#F9FAFB] font-sans-epi overflow-hidden">
      <TopBar />
      <div className="flex-1 flex min-h-0 relative">
        {/* Mobile backdrop */}
        {!rail && (
          <div
            className="lg:hidden fixed inset-0 bg-black/30 z-40"
            onClick={() => setSidebarMode("rail")}
            aria-hidden="true"
          />
        )}

        {/* Desktop expanded sidebar (also the mobile overlay state) */}
        {!rail && (
          <Sidebar
            onCollapse={() => setSidebarMode("rail")}
            onClose={() => setSidebarMode("rail")}
          />
        )}

        {/* Desktop icon rail — hover to bring the full panel back */}
        {rail && (
          <>
            <SidebarRail
              onHover={enterRail}
              onToggleExpand={() => {
                setRailHover(false);
                setSidebarMode("expanded");
              }}
            />
            {railHover && (
              <div
                className="absolute inset-y-0 left-0 z-50 shadow-2xl"
                onMouseEnter={enterRail}
                onMouseLeave={leaveRail}
              >
                <Sidebar overlay onCollapse={() => setRailHover(false)} />
              </div>
            )}
          </>
        )}

        <main className="flex-1 min-w-0 flex flex-col" key={view + "-" + projectSwitchAt}>
          {view === "topic-map" && <TopicMapView />}
          {view === "search-papers" && <SearchPapersView />}
          {view === "compare-papers" && <ComparePapersView />}
          {view === "related-papers" && <RelatedPapersView />}
          {view === "brainstorm" && <BrainstormView />}
          {view === "trends" && <TrendsView />}
          {view === "review" && <ReviewView />}
          {view === "write" && <WriteView />}
          {view === "design" && <DesignView />}
          {view === "agent" && <AgentView />}
          {view === "export" && <ExportView />}
          {view === "admin" && <AdminView />}
        </main>
      </div>
      <FeedbackTab />
      <AIDrawer />
    </div>
  );
}
