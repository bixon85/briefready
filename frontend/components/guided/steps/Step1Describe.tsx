"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Loader2, Mic, MicOff, Play, Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import type { MeResponse } from "@/lib/types";
import { clearIdeaDraft, readIdeaDraft, saveIdeaDraft } from "../helpers";
import { FieldLabel, GuidedFooter, Notice, StepScaffold, PRIMARY_BTN, SECONDARY_BTN } from "../ui";

export const SAMPLE_IDEAS: { label: string; text: string }[] = [
  {
    label: "E-commerce website",
    text: "I want to build an e-commerce website where customers can browse products, search by category, add items to a cart, and check out with online payment. Customers should be able to create an account and track their orders. Admins should manage products, orders and shipping status, and view a simple sales dashboard.",
  },
  {
    label: "College management system",
    text: "Build a college management system. Students register, view attendance, exam results and timetable. Teachers upload attendance and course material. Admins manage users and courses. Parents can view their children's attendance. Send a notification when attendance falls below 75%. The first release should be ready in 45 days.",
  },
  {
    label: "Food delivery app",
    text: "Build a food delivery application where customers browse restaurants and menus, place orders, and pay online. Restaurants accept or reject orders and mark them ready for pickup. Delivery partners pick up and deliver orders. Admins manage restaurants and track orders. Customers should be able to see the live order status.",
  },
  {
    label: "Event management platform",
    text: "Build an event management platform for a community organisation. Organisers can create events, set date, time and venue, open registrations and set attendee capacity. Attendees can register and receive a confirmation email with a ticket. Admins can view registrations, track attendance and export an attendee report after each event.",
  },
  {
    label: "Personal finance app",
    text: "Build a personal finance app where users can record income and expenses, set monthly budgets by category, and see spending charts. Users should be able to create an account, add transactions with date, amount and note, and export their monthly summary. Remind users when a category is close to its budget limit.",
  },
];

function inferTitle(text: string): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (!compact) return "Untitled project";
  const firstSentence = compact.split(/(?<=[.!?])\s/)[0] || compact;
  const cleaned = firstSentence.replace(/^(i\s+(want|would like)\s+to\s+(build|create)|build|create|make|develop)\s+/i, "").trim();
  const base = (cleaned || firstSentence).slice(0, 72).trim();
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : "Untitled project";
}

export function Step1Describe({
  me,
  maxChars,
  onCreated,
  onExit,
  onDirtyChange,
}: {
  me: MeResponse;
  maxChars: number;
  onCreated: (projectId: string, title: string) => void;
  onExit: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [draft, setDraft] = useState("");
  const [projectName, setProjectName] = useState("");
  const [error, setError] = useState("");
  const [analyzeError, setAnalyzeError] = useState("");
  const [busy, setBusy] = useState<"creating" | "analyzing" | "">("");
  const [createdId, setCreatedId] = useState("");
  const [createdTitle, setCreatedTitle] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const busyRef = useRef(false);
  const recognitionRef = useRef<any>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const allowed = Number.isFinite(maxChars) && maxChars > 0 ? maxChars : 8000;
  const tooLong = draft.length > allowed;
  const canCreate = me.permissions.includes("request.create");
  const canAnalyze = me.permissions.includes("analysis.run");

  useEffect(() => {
    const saved = readIdeaDraft();
    if (saved) setDraft(saved);
    setHydrated(true);
    const w = window as any;
    setSpeechSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveIdeaDraft(draft);
    onDirtyChange?.(draft.trim().length > 0);
  }, [draft, hydrated, onDirtyChange]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
    };
  }, []);

  const charTone = tooLong ? "text-rose-600" : draft.length > allowed * 0.9 ? "text-amber-600" : "text-slate-500";
  const empty = draft.trim().length === 0;
  const primaryLabel = busy === "creating" ? "Saving request…" : busy === "analyzing" ? "Understanding your request…" : "Analyze my idea";

  const pickSample = (index?: number) => {
    if (busyRef.current) return;
    let next = SAMPLE_IDEAS[0];
    if (typeof index === "number") next = SAMPLE_IDEAS[index] || SAMPLE_IDEAS[0];
    else if (draft.trim()) {
      const currentIndex = SAMPLE_IDEAS.findIndex((item) => item.text === draft);
      next = SAMPLE_IDEAS[(currentIndex + 1) % SAMPLE_IDEAS.length];
    }
    setDraft(next.text);
    setError("");
    setAnalyzeError("");
    if (!createdId) {
      setProjectName((current) => current || inferTitle(next.text));
    }
    textareaRef.current?.focus();
  };

  const toggleDictation = () => {
    const w = window as any;
    const Recognition = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Recognition) return;
    if (listening) {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }
    try {
      const recognition = new Recognition();
      recognition.lang = document.documentElement.lang || "en-US";
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.onresult = (event: any) => {
        const transcript = Array.from(event.results || [])
          .map((result: any) => result?.[0]?.transcript || "")
          .join(" ")
          .trim();
        if (transcript) {
          setDraft((current) => (current.trim() ? `${current.replace(/\s+$/, "")} ${transcript}` : transcript));
        }
      };
      recognition.onerror = () => {
        setListening(false);
        setAnalyzeError("Dictation did not return any text. You can keep typing instead.");
      };
      recognition.onend = () => setListening(false);
      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  const submit = async () => {
    if (busyRef.current) return;
    setError("");
    setAnalyzeError("");
    if (empty) {
      setError("Describe what you want to build first.");
      textareaRef.current?.focus();
      return;
    }
    if (tooLong) {
      setError(`Your description is ${draft.length.toLocaleString()} characters. Shorten it to ${allowed.toLocaleString()} characters or fewer — your text is still here so you can edit it.`);
      textareaRef.current?.focus();
      return;
    }
    if (!canCreate || !canAnalyze) {
      setError("Your role does not allow creating and analysing projects. Ask a workspace owner or admin for access.");
      return;
    }
    busyRef.current = true;
    let requestId = createdId;
    try {
      let title = createdTitle;
      if (!requestId) {
        setBusy("creating");
        saveIdeaDraft(draft);
        const record = await api.createRequest({
          text: draft, // exact characters: no trim, no normalization
          title: projectName.trim() || inferTitle(draft),
          client_name: me.workspace.name || me.user.name || "",
        });
        requestId = record.id;
        title = record.title || projectName.trim() || inferTitle(draft);
        setCreatedId(requestId);
        setCreatedTitle(title);
        setProjectName(title);
      }
      setBusy("analyzing");
      await api.analyze(requestId);
      clearIdeaDraft();
      onDirtyChange?.(false);
      onCreated(requestId, title);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong";
      setAnalyzeError(
        requestId
          ? `Your request is saved, but analysis did not finish: ${message}. Your text is still here — retry analysis without creating a duplicate project.`
          : `We could not save your request: ${message}. Your draft is kept in this browser — check your connection and try again.`,
      );
    } finally {
      busyRef.current = false;
      setBusy("");
    }
  };

  const statusNote = useMemo(() => {
    if (busy === "creating") return "Saving your original request…";
    if (busy === "analyzing") return "Understanding your request…";
    return "";
  }, [busy]);

  return (
    <StepScaffold
      step={1}
      title="What would you like to build?"
      intro="Paste the client request or describe the application you want to create."
      onExit={onExit}
      headerAside={<span className="text-xs font-semibold text-slate-500">New project</span>}
      footer={
        <GuidedFooter
          onBack={onExit}
          backLabel="Exit to projects"
          onNext={() => void submit()}
          nextLabel={primaryLabel}
          busy={Boolean(busy)}
          nextDisabled={!canCreate || !canAnalyze || ((empty || tooLong) && !createdId)}
          nextReason={
            !canCreate || !canAnalyze
              ? "Your role cannot create and analyse projects. Ask a workspace owner or admin."
              : empty
                ? "Describe what you want to build first."
                : tooLong
                  ? `Shorten the description to ${allowed.toLocaleString()} characters or fewer.`
                  : undefined
          }
          status={statusNote ? <span role="status" aria-live="polite">{statusNote}</span> : createdId ? <span>Request saved. Retry runs analysis on this same request.</span> : undefined}
        />
      }
    >
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_6px_24px_rgba(76,66,140,0.05)] sm:p-6">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <FieldLabel htmlFor="idea-description">Describe your project</FieldLabel>
          <span className={`text-xs font-semibold tabular-nums ${charTone}`} aria-live="polite">
            {draft.length.toLocaleString()} / {allowed.toLocaleString()}
          </span>
        </div>
        <p id="idea-help" className="mb-2 text-sm text-slate-500">
          Describe your project in simple English. Include who will use it, what they should be able to do, and any deadline or restriction you already know.
        </p>
        <textarea
          id="idea-description"
          ref={textareaRef}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (error) setError("");
            if (analyzeError && !createdId) setAnalyzeError("");
            if (createdId) {
              // Editing after a failed analysis creates a new request only when the user retries explicitly.
              setCreatedId("");
              setCreatedTitle("");
            }
          }}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
              event.preventDefault();
              void submit();
            }
          }}
          rows={10}
          disabled={Boolean(busy)}
          aria-describedby="idea-help idea-count idea-error"
          aria-invalid={Boolean(error || tooLong)}
          placeholder="Example: I want to build an online shopping website where customers browse products, add items to a cart and pay online. Admins manage products and orders…"
          className="thin-scroll w-full resize-y rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-[15px] leading-relaxed text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-violet-400 focus:ring-4 focus:ring-violet-100 disabled:bg-slate-50"
        />
        <span id="idea-count" className="sr-only">
          {draft.length} of {allowed} characters used
        </span>

        <div className="mt-2 min-h-[24px]" id="idea-error" aria-live="polite">
          {error && (
            <p role="alert" className="flex items-start gap-2 text-sm font-medium text-rose-700">
              <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {error}
            </p>
          )}
          {!error && tooLong && (
            <p role="alert" className="text-sm font-medium text-rose-700">
              This is {draft.length.toLocaleString()} characters; the limit is {allowed.toLocaleString()}. Your text is kept so you can shorten it.
            </p>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => pickSample()} disabled={Boolean(busy)} className={SECONDARY_BTN}>
            <Sparkles size={15} aria-hidden="true" /> Use an example
          </button>
          {speechSupported && (
            <button type="button" onClick={toggleDictation} disabled={Boolean(busy)} className={SECONDARY_BTN} aria-pressed={listening}>
              {listening ? <MicOff size={15} aria-hidden="true" /> : <Mic size={15} aria-hidden="true" />}
              {listening ? "Stop dictation" : "Dictate instead"}
            </button>
          )}
          <span className="text-xs text-slate-400">or press Ctrl/⌘ + Enter</span>
        </div>

        <div className="mt-5 border-t border-slate-100 pt-4">
          <FieldLabel htmlFor="idea-project-name" optional>
            Project name
          </FieldLabel>
          <input
            id="idea-project-name"
            value={projectName}
            onChange={(event) => {
              setProjectName(event.target.value);
              if (createdId) {
                setCreatedId("");
                setCreatedTitle("");
              }
            }}
            disabled={Boolean(busy) || Boolean(createdId)}
            maxLength={120}
            placeholder="We will infer a draft name from your description — you can edit it later."
            className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-violet-400 focus:ring-4 focus:ring-violet-100 disabled:bg-slate-50"
          />
        </div>
      </div>

      {busy === "analyzing" ? (
        <section
          role="status"
          aria-live="polite"
          className="animate-in rounded-2xl border border-violet-200/80 bg-gradient-to-r from-white via-violet-50/50 to-indigo-50/40 p-4 shadow-[0_6px_24px_rgba(76,66,140,0.08)] sm:p-5"
        >
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-600 to-indigo-500 text-white shadow-sm">
              <Loader2 size={18} className="animate-spin" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900">Understanding your idea…</p>
              <p className="mt-0.5 text-xs text-slate-600">
                Your request is safely saved. Extracting requirements and preparing 15 tailored questions.
              </p>
            </div>
            <span className="rounded-full bg-violet-100/80 px-2.5 py-1 text-[11px] font-semibold text-violet-700">
              Working
            </span>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-[11px] font-semibold">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-center text-emerald-700">
              1. Idea saved ✓
            </div>
            <div className="rounded-xl border border-violet-300 bg-white px-2.5 py-1.5 text-center text-violet-700 shadow-sm">
              2. Reading scope…
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-1.5 text-center text-slate-400">
              3. 15 questions
            </div>
          </div>
        </section>
      ) : (analyzeError || createdId) ? (
        <section
          role="alert"
          className="animate-in flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200/90 bg-white px-4 py-3.5 shadow-sm sm:px-5"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <AlertCircle
              size={18}
              className={analyzeError ? "mt-0.5 shrink-0 text-rose-500" : "mt-0.5 shrink-0 text-amber-500"}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">
                {analyzeError ? "Analysis paused — ready to retry" : "Idea saved — finish analyzing"}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                {analyzeError || "Your text is safe. Retry analysis to reuse this exact saved request."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={Boolean(busy)}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-full bg-violet-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-violet-700 disabled:opacity-60"
          >
            <Play size={14} aria-hidden="true" /> Retry analysis
          </button>
        </section>
      ) : null}

      <div className="rounded-2xl border border-slate-200 bg-white/80 p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-800">Try a sample request</h2>
          <span className="text-xs text-slate-400">Fills the text above — nothing is submitted until you click Analyze my idea.</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {SAMPLE_IDEAS.map((sample, index) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => pickSample(index)}
              disabled={Boolean(busy)}
              className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-violet-300 hover:bg-violet-50 hover:text-violet-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:opacity-50"
            >
              {sample.label}
            </button>
          ))}
        </div>
      </div>

      <p className="px-1 text-xs leading-relaxed text-slate-500">
        We never rewrite your original description. BriefReady reads the exact text you enter and links every extracted requirement back to the words that support it.
      </p>
    </StepScaffold>
  );
}
