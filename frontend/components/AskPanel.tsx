"use client";

import { useState } from "react";
import { BookOpen, Lightbulb, MessageCircleQuestion, Send, AlertCircle } from "lucide-react";
import { api } from "@/lib/api";
import type { AskAnswer } from "@/lib/types";

const SUGGESTED = [
  "What are the biggest missing decisions?",
  "Which requirements are confirmed?",
  "Which requirements conflict?",
  "What should I ask the client?",
  "Summarize the entire project.",
];

export function AskPanel({
  requestId,
  hasAnalysis,
  onFeedback,
}: {
  requestId: string;
  hasAnalysis: boolean;
  onFeedback: (category: string, targetId: string, note: string) => void;
}) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const ask = async (text: string) => {
    if (!text.trim() || loading || !hasAnalysis) return;
    setLoading(true);
    setError("");
    try {
      setAnswer(await api.ask(requestId, text.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not answer from this project's context.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-indigo-700">
          <MessageCircleQuestion size={14} /> Ask BriefReady
        </div>
        <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
          Answers use only this request&apos;s saved analysis. Suggestions are labelled and never
          become client-approved scope.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {SUGGESTED.map((item) => (
          <button
            key={item}
            onClick={() => {
              setQuestion(item);
              void ask(item);
            }}
            className="rounded-lg border border-line bg-white px-2 py-1 text-[9.5px] text-slate-500 hover:border-indigo-200 hover:text-indigo-600"
          >
            {item}
          </button>
        ))}
      </div>

      {!hasAnalysis && (
        <p className="rounded-lg bg-amber-50 p-2 text-[10.5px] text-amber-700">
          Run the analysis first — answers come from saved findings, not from the raw draft.
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void ask(question);
        }}
        className="flex gap-1.5"
      >
        <input
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Ask about this project..."
          aria-label="Ask BriefReady question"
          className="h-8 min-w-0 flex-1 rounded-lg border border-line px-2.5 text-[11px] outline-none focus:border-indigo-300"
        />
        <button
          type="submit"
          disabled={loading || !question.trim() || !hasAnalysis}
          aria-label="Send question"
          className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white disabled:opacity-50"
        >
          {loading ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Send size={13} />}
        </button>
      </form>

      {error && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-[10.5px] text-rose-700">{error}</p>}

      {answer && (
        <div className="space-y-2.5 rounded-xl border border-line p-3">
          <div className="flex items-center gap-2">
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700">
              Grounded in this project
            </span>
            <span className="text-[9px] text-slate-400">topic: {answer.topic}</span>
          </div>
          <p className="whitespace-pre-line text-[11px] leading-relaxed text-slate-700">{answer.answer}</p>
          <AnswerGroup label="Facts" items={answer.facts} tone="bg-emerald-50 text-emerald-800" />
          <AnswerGroup label="Inferences" items={answer.inferences} tone="bg-sky-50 text-sky-800" />
          <AnswerGroup label="Recommendations (not client-approved)" items={answer.recommendations} tone="bg-amber-50 text-amber-800" />
          <AnswerGroup label="Still unanswered" items={answer.unanswered} tone="bg-slate-100 text-slate-600" />
          {answer.sources.length > 0 && (
            <div>
              <p className="mb-1 flex items-center gap-1 text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">
                <BookOpen size={10} /> Source references
              </p>
              <div className="space-y-1">
                {answer.sources.slice(0, 6).map((source, index) => (
                  <p key={`${source.quote}-${index}`} className="rounded bg-slate-50 px-2 py-1 text-[10px] italic text-slate-500">
                    “{source.quote}”
                  </p>
                ))}
              </div>
            </div>
          )}
          {answer.followups.length > 0 && (
            <div>
              <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Follow-up questions</p>
              <div className="flex flex-wrap gap-1.5">
                {answer.followups.map((item) => (
                  <button
                    key={item}
                    onClick={() => {
                      setQuestion(item);
                      void ask(item);
                    }}
                    className="rounded-md bg-slate-100 px-2 py-1 text-[9.5px] text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          )}
          <button
            onClick={() => onFeedback("answer_not_helpful", answer.topic, "Answer was not helpful")}
            className="flex items-center gap-1 text-[9.5px] text-slate-400 hover:text-rose-600"
          >
            <AlertCircle size={10} /> Report unhelpful answer
          </button>
        </div>
      )}
      {answer && answer.recommendations.length > 0 && (
        <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 p-2 text-[10px] leading-relaxed text-amber-700">
          <Lightbulb size={12} className="mt-0.5 shrink-0" /> Recommendations above are labelled ideas, not client requirements.
        </p>
      )}
    </div>
  );
}

function AnswerGroup({ label, items, tone }: { label: string; items: string[]; tone: string }) {
  if (!items || items.length === 0) return null;
  return (
    <div>
      <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <div className="space-y-1">
        {items.map((item, index) => (
          <p key={`${item}-${index}`} className={`rounded px-2 py-1 text-[10px] leading-relaxed ${tone}`}>{item}</p>
        ))}
      </div>
    </div>
  );
}
