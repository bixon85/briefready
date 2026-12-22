"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  CircleHelp,
  FileText,
  ListChecks,
  Loader2,
  Mic,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Analysis, RequestRecord } from "@/lib/types";

export type ChatOpenTarget = "requirements" | "evidence" | "risks" | "questions" | "brief";

type VoiceStatus = "idle" | "listening" | "stopped" | "error";

type SpeechResultAlternative = { transcript: string; confidence?: number };
type SpeechResult = ArrayLike<SpeechResultAlternative> & { isFinal: boolean };
type SpeechResultEvent = { resultIndex?: number; results: ArrayLike<SpeechResult> };
type SpeechErrorEvent = { error?: string; message?: string };

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: SpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  kind: "text" | "analysis" | "error";
  text: string;
  createdAt: string;
  requestId?: string;
  requestTitle?: string;
  analysis?: Analysis;
  retryable?: boolean;
};

type PendingSend = {
  text: string;
  title: string;
  requestId?: string;
};

const MAX_INPUT_CHARS = 8000;

function getSpeechConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const candidate = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return candidate.SpeechRecognition || candidate.webkitSpeechRecognition || null;
}

function formatTimer(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function makeTitle(text: string): string {
  const words = text.trim().split(/\s+/).slice(0, 8).join(" ");
  return (words || "Untitled request").slice(0, 80);
}

function speechErrorMessage(error?: string): string {
  switch (error) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission was denied. Allow microphone access in your browser or type your request instead.";
    case "no-speech":
      return "No speech was detected. Try again, or type your request instead.";
    case "audio-capture":
      return "No microphone was found. Connect a microphone or type your request instead.";
    case "network":
      return "Speech recognition lost its network connection. Check your connection and try again, or type your request instead.";
    case "language-not-supported":
      return "Speech recognition does not support English in this browser. Type your request instead.";
    case "aborted":
      return "Voice input stopped. You can edit the transcript or type your request.";
    default:
      return "Speech recognition hit an error. Try again, or type your request instead.";
  }
}

function errorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : "Could not analyse the request.";
  try {
    const parsed = JSON.parse(raw) as { detail?: unknown };
    if (typeof parsed.detail === "string") return parsed.detail;
    if (Array.isArray(parsed.detail) && parsed.detail.length > 0) {
      const first = parsed.detail[0] as { msg?: string };
      if (first?.msg) return first.msg;
    }
  } catch {
    // Plain text error from the API; use as-is.
  }
  return raw || "Could not analyse the request.";
}

export function VoiceChat({
  onRequestCreated,
  onAnalysisSaved,
  onOpenRequest,
}: {
  onRequestCreated?: (record: RequestRecord) => void;
  onAnalysisSaved?: (requestId: string) => void | Promise<void>;
  onOpenRequest: (requestId: string, target: ChatOpenTarget) => void | Promise<void>;
}) {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [composerError, setComposerError] = useState("");
  const [supported, setSupported] = useState<boolean | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("idle");
  const [voiceError, setVoiceError] = useState("");
  const [elapsed, setElapsed] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseTextRef = useRef("");
  const finalTextRef = useRef("");
  const interimTextRef = useRef("");
  const sendingRef = useRef(false);
  const pendingRef = useRef<PendingSend | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSupported(Boolean(getSpeechConstructor()));
    return () => {
      const active = recognitionRef.current;
      recognitionRef.current = null;
      if (active) {
        try {
          active.abort();
        } catch {
          // Recognition may already be stopped.
        }
      }
    };
  }, []);

  useEffect(() => {
    if (voiceStatus !== "listening") return;
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [voiceStatus]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  const stopListening = useCallback((nextStatus: VoiceStatus = "stopped") => {
    const active = recognitionRef.current;
    recognitionRef.current = null;
    // Keep whatever was transcribed so far, including an in-flight interim result.
    const committed = `${baseTextRef.current}${finalTextRef.current}${interimTextRef.current}`.replace(/\s+/g, " ").trim();
    if (committed) setInput(committed);
    if (active) {
      try {
        active.stop();
      } catch {
        try {
          active.abort();
        } catch {
          // Already stopped.
        }
      }
    }
    setVoiceStatus(nextStatus);
  }, []);

  const startListening = useCallback(() => {
    if (sendingRef.current) return;
    const Recognition = getSpeechConstructor();
    if (!Recognition) {
      setSupported(false);
      setVoiceStatus("error");
      setVoiceError("Voice input isn't supported in this browser. Type your project request instead.");
      return;
    }
    const previous = recognitionRef.current;
    recognitionRef.current = null;
    if (previous) {
      try {
        previous.abort();
      } catch {
        // Ignore cleanup failures.
      }
    }

    const recognition = new Recognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    baseTextRef.current = input.trim() ? `${input.trim()} ` : "";
    finalTextRef.current = "";
    interimTextRef.current = "";
    setComposerError("");
    setVoiceError("");
    setElapsed(0);

    recognition.onstart = () => {
      if (recognitionRef.current === recognition) setVoiceStatus("listening");
    };
    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition) return;
      let finalText = finalTextRef.current;
      let interimText = "";
      const startIndex = event.resultIndex ?? 0;
      for (let index = startIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result[0]?.transcript ?? "";
        if (result.isFinal) {
          finalText += transcript.endsWith(" ") ? transcript : `${transcript} `;
        } else {
          interimText += transcript;
        }
      }
      finalTextRef.current = finalText;
      interimTextRef.current = interimText;
      const live = `${baseTextRef.current}${finalText}${interimText}`.replace(/\s+/g, " ");
      setInput(live.replace(/^\s+/, ""));
    };
    recognition.onerror = (event) => {
      if (recognitionRef.current !== recognition) return;
      const message = speechErrorMessage(event.error);
      recognitionRef.current = null;
      // Preserve any partial transcript so the user does not lose their words.
      const partial = `${baseTextRef.current}${finalTextRef.current}${interimTextRef.current}`.replace(/\s+/g, " ").trim();
      if (partial) setInput(partial);
      setVoiceStatus("error");
      setVoiceError(message);
      try {
        recognition.abort();
      } catch {
        // Ignore abort failures after an error.
      }
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      const committed = `${baseTextRef.current}${finalTextRef.current}${interimTextRef.current}`.replace(/\s+/g, " ").trim();
      if (committed) setInput(committed);
      setVoiceStatus("stopped");
    };

    recognitionRef.current = recognition;
    setVoiceStatus("listening");
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setVoiceStatus("error");
      setVoiceError("Voice recognition could not start. Please try again or type your request.");
    }
  }, [input]);

  const toggleListening = useCallback(() => {
    if (voiceStatus === "listening") {
      stopListening("stopped");
    } else {
      startListening();
    }
  }, [startListening, stopListening, voiceStatus]);

  const submitRequest = useCallback(
    async (rawText: string, options?: { retry?: boolean; title?: string; requestId?: string }) => {
      if (sendingRef.current) return;
      const text = rawText.trim();
      if (!text) {
        setComposerError("Type or speak a project request first.");
        return;
      }
      if (text.length > MAX_INPUT_CHARS) {
        setComposerError(`Input is too long (${text.length}/${MAX_INPUT_CHARS} characters).`);
        return;
      }
      if (voiceStatus === "listening") stopListening("idle");

      sendingRef.current = true;
      setSending(true);
      setComposerError("");
      const title = options?.title || makeTitle(text);

      if (!options?.retry) {
        const userMessage: ChatMessage = {
          id: `user_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          role: "user",
          kind: "text",
          text,
          createdAt: new Date().toISOString(),
        };
        setMessages((current) => [...current, userMessage]);
      } else {
        setMessages((current) => current.filter((message) => !(message.kind === "error" && message.retryable)));
      }

      let requestId = options?.requestId || pendingRef.current?.requestId;
      try {
        if (!requestId) {
          const created = await api.createRequest({ text, title, client_name: "" });
          requestId = created.id;
          onRequestCreated?.(created);
        }
        const result = await api.analyze(requestId);
        // Read back the saved analysis so the assistant reply reflects persisted data.
        const saved = await api.getAnalysis(requestId).catch(() => result);
        const analysis = saved || result;
        await onAnalysisSaved?.(requestId);

        const assistantMessage: ChatMessage = {
          id: `assistant_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          role: "assistant",
          kind: "analysis",
          text: analysis.summary?.headline || "Analysis complete.",
          createdAt: new Date().toISOString(),
          requestId,
          requestTitle: title,
          analysis,
        };
        setMessages((current) => [...current, assistantMessage]);
        pendingRef.current = null;
        setInput("");
        setVoiceStatus("idle");
        setVoiceError("");
      } catch (err) {
        const message = errorText(err);
        pendingRef.current = { text, title, requestId };
        const errorMessage: ChatMessage = {
          id: `error_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          role: "assistant",
          kind: "error",
          text: message,
          createdAt: new Date().toISOString(),
          retryable: true,
        };
        setMessages((current) => [...current, errorMessage]);
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
    },
    [onAnalysisSaved, onRequestCreated, stopListening, voiceStatus]
  );

  const handleSend = useCallback(() => {
    if (sendingRef.current) return;
    if (voiceStatus === "listening") stopListening("idle");
    void submitRequest(input);
  }, [input, stopListening, submitRequest, voiceStatus]);

  const handleRetry = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    void submitRequest(pending.text, { retry: true, title: pending.title, requestId: pending.requestId });
  }, [submitRequest]);

  const listening = voiceStatus === "listening";
  const remaining = MAX_INPUT_CHARS - input.length;

  return (
    <section
      data-testid="voice-chat"
      aria-label="Request assistant"
      className="rounded-2xl border border-line bg-gradient-to-br from-white to-indigo-50/40 p-4 shadow-card sm:p-5"
    >
      <div className="mb-3 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm">
          <Sparkles size={17} />
        </span>
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold tracking-tight text-ink">Request assistant</h2>
          <p className="text-[11.5px] leading-relaxed text-slate-500">
            Speak or type a project request. BriefReady saves it, runs the full analysis pipeline, and replies with
            findings from the saved analysis.
          </p>
        </div>
      </div>

      <div
        data-testid="chat-messages"
        className="thin-scroll mb-3 max-h-[320px] space-y-3 overflow-y-auto rounded-xl border border-line bg-white/80 p-3"
      >
        {messages.length === 0 && !sending && (
          <div className="py-3 text-center">
            <p className="text-[12px] font-medium text-slate-500">Start by describing the project your client wants.</p>
            <p className="mt-1 text-[11px] text-slate-400">
              For example: “Build a portfolio website with a gallery and contact form. Launch on 15 March 2027.”
            </p>
          </div>
        )}

        {messages.map((message) => {
          if (message.role === "user") {
            return (
              <div key={message.id} data-testid="chat-user-message" className="flex justify-end">
                <div className="max-w-[88%] rounded-2xl rounded-br-md bg-indigo-600 px-3.5 py-2 text-[12px] leading-relaxed text-white shadow-sm">
                  <p className="whitespace-pre-wrap break-words">{message.text}</p>
                </div>
              </div>
            );
          }
          if (message.kind === "error") {
            return (
              <div key={message.id} data-testid="chat-error-message" className="flex justify-start">
                <div className="max-w-[92%] rounded-2xl rounded-bl-md border border-rose-100 bg-rose-50 px-3.5 py-2.5 text-[12px] leading-relaxed text-rose-700">
                  <div className="flex items-start gap-2">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-semibold">Analysis failed</p>
                      <p className="mt-0.5 break-words">{message.text}</p>
                      {message.retryable && (
                        <button
                          type="button"
                          data-testid="chat-retry-button"
                          onClick={handleRetry}
                          disabled={sending}
                          className="mt-2 inline-flex h-7 items-center gap-1.5 rounded-lg bg-white px-2.5 text-[11px] font-semibold text-rose-700 shadow-sm transition hover:bg-rose-100 disabled:opacity-60"
                        >
                          <RotateCcw size={12} /> Retry analysis
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          }
          const analysis = message.analysis;
          if (!analysis) return null;
          const summary = analysis.summary;
          const confirmed = analysis.requirements.filter((item) => item.status === "confirmed");
          const topFindings = analysis.findings.slice(0, 3);
          const topQuestions = [...analysis.questions]
            .sort((a, b) => a.priority_num - b.priority_num)
            .slice(0, 3);
          return (
            <div key={message.id} data-testid="chat-assistant-message" className="flex justify-start">
              <div className="w-full max-w-[96%] rounded-2xl rounded-bl-md border border-line bg-white px-3.5 py-3 text-[12px] leading-relaxed text-slate-600 shadow-sm">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                    <Sparkles size={13} />
                  </span>
                  <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-ink">
                    Analysis saved for “{message.requestTitle || "your request"}”
                  </p>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-semibold ${
                      analysis.quality_report?.passed
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    {analysis.quality_report?.passed ? "Quality gate passed" : "Needs review"}
                  </span>
                </div>

                <p className="mt-2 text-[12px] text-slate-600">{summary.headline}</p>
                <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                    <p className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Requirements</p>
                    <p className="text-[13px] font-bold text-ink">{summary.requirement_count}</p>
                    <p className="text-[9.5px] text-slate-400">{summary.confirmed_count} confirmed</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                    <p className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Need clarity</p>
                    <p className="text-[13px] font-bold text-ink">{summary.unclear_count}</p>
                    <p className="text-[9.5px] text-slate-400">{summary.missing_count} missing decisions</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                    <p className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Findings</p>
                    <p className="text-[13px] font-bold text-ink">{summary.finding_count}</p>
                    <p className="text-[9.5px] text-slate-400">risks raised</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                    <p className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Questions</p>
                    <p className="text-[13px] font-bold text-ink">{summary.question_count}</p>
                    <p className="text-[9.5px] text-slate-400">to clarify</p>
                  </div>
                </div>

                {confirmed.length > 0 && (
                  <div className="mt-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Evidence-confirmed scope
                    </p>
                    <ul className="mt-1 space-y-0.5">
                      {confirmed.slice(0, 3).map((item) => (
                        <li key={item.id} className="flex items-start gap-1.5 text-[11.5px]">
                          <CheckCircle2 size={12} className="mt-0.5 shrink-0 text-emerald-500" />
                          <span className="min-w-0 break-words">{item.statement}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {topFindings.length > 0 && (
                  <div className="mt-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Top risks</p>
                    <ul className="mt-1 space-y-0.5">
                      {topFindings.map((finding) => (
                        <li key={finding.id} className="flex items-start gap-1.5 text-[11.5px]">
                          <ShieldAlert
                            size={12}
                            className={`mt-0.5 shrink-0 ${
                              finding.severity === "high" ? "text-rose-500" : "text-amber-500"
                            }`}
                          />
                          <span className="min-w-0 break-words">{finding.issue}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {topQuestions.length > 0 && (
                  <div className="mt-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Clarification questions to review
                    </p>
                    <ul className="mt-1 space-y-0.5">
                      {topQuestions.map((question) => (
                        <li key={question.id} className="flex items-start gap-1.5 text-[11.5px]">
                          <CircleHelp size={12} className="mt-0.5 shrink-0 text-indigo-400" />
                          <span className="min-w-0 break-words">{question.text}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <p className="mt-2 text-[10px] text-slate-400">
                  Saved analysis {analysis.id.slice(0, 8)} · {analysis.engine} ·{" "}
                  {analysis.quality_report
                    ? `${analysis.quality_report.checks_passed}/${analysis.quality_report.checks_total} quality checks`
                    : "quality report unavailable"}
                </p>

                <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-line pt-2.5">
                  {(
                    [
                      ["requirements", "View requirements", ListChecks],
                      ["evidence", "View evidence", BookOpen],
                      ["risks", "View risks", ShieldAlert],
                      ["questions", "Review clarification questions", CircleHelp],
                      ["brief", "Open project brief", FileText],
                    ] as const
                  ).map(([target, label, Icon]) => (
                    <button
                      key={target}
                      type="button"
                      data-testid={`chat-action-${target}`}
                      onClick={() => {
                        if (message.requestId) void onOpenRequest(message.requestId, target);
                      }}
                      className="flex h-7 items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 text-[10.5px] font-semibold text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <Icon size={12} /> {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          );
        })}

        {sending && (
          <div data-testid="chat-loading" className="flex justify-start">
            <div className="flex items-center gap-2 rounded-2xl rounded-bl-md border border-line bg-white px-3.5 py-2.5 text-[12px] text-slate-500 shadow-sm">
              <Loader2 size={14} className="animate-spin text-indigo-500" />
              Saving your request and running the analysis pipeline...
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="rounded-2xl border border-line bg-white p-2 shadow-sm focus-within:border-indigo-300 focus-within:ring-2 focus-within:ring-indigo-50">
        <div className="flex items-end gap-2">
          <textarea
            data-testid="chat-input"
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              if (composerError) setComposerError("");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                handleSend();
              }
            }}
            readOnly={listening}
            rows={2}
            maxLength={MAX_INPUT_CHARS + 200}
            aria-label="Type your project request"
            placeholder="Type your project request..."
            className="thin-scroll min-h-[42px] min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-[12.5px] leading-relaxed text-ink outline-none placeholder:text-slate-400"
          />
          <button
            type="button"
            data-testid="mic-button"
            onClick={toggleListening}
            disabled={supported === false || sending || supported === null}
            aria-label={listening ? "Stop voice input" : "Start voice input"}
            title={
              supported === false
                ? "Voice input is not supported in this browser"
                : listening
                  ? "Stop voice input"
                  : "Speak your project request"
            }
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
              listening
                ? "border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100"
                : "border-line bg-slate-50 text-slate-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            }`}
          >
            {listening ? <Square size={15} /> : <Mic size={16} />}
          </button>
          <button
            type="button"
            data-testid="send-button"
            onClick={handleSend}
            disabled={sending || !input.trim() || input.length > MAX_INPUT_CHARS}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-3.5 text-[12px] font-semibold text-white shadow-sm transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={13} />}
            <span>Send</span>
          </button>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 px-1.5">
          <div
            data-testid="voice-status"
            role="status"
            aria-live="polite"
            className="flex min-w-0 items-center gap-1.5 text-[10.5px]"
          >
            {supported === false ? (
              <span className="text-slate-400">
                Voice input isn&apos;t supported in this browser. Type your project request instead.
              </span>
            ) : listening ? (
              <>
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-500" />
                </span>
                <span className="font-semibold text-rose-600">Listening... Speak your project requirements.</span>
                <span data-testid="voice-timer" className="font-mono text-[10.5px] text-slate-500">
                  {formatTimer(elapsed)}
                </span>
              </>
            ) : voiceStatus === "stopped" ? (
              <span className="text-emerald-600">Transcript stopped. Review or edit it, then send.</span>
            ) : voiceStatus === "error" ? (
              <span data-testid="voice-error" className="text-rose-600">
                {voiceError || "Speech recognition hit an error. Try again or type instead."}
              </span>
            ) : supported === null ? (
              <span className="text-slate-400">Checking microphone support...</span>
            ) : (
              <span className="text-slate-500">Speak your project request</span>
            )}
          </div>
          <span className={`shrink-0 text-[10px] ${remaining < 0 ? "text-rose-600" : "text-slate-400"}`}>
            {input.length} / {MAX_INPUT_CHARS}
          </span>
        </div>
      </div>

      {composerError && (
        <p role="alert" className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
          {composerError}
        </p>
      )}

      <p className="mt-2 px-1 text-[10px] leading-relaxed text-slate-400">
        Voice is transcribed in your browser with the Web Speech API. BriefReady does not record or store raw audio.
        Nothing is sent until you press Send. Press Enter to send, Shift+Enter for a new line.
      </p>
    </section>
  );
}
