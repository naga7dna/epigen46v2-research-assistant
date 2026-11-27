"use client";

import { Zap } from "lucide-react";
import { toast } from "@/hooks/use-toast";

export function FeedbackTab() {
  return (
    <button
      onClick={() =>
        toast({
          title: "Feedback",
          description: "Thanks! You earned +300 AI credits for helping us improve.",
        })
      }
      className="fixed right-0 top-1/3 z-40 bg-[#F59E0B] hover:bg-[#D97706] text-white rounded-l-lg py-3 px-1.5 hidden md:flex flex-col items-center gap-1.5 shadow-md transition-colors"
      aria-label="Feedback"
    >
      <Zap className="w-4 h-4" />
      <span
        className="text-[10px] font-bold tracking-widest"
        style={{ writingMode: "vertical-rl" }}
      >
        FEEDBACK
      </span>
      <span className="text-[9px] font-bold bg-white/20 rounded px-1">+300</span>
    </button>
  );
}
