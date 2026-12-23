"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Mic, Play, Sparkles } from "lucide-react";

const SAMPLE_REQUESTS: { label: string; text: string }[] = [
  {
    label: "E-commerce website",
    text: "I want to build an e-commerce website where customers can browse products, add items to a cart, check out with online payment, and track their orders. Admins should manage products, orders and shipping status.",
  },
  {
    label: "College management system",
    text: "Build a college management system. Students register, view attendance, exam results and timetable. Teachers upload attendance and course material. Admins manage users and courses. Parents can view their children's attendance. Send a notification when attendance falls below 75%. First release in 45 days.",
  },
  {
    label: "Food delivery application",
    text: "Build a food delivery application where customers order from restaurants, restaurants accept orders, and delivery partners pick up and deliver them. Admins manage restaurants and track orders. Payments are online.",
  },
  {
    label: "Project management platform",
    text: "Build a project management platform with projects, tasks, assignees, deadlines and progress dashboards. Team members update task status and managers approve completed work.",
  },
];

const JOURNEY: { title: string; detail: string; tab?: string }[] = [
  { title: "Describe your idea", detail: "Enter or speak your requirements in plain English." },
  { title: "Understand your requirements", detail: "Review confirmed, unclear and missing details." },
  { title: "Clarify and approve", detail: "Answer questions and approve the scope.", tab: "plan" },
  { title: "Generate SRS", detail: "Create your complete software specification.", tab: "srs" },
  { title: "Generate development prompts", detail: "Get seven detailed development groups.", tab: "prompts" },
  { title: "Build your application", detail: "Generate code and see the live preview.", tab: "builder" },
  { title: "Test and deliver", detail: "Verify, fix and export your application.", tab: "tests" },
];

export function GuidedHome({
  maxChars,
  loading,
  error,
  onSubmit,
  onVoice,
  onUnderstand,
  projectId,
}: {
  maxChars: number;
  loading: boolean;
  error: string;
  onSubmit: (text: string) => void;
  onVoice: () => void;
  onUnderstand: () => void;
  projectId?: string;
}) {
  const [draft, setDraft] = useState("");
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const tooLong = draft.length > maxChars;
  const canSubmit = draft.trim().length > 0 && !tooLong && !loading;

  return (
    <div className="thin-scroll flex-1 overflow-y-auto px-5 py-6 md:px-8">
      <div className="mx-auto max-w-[1080px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-indigo-600">
            <Sparkles size={11} /> Simple guided workflow
          </p>
        </div>

        <h1 className="mt-4 max-w-3xl text-[30px] font-bold leading-tight tracking-tight text-ink md:text-[36px]">
          Turn your idea into a complete, working application.
        </h1>
        <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-slate-500">
          Describe what you want to build. BriefReady understands your requirements, prepares the software documentation and helps generate, test and deliver your application.
        </p>

        <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_330px]">
          <div>
            <label htmlFor="guided-brief" className="text-[13px] font-semibold text-ink">What would you like to build?</label>
            <p className="text-[11px] text-slate-400">Describe your project in simple English.</p>
            <textarea
              id="guided-brief"
              ref={areaRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              rows={7}
              placeholder="I want to create an online shopping website with customer login, product listings and online payments…"
              className="mt-2 w-full resize-y rounded-xl border border-line bg-white px-3.5 py-3 text-[13px] leading-relaxed text-ink outline-none transition placeholder:text-slate-300 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50"
            />
            <div className="mt-1 flex items-center justify-between text-[10.5px]">
              <span className={tooLong ? "font-semibold text-rose-600" : "text-slate-400"}>
                {draft.length} / {maxChars}
              </span>
              {tooLong && <span className="text-rose-600">Shorten the text to the limit before analysing.</span>}
            </div>
            {error && <p role="alert" className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-[11px] text-rose-700">{error}</p>}
            <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={onVoice}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[12px] font-semibold text-slate-600 transition hover:bg-slate-50"
              >
                <Mic size={13} /> Voice input
              </button>
              <button
                type="button"
                disabled={!canSubmit}
                onClick={() => onSubmit(draft.trim())}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-2 text-[12px] font-semibold text-white shadow-sm transition hover:from-indigo-600 hover:to-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Play size={12} /> {loading ? "Analysing…" : "Analyze project"}
              </button>
            </div>

            <p className="mt-5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Sample requests</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {SAMPLE_REQUESTS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => {
                    setDraft(sample.text);
                    areaRef.current?.focus();
                  }}
                  className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>

          <aside className="h-fit rounded-2xl border border-line bg-white p-4 shadow-sm">
            <h2 className="text-[13px] font-bold text-ink">Your project journey</h2>
            <p className="text-[11px] text-slate-400">Seven clear steps from idea to delivery.</p>
            <ol className="mt-3 space-y-1">
              {JOURNEY.map((step, index) => {
                const number = String(index + 1).padStart(2, "0");
                const body = (
                  <>
                    <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold ${index === 0 ? "bg-indigo-600 text-white" : "bg-indigo-50 text-indigo-600"}`}>
                      {number}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[11.5px] font-semibold text-ink">{step.title}</span>
                      <span className="block text-[10.5px] leading-relaxed text-slate-400">{step.detail}</span>
                    </span>
                  </>
                );
                return (
                  <li key={step.title}>
                    {step.tab ? (
                      <Link
                        href={`/studio?tab=${step.tab}${projectId ? `&project=${projectId}` : ""}`}
                        className="flex gap-2 rounded-lg p-1.5 transition hover:bg-indigo-50/60"
                      >
                        {body}
                      </Link>
                    ) : index === 1 ? (
                      <button
                        type="button"
                        onClick={onUnderstand}
                        className="flex w-full gap-2 rounded-lg p-1.5 text-left transition hover:bg-indigo-50/60"
                      >
                        {body}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => areaRef.current?.focus()}
                        className="flex w-full gap-2 rounded-lg p-1.5 text-left transition hover:bg-slate-50"
                      >
                        {body}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          </aside>
        </div>
      </div>
    </div>
  );
}
