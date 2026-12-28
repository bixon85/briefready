"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, EyeOff, Eye, Sparkles } from "lucide-react";
import { cn } from "./helpers";

const HIDE_KEY = "briefready_guide_hidden";

interface GuideHint {
  badge: string;
  message: string;
}

function hintForContext(destination: string, step?: number | null): GuideHint {
  if (destination === "home") {
    return {
      badge: "Welcome",
      message: "Start a new idea or resume any project right where you left off.",
    };
  }
  if (destination === "projects") {
    return {
      badge: "Your Projects",
      message: "Every draft, baseline, and live build is saved with version history.",
    };
  }
  if (destination === "workspace") {
    return {
      badge: "Workspace",
      message: "Manage teammates, AI providers (Gemini → OpenAI), and reports.",
    };
  }
  if (destination === "new" || step === 1) {
    return {
      badge: "Step 1 · Idea",
      message: "Plain English works great — we extract facts without inventing features.",
    };
  }
  switch (step) {
    case 2:
      return {
        badge: "Step 2 · Review",
        message: "Click any item to see its exact quote from your request.",
      };
    case 3:
      return {
        badge: "Step 3 · Clarify",
        message: "Answer 5 at a time — custom notes auto-format for grammar!",
      };
    case 4:
      return {
        badge: "Step 4 · Scope",
        message: "Approving freezes a baseline so later changes stay traceable.",
      };
    case 5:
      return {
        badge: "Step 5 · SRS",
        message: "Click the sticky button below to approve & jump to Step 6.",
      };
    case 6:
      return {
        badge: "Step 6 · Plan",
        message: "Expand the checklist or click once to generate & approve all 7 guides.",
      };
    case 7:
      return {
        badge: "Step 7 · Build",
        message: "Approve your plan and watch BriefReady craft and test every file live.",
      };
    case 8:
      return {
        badge: "Step 8 · Preview",
        message: "Test desktop & phone layouts, run checks, or download the ZIP.",
      };
    default:
      return {
        badge: "One step at a time",
        message: "Describe, review, approve, build and preview your application.",
      };
  }
}

/** Docked inside the left sidebar — never overlaps forms, pills, or sticky footer buttons. */
export function BriefReadyGuideCard({
  destination,
  step,
  toast,
}: {
  destination: string;
  step?: number | null;
  toast?: string;
}) {
  const [hidden, setHidden] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [pulse, setPulse] = useState(false);

  useEffect(() => {
    setMounted(true);
    try {
      setHidden(window.localStorage.getItem(HIDE_KEY) === "1");
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!mounted) return;
    setPulse(true);
    const t = window.setTimeout(() => setPulse(false), 550);
    return () => window.clearTimeout(t);
  }, [toast, destination, step, mounted]);

  const hint = hintForContext(destination, step);
  const isCelebration = Boolean(toast);

  const toggleHidden = () => {
    const next = !hidden;
    setHidden(next);
    try {
      window.localStorage.setItem(HIDE_KEY, next ? "1" : "0");
    } catch {
      // ignore
    }
  };

  if (hidden && !isCelebration) {
    return (
      <button
        type="button"
        onClick={toggleHidden}
        className="mt-auto inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-violet-100 bg-white/70 px-3 py-2 text-[11px] font-semibold text-slate-500 transition hover:bg-white hover:text-violet-700"
      >
        <Eye size={13} aria-hidden="true" /> Show guide tips
      </button>
    );
  }

  return (
    <aside
      aria-label="BriefReady Guide"
      className={cn(
        "mt-auto rounded-2xl border p-3 transition-all duration-300",
        isCelebration
          ? "border-emerald-200 bg-emerald-50/75 shadow-[0_6px_20px_rgba(16,185,129,0.12)]"
          : "border-violet-100/90 bg-white/90 shadow-[0_4px_16px_rgba(76,66,140,0.06)]",
        pulse && "scale-[1.015]",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white shadow-sm transition-colors duration-300",
              isCelebration
                ? "bg-gradient-to-br from-emerald-500 to-teal-500"
                : "bg-gradient-to-br from-violet-600 via-indigo-600 to-sky-500",
            )}
            aria-hidden="true"
          >
            {isCelebration ? (
              <CheckCircle2 size={14} />
            ) : (
              <Sparkles size={13} className={pulse ? "animate-pulse" : ""} />
            )}
          </span>
          <span
            className={cn(
              "text-[10px] font-bold uppercase tracking-[0.11em]",
              isCelebration ? "text-emerald-700" : "text-violet-700",
            )}
          >
            {isCelebration ? "Nice!" : hint.badge}
          </span>
        </div>
        {!isCelebration && (
          <button
            type="button"
            onClick={toggleHidden}
            aria-label="Hide guide tips"
            title="Hide guide tips"
            className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <EyeOff size={12} aria-hidden="true" />
          </button>
        )}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-600">
        {isCelebration ? toast : hint.message}
      </p>
    </aside>
  );
}

/** Non-overlapping top-center celebration pill shown briefly after actions complete. */
export function BriefReadyToast({ toast }: { toast?: string }) {
  if (!toast) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="animate-in pointer-events-none fixed left-1/2 top-2.5 z-50 flex max-w-[calc(100vw-16rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-emerald-200/90 bg-white/95 px-3.5 py-1.5 text-xs font-semibold text-slate-800 shadow-[0_8px_24px_rgba(16,185,129,0.16)] backdrop-blur-xl"
    >
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-500 text-white">
        <CheckCircle2 size={12} aria-hidden="true" />
      </span>
      <span className="truncate">{toast}</span>
    </div>
  );
}
