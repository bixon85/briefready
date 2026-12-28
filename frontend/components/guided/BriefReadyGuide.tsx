"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, EyeOff, Minus, Sparkles } from "lucide-react";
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
      message: "Every draft, baseline, and live build is saved here with full version history.",
    };
  }
  if (destination === "workspace") {
    return {
      badge: "Workspace",
      message: "Manage teammates, AI providers (Gemini → OpenAI fallback), and test reports.",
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
        message: "Click any item to see the exact quote from your original request.",
      };
    case 3:
      return {
        badge: "Step 3 · Clarify",
        message: "Answer 5 at a time — custom notes are auto-formatted for grammar!",
      };
    case 4:
      return {
        badge: "Step 4 · Scope",
        message: "Approving freezes an immutable baseline so later changes stay traceable.",
      };
    case 5:
      return {
        badge: "Step 5 · SRS",
        message: "Use the sticky button below to approve & jump straight to Step 6.",
      };
    case 6:
      return {
        badge: "Step 6 · Plan",
        message: "Expand the checklist if you like, or click once to generate & approve all 7 guides.",
      };
    case 7:
      return {
        badge: "Step 7 · Build",
        message: "Approve your plan and watch BriefReady craft, validate, and test every file live.",
      };
    case 8:
      return {
        badge: "Step 8 · Preview",
        message: "Test desktop & phone layouts, run checks, or export your full project ZIP.",
      };
    default:
      return {
        badge: "BriefReady Guide",
        message: "One step at a time — nothing becomes final until you approve it.",
      };
  }
}

export function BriefReadyGuide({
  destination,
  step,
  toast,
}: {
  destination: string;
  step?: number | null;
  toast?: string;
}) {
  const [hidden, setHidden] = useState(false);
  const [minimized, setMinimized] = useState(false);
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

  // Subtle entrance pop when a milestone toast arrives or the step changes.
  useEffect(() => {
    if (!mounted) return;
    setPulse(true);
    if (toast && minimized) setMinimized(false);
    const t = window.setTimeout(() => setPulse(false), 600);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast, destination, step]);

  if (!mounted) return null;

  // If the user hid tips, still show milestone toasts briefly when triggered.
  if (hidden && !toast) return null;

  const hint = hintForContext(destination, step);
  const isCelebration = Boolean(toast);

  const toggleHide = () => {
    setHidden(true);
    try {
      window.localStorage.setItem(HIDE_KEY, "1");
    } catch {
      // ignore
    }
  };

  if (minimized && !toast) {
    return (
      <button
        type="button"
        onClick={() => setMinimized(false)}
        aria-label="Open BriefReady Guide"
        className="fixed bottom-20 right-4 z-40 flex h-11 w-11 items-center justify-center rounded-full border border-violet-200/80 bg-white/95 text-violet-600 shadow-[0_8px_28px_rgba(76,66,140,0.18)] backdrop-blur transition hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(76,66,140,0.24)] md:bottom-5 md:right-5"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-violet-600 to-indigo-500 text-white">
          <Sparkles size={14} aria-hidden="true" />
        </span>
      </button>
    );
  }

  return (
    <aside
      role={isCelebration ? "status" : "complementary"}
      aria-live={isCelebration ? "polite" : "off"}
      aria-label="BriefReady Guide"
      className={cn(
        "fixed bottom-20 right-3 z-40 w-[300px] max-w-[calc(100vw-1.5rem)] rounded-2xl border p-3 backdrop-blur-xl transition-all duration-300 md:bottom-5 md:right-5",
        isCelebration
          ? "border-emerald-200/90 bg-white/95 shadow-[0_12px_36px_rgba(16,185,129,0.18)]"
          : "border-slate-200/90 bg-white/90 shadow-[0_10px_32px_rgba(31,36,55,0.12)]",
        pulse && "scale-[1.02]",
      )}
    >
      <div className="flex items-start gap-2.5">
        {/* Animated minimalist BriefReady Guide orb */}
        <div
          className={cn(
            "relative mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-sm transition-colors duration-300",
            isCelebration
              ? "bg-gradient-to-br from-emerald-500 to-teal-500"
              : "bg-gradient-to-br from-violet-600 via-indigo-600 to-sky-500",
          )}
          aria-hidden="true"
        >
          {isCelebration ? (
            <CheckCircle2 size={17} />
          ) : (
            <Sparkles size={16} className={pulse ? "animate-pulse" : ""} />
          )}
          <span
            className={cn(
              "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white",
              isCelebration ? "bg-emerald-400" : "bg-sky-400",
            )}
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                "text-[10px] font-bold uppercase tracking-[0.12em]",
                isCelebration ? "text-emerald-700" : "text-violet-700",
              )}
            >
              {isCelebration ? "Nice!" : hint.badge}
            </span>
            {!hidden && (
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setMinimized(true)}
                  aria-label="Minimize guide"
                  title="Minimize"
                  className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                >
                  <Minus size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={toggleHide}
                  aria-label="Hide tips"
                  title="Hide tips"
                  className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                >
                  <EyeOff size={12} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-700">
            {isCelebration ? toast : hint.message}
          </p>
        </div>
      </div>
    </aside>
  );
}
