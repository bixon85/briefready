"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  ClipboardCopy,
  History,
  Loader2,
  RotateCcw,
  SkipForward,
} from "lucide-react";
import { api } from "@/lib/api";
import { studioApi } from "@/lib/studio-api";
import type { Analysis, MeResponse, Question } from "@/lib/types";
import { cn, copyToClipboard, humanize } from "../helpers";
import { Badge, EmptyState, GuidedFooter, LoadingCard, Notice, StepScaffold, PRIMARY_BTN, QUIET_BTN, SECONDARY_BTN } from "../ui";

const NOT_SURE = "__NOT_SURE__";
const OTHER = "__OTHER__";

interface Option {
  value: string;
  label: string;
  hint?: string;
}

interface QueueEntry {
  key: string;
  source: "analysis" | "plan";
  id: string;
  text: string;
  question?: Question;
  persistedAnswer: string;
  deferred: boolean;
  priority: string;
  reason?: string;
  options: Option[];
  multi: boolean;
  retired?: boolean;
  batch?: number;
  position?: number;
  required?: boolean;
  originSource?: string;
}

interface QuestionDraft {
  selected: string[];
  otherText: string;
}

const PRIORITY_ORDER: Record<string, number> = {
  blocking: 0,
  high: 0,
  must: 0,
  p0: 0,
  planning: 1,
  medium: 1,
  should: 1,
  refinement: 2,
  low: 2,
  could: 2,
};

function isDeferredAnswer(value: string): boolean {
  const normalized = String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return new Set([
    "decide later", "decide this later", "tbd", "tbc", "to be decided", "to be confirmed",
    "not decided", "not yet decided", "undecided", "pending", "pending decision", "needs decision",
    "open", "later", "not sure", "not sure yet", "i am not sure yet", "unknown",
  ]).has(normalized) || normalized.startsWith("decide later") || normalized.startsWith("decide it later");
}

function norm(value: string): string {
  return String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
}

function uniq(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const clean = String(value || "").trim();
    const key = norm(clean);
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function whyWeAsk(text: string, category?: string): string {
  const lower = `${text} ${category || ""}`.toLowerCase();
  if (/audience|target user|persona|who will use|user classes|user roles/.test(lower)) return "This helps us define who needs access and which screens to build.";
  if (/capabilit|scope|features|modules|functionality/.test(lower)) return "This helps us separate confirmed scope from optional features.";
  if (/organi[sz]er|permission|roles/.test(lower)) return "This helps us define what each person can see and do.";
  if (/registration|attendee|sign.?up|participant/.test(lower)) return "This helps us capture the right information and build the right forms.";
  if (/capacity|waitlist|limit/.test(lower)) return "This helps us define booking rules and avoid surprises at launch.";
  if (/notification|channel|trigger|reminder|email|alert/.test(lower)) return "This helps us define which messages are sent, when, and to whom.";
  if (/date|time|venue|recurrence|deadline|timeline|schedule/.test(lower)) return "This helps us define scheduling rules and delivery deadlines.";
  if (/payment|checkout|refund|pricing|billing/.test(lower)) return "This helps us specify checkout and payment handling accurately.";
  if (/login|auth|security|access control|password/.test(lower)) return "This helps us define access rules and screens.";
  if (/browser|device|hosting|platform|performance|scale/.test(lower)) return "This helps us choose realistic delivery constraints for the first release.";
  if (/delivery|shipping/.test(lower)) return "This helps us clarify fulfilment details that affect checkout and orders.";
  return "This helps resolve an open decision before the specification is written.";
}

function domainKey(analysis: Analysis | null): "ecommerce" | "college" | "food" | "event" | "finance" | "generic" {
  const haystack = norm([
    analysis?.project_overview?.primary_domain,
    analysis?.project_overview?.project_type,
    analysis?.project_overview?.title,
    analysis?.project_overview?.purpose,
    ...(analysis?.requirements || []).slice(0, 12).map((r) => `${r.label || ""} ${r.statement || ""}`),
  ].join(" "));
  if (/e-?commerce|online shop|shopping|store|cart|checkout/.test(haystack)) return "ecommerce";
  if (/college|school|university|student|teacher|course|exam/.test(haystack)) return "college";
  if (/food|restaurant|delivery partner|menu/.test(haystack)) return "food";
  if (/event|ticket|attendee|conference|fest/.test(haystack)) return "event";
  if (/finance|budget|expense|income|personal accounting/.test(haystack)) return "finance";
  return "generic";
}

function domainAudience(domain: string): string[] {
  switch (domain) {
    case "ecommerce": return ["Customers", "Store administrators", "Delivery staff"];
    case "college": return ["Students", "Teachers", "Administrators", "Parents"];
    case "food": return ["Customers", "Restaurants", "Delivery partners", "Administrators"];
    case "event": return ["Attendees", "Organisers", "Administrators"];
    case "finance": return ["Individual users", "Administrators"];
    default: return ["End users", "Administrators"];
  }
}

function domainCapabilities(domain: string): string[] {
  switch (domain) {
    case "ecommerce": return ["Browse products and search categories", "Cart and online checkout", "Customer accounts and order tracking", "Admin product and order management"];
    case "college": return ["Attendance and timetable", "Exams and results", "Course materials", "Notifications and reports"];
    case "food": return ["Browse restaurants and menus", "Place and pay for orders", "Restaurant order acceptance", "Delivery partner updates and admin tracking"];
    case "event": return ["Create and publish events", "Event registration and tickets", "Attendance tracking and check-in", "Feedback collection after events"];
    case "finance": return ["Record income and expenses", "Monthly budgets by category", "Spending charts and insights", "Export monthly summaries"];
    default: return ["Core features listed in my request", "User accounts and access", "Admin dashboard and reports", "Notifications"];
  }
}

function optionValuesFromQuestion(
  text: string,
  analysis: Analysis | null,
  backendOptions: string[] | undefined,
  domain: string,
  preferBackend = false,
): { values: string[]; multi: boolean } {
  const lower = norm(text);
  const roles = uniq([
    ...((analysis?.project_overview?.roles || []) as string[]),
    ...((analysis?.roles || []).map((role) => role?.name || "").filter(Boolean) as string[]),
  ]);
  const confirmed = (analysis?.requirements || []).filter((req) => req.status === "confirmed" && !req.conflict_flag && !req.exclusion && req.type !== "exclusion");
  const cleanBackend = (backendOptions || []).filter((option) => !isDeferredAnswer(option));
  const backendIsGenericYesNo = cleanBackend.length > 0 && cleanBackend.every((option) => /^(yes|no)$/i.test(option.trim()));
  // Real backend choices always win over local fallbacks; a generic Yes/No
  // fallback is only used by the explicit yes/no branch below.
  const backendChoices = cleanBackend.length > 1 && !backendIsGenericYesNo ? cleanBackend : [];

  // Single-shot Gemini questions return domain-tailored options directly —
  // always surface them verbatim instead of replacing with generic heuristics.
  if (preferBackend && backendChoices.length >= 2) {
    return { values: uniq(backendChoices).slice(0, 6), multi: false };
  }

  const addGeneric = (values: string[], multi = false) => ({ values, multi });
  const withBackend = (fallback: string[], multi = false) => addGeneric(backendChoices.length ? backendChoices : fallback, multi);

  if (/audience|target user|persona|who will use|user classes/.test(lower)) {
    const base = domainAudience(domain);
    const merged = uniq([...(roles.length ? roles : []), ...base]);
    return addGeneric(merged.slice(0, 5));
  }
  if (/capabilit|features in scope|modules|functionality|event-management capabilities|what should .* include/.test(lower)) {
    return addGeneric(uniq(domainCapabilities(domain)), true);
  }
  if (/permission|organi[sz]er roles|what can each role|roles and responsibilities/.test(lower)) {
    const useRoles = roles.length ? roles : domainAudience(domain).slice(0, 3);
    const values = useRoles.slice(0, 4).map((role, index) => {
      if (index === 0) return `${role} manage their own work and data`;
      if (/admin/i.test(role)) return `${role} manage users, content and reports`;
      return `${role} view and act on what they need`;
    });
    return addGeneric(uniq(values));
  }
  if (/what should .*admin.*manage|admin.*(?:able|need) to manage/.test(lower)) {
    return withBackend(["Manage products and content", "Manage products, orders and customer records", "Manage everything including users and settings"]);
  }
  if (/registration|attendee information|sign.?up|participant/.test(lower)) {
    return addGeneric(["Name and email", "Name, email and phone number", "Name, email, phone and organisation", "Name and email, with an optional phone number"]);
  }
  if (/capacity|waitlist|limit/.test(lower)) {
    return addGeneric(["Set capacity with a waitlist", "Set capacity, no waitlist", "No capacity limit"]);
  }
  if (/notification|channel|trigger|reminder|alert/.test(lower)) {
    return addGeneric(["Email confirmation only", "Email confirmation and reminders", "Email and in-app notifications", "Email, reminders and admin alerts"]);
  }
  // Delivery timeline wording ("quickly", "launch date", "deadline") must not
  // be swallowed by the event-scheduling branch below. Ask for the launch
  // date or a measurable speed target instead of event-format choices.
  if (/\b(?:quickly|speed target|launch date|launch timeline|deadline|go[- ]live|time to market|how soon|how fast|delivery timeline)\b/.test(lower)) {
    return withBackend(["Set a launch date/deadline", "Define a measurable speed target", "Both a date and speed target"]);
  }
  // Vague design wording ("modern", "attractive", "professional") needs
  // visual references or style guidelines - not a list of already-confirmed
  // feature names.
  if (/\b(?:modern|design|visual|style|brand|reference|guideline|attractive|beautiful|premium|look\s+and\s+feel|theme|aesthetic)\b/.test(lower)) {
    return withBackend(["Reference sites or moodboard", "Brand/style guidelines", "Clean, minimal visual style"]);
  }
  if (/\b(?:venue|recurrence|recurring|schedule|one-off|event date|date and time|date, time|time and venue)\b/.test(lower) || (domain === "event" && /date|time/.test(lower))) {
    return addGeneric(["One-off events with date, time and venue", "Recurring events with schedules", "Both one-off and recurring events"]);
  }
  if (/payment provider or methods|payment methods|currencies|currency|checkout/.test(lower)) {
    return withBackend(["INR with UPI and cards", "INR and USD with UPI, cards and netbanking", "Multiple currencies with wallets"]);
  }
  if (/payment\s+(?:provider|gateway)s?\b/.test(lower) && !/method|currenc/.test(lower)) {
    return withBackend(["Razorpay", "Stripe", "PayPal", "Cash on delivery"]);
  }
  if (/refund|failed-payment/.test(lower)) {
    return withBackend(["Standard refund within 7 days", "No refunds"]);
  }
  if (/delivery|shipping/.test(lower)) {
    return withBackend(["Flat-rate shipping", "Free shipping", "Weight or location based"]);
  }
  if (/security|access control|login|auth/.test(lower)) {
    return withBackend(["Email and password login", "Email and password login with role-based access", "No login for the first release"]);
  }
  if (/performance|latency|scale/.test(lower)) {
    return withBackend(["Fast demo scale (< 100 users)", "Production scale (specify)"]);
  }
  if (/business rules|approval polic/.test(lower)) {
    return withBackend(["Admin approves all changes", "No approval workflow"]);
  }
  if (/primary outcome|what is the primary|main goal/.test(lower)) {
    return addGeneric(["Deliver the confirmed features in my request to its intended users", "Launch a simple first version quickly", "Replace an existing manual process"]);
  }
  if (backendChoices.length) return addGeneric(backendChoices);
  if (/^(is|are|do|does|did|should|will|would|can|could|has|have|was|were)\b/.test(lower) || backendIsGenericYesNo) {
    return addGeneric(["Yes", "No"]);
  }
  const featureFallback = confirmed.slice(0, 4).map((req) => req.label || req.statement || req.text).filter(Boolean);
  if (featureFallback.length && /\b(?:features?|requirements?|modules?|scope|pages?|include|deliverables?)\b/.test(lower)) {
    return addGeneric(uniq([...featureFallback, "All confirmed items in my request"]).slice(0, 5));
  }
  return addGeneric(["Follow the details already in my request", "Keep it simple for the first release", "Add this as a later enhancement"]);
}

function buildOptions(
  text: string,
  analysis: Analysis | null,
  backendOptions: string[] | undefined,
  domain: string,
  preferBackend = false,
): { options: Option[]; multi: boolean } {
  const base = optionValuesFromQuestion(text, analysis, backendOptions, domain, preferBackend);
  const options: Option[] = base.values.map((value) => ({ value, label: value }));
  options.push({ value: OTHER, label: "Other", hint: "Type your own answer" });
  options.push({ value: NOT_SURE, label: "I am not sure yet", hint: "Keep this decision open for now" });
  return { options, multi: base.multi };
}

function draftFromAnswer(entry: QueueEntry): QuestionDraft {
  const raw = String(entry.persistedAnswer || "").trim();
  if (!raw) return { selected: [], otherText: "" };
  if (entry.deferred || isDeferredAnswer(raw)) return { selected: [NOT_SURE], otherText: "" };
  const normalOptions = entry.options.filter((option) => option.value !== OTHER && option.value !== NOT_SURE).map((option) => option.value);
  if (normalOptions.includes(raw)) return { selected: [raw], otherText: "" };
  if (entry.multi) {
    const parts = raw.split(/\s*;\s*/).map((part) => part.trim()).filter(Boolean);
    if (parts.length && parts.every((part) => normalOptions.includes(part))) return { selected: parts, otherText: "" };
  }
  return { selected: [OTHER], otherText: raw };
}

function draftValue(entry: QueueEntry, draft: QuestionDraft): string {
  if (draft.selected.includes(NOT_SURE)) return "Decide later";
  const values: string[] = [];
  for (const selected of draft.selected) {
    if (selected === OTHER) {
      const custom = draft.otherText.trim();
      if (custom) values.push(custom);
    } else {
      values.push(selected);
    }
  }
  return entry.multi ? values.join("; ") : values[0] || "";
}

function displayAnswer(entry: QueueEntry): string {
  if (entry.deferred || isDeferredAnswer(entry.persistedAnswer)) return "I am not sure yet";
  return entry.persistedAnswer || "";
}

function planAnswerFor(answers: any[], questionId: string, text: string): any | null {
  const byId = [...answers].reverse().find((answer) => answer.question_id === questionId);
  if (byId) return byId;
  return null;
}

function isLlmOrigin(source?: string): boolean {
  const s = norm(source || "");
  return s === "llm" || s.includes("gemini") || s.includes("openai") || s.includes("anthropic");
}

function buildQueue(
  analysis: Analysis | null,
  session: any | null,
  domain: string,
): {
  active: QueueEntry[];
  history: QueueEntry[];
  retiredCount: number;
  isQuestionLoop: boolean;
  requiredCount: number;
  requiredAnsweredCount: number;
  totalCount: number;
  answeredCount: number;
  batches: Array<{ batch: number; label: string; required: boolean; total: number; answered: number }>;
} {
  const loop = analysis?.question_loop;
  const loopQuestions = Array.isArray(loop?.questions) ? loop!.questions! : [];
  const planAnswers: any[] = session?.answers || [];
  const planQuestions: any[] = session?.open_questions || [];

  // Prefer the parent backend's single-shot 15-question Gemini set (5 per batch:
  // Q1–Q5 required, Q6–Q10 optional, Q11–Q15 optional) so we never loop or show
  // duplicate seeded Plan Mode questions.
  if (loopQuestions.length > 0) {
    const batchSize = loop?.batch_size || 5;
    const requiredCount = Math.min(loopQuestions.length, loop?.required_count ?? 5);
    const ordered = [...loopQuestions]
      .map((q, idx) => ({ q, idx }))
      .sort((a, b) => (a.q.position ?? a.idx + 1) - (b.q.position ?? b.idx + 1));

    const analysisById = new Map((analysis?.questions || []).map((q) => [q.id, q]));
    const active: QueueEntry[] = [];
    const history: QueueEntry[] = [];
    let requiredAnsweredCount = 0;
    const batchStats = new Map<number, { total: number; answered: number; required: boolean }>();

    for (const { q, idx } of ordered) {
      const merged = { ...(analysisById.get(q.id) || {}), ...q };
      const position = merged.position ?? idx + 1;
      const batch = merged.batch ?? Math.floor(idx / batchSize) + 1;
      const required = typeof merged.required === "boolean" ? merged.required : idx < requiredCount;
      const planAnswer = planAnswerFor(planAnswers, merged.id, merged.text);
      const rawAnswer = String(merged.answer || planAnswer?.answer || "").trim();
      const answered = merged.status === "answered" || Boolean(merged.resolved) || Boolean(rawAnswer);
      const deferred = answered && isDeferredAnswer(rawAnswer);
      const backendOpts = Array.isArray(merged.options) && merged.options.length > 0
        ? merged.options
        : (planQuestions.find((item) => (item.question_id || item.id) === merged.id)?.options as string[] | undefined);
      const built = buildOptions(merged.text, analysis, backendOpts, domain, true);

      const stat = batchStats.get(batch) || { total: 0, answered: 0, required: batch === 1 };
      stat.total += 1;
      if (answered) {
        stat.answered += 1;
        if (required) requiredAnsweredCount += 1;
      }
      batchStats.set(batch, stat);

      const entry: QueueEntry = {
        key: `analysis:${merged.id}`,
        source: "analysis",
        id: merged.id,
        text: merged.text,
        question: merged,
        persistedAnswer: answered ? rawAnswer : "",
        deferred,
        priority: merged.priority || (required ? "blocking" : "planning"),
        reason: merged.rationale?.trim() || whyWeAsk(merged.text, merged.category),
        options: built.options,
        multi: built.multi,
        batch,
        position,
        required,
        originSource: merged.source || (String(merged.id).startsWith("llm_") ? "llm" : "contextual"),
      };
      if (answered) history.push(entry);
      else active.push(entry);
    }

    const batches = Array.from(batchStats.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([batch, stat]) => {
        const start = (batch - 1) * batchSize + 1;
        const end = Math.min(ordered.length, batch * batchSize);
        return {
          batch,
          label: `Q${start}–Q${end}`,
          required: batch === 1,
          total: stat.total,
          answered: stat.answered,
        };
      });

    return {
      active,
      history,
      retiredCount: 0,
      isQuestionLoop: true,
      requiredCount,
      requiredAnsweredCount,
      totalCount: ordered.length,
      answeredCount: history.length,
      batches,
    };
  }

  const questions = analysis?.questions || [];
  const analysisIds = new Set(questions.map((q) => q.id));
  const analysisTexts = new Set(questions.map((q) => norm(q.text)));

  const active: QueueEntry[] = [];
  const history: QueueEntry[] = [];
  let retiredCount = 0;

  for (const question of questions) {
    if (question.status === "retired") {
      retiredCount += 1;
      continue;
    }
    const planAnswer = planAnswerFor(planAnswers, question.id, question.text);
    const planDeferred = Boolean(planAnswer && isDeferredAnswer(planAnswer.answer));
    const answered = question.status === "answered" || Boolean(question.resolved) || Boolean(String(question.answer || "").trim());
    const backendOptions = (
      Array.isArray(question.options) && question.options.length > 0
        ? question.options
        : planQuestions.find((item) => (item.question_id || item.id) === question.id)?.options
    ) as string[] | undefined;
    const built = buildOptions(question.text, analysis, backendOptions, domain, Boolean(question.options?.length));
    const entry: QueueEntry = {
      key: `analysis:${question.id}`,
      source: "analysis",
      id: question.id,
      text: question.text,
      question,
      persistedAnswer: answered ? String(question.answer || planAnswer?.answer || "") : planDeferred ? "Decide later" : "",
      deferred: !answered && planDeferred,
      priority: question.priority || "planning",
      reason: question.rationale?.trim() || whyWeAsk(question.text, question.category),
      options: built.options,
      multi: built.multi,
      originSource: question.source,
    };
    if (answered) history.push({ ...entry, deferred: false });
    else if (planDeferred) history.push({ ...entry, deferred: true });
    else active.push(entry);
  }

  // Plan Mode questions that are not already represented by analysis questions.
  const seenTexts = new Set<string>([...analysisTexts, ...active.map((e) => norm(e.text)), ...history.map((e) => norm(e.text))]);
  for (const item of planQuestions) {
    const qid = String(item.question_id || item.id || "");
    const text = String(item.text || "").trim();
    if (!qid || !text || analysisIds.has(qid) || seenTexts.has(norm(text))) continue;
    seenTexts.add(norm(text));
    const built = buildOptions(text, analysis, item.options as string[] | undefined, domain);
    active.push({
      key: `plan:${qid}`,
      source: "plan",
      id: qid,
      text,
      persistedAnswer: "",
      deferred: false,
      priority: String(item.priority || "planning"),
      reason: whyWeAsk(text, item.category),
      options: built.options,
      multi: built.multi,
    });
  }

  for (const answer of planAnswers) {
    const qid = String(answer.question_id || "");
    const text = String(answer.question || "").trim();
    const answerText = String(answer.answer || "").trim();
    if (!qid || !text || analysisIds.has(qid) || analysisTexts.has(norm(text)) || seenTexts.has(norm(text))) continue;
    if (answer.source === "follow_up_rule" || /^Not applicable\b/i.test(answerText)) continue;
    seenTexts.add(norm(text));
    const built = buildOptions(text, analysis, undefined, domain);
    history.push({
      key: `plan:${qid}`,
      source: "plan",
      id: qid,
      text,
      persistedAnswer: answerText,
      deferred: isDeferredAnswer(answerText),
      priority: "planning",
      reason: whyWeAsk(text),
      options: built.options,
      multi: built.multi,
    });
  }

  const sort = (list: QueueEntry[]) =>
    list
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) => (PRIORITY_ORDER[a.entry.priority.toLowerCase()] ?? 1) - (PRIORITY_ORDER[b.entry.priority.toLowerCase()] ?? 1) || a.index - b.index)
      .map((item) => item.entry);

  const sortedActive = sort(active);
  const sortedHistory = sort(history);
  return {
    active: sortedActive,
    history: sortedHistory,
    retiredCount,
    isQuestionLoop: false,
    requiredCount: 0,
    requiredAnsweredCount: sortedHistory.length,
    totalCount: sortedActive.length + sortedHistory.length,
    answeredCount: sortedHistory.length,
    batches: [],
  };
}

export function Step3Questions({
  projectId,
  requestId,
  me,
  can,
  onBack,
  onContinue,
  onGoToSrs,
  onExit,
  onDirtyChange,
  notify,
}: {
  projectId: string;
  requestId: string;
  me: MeResponse;
  can: (action: string) => boolean;
  onBack: () => void;
  onContinue: () => void;
  onGoToSrs?: () => void;
  onExit: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  notify?: (message: string) => void;
}) {
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [session, setSession] = useState<any | null>(null);
  const [project, setProject] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [sessionWarning, setSessionWarning] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [savedFlash, setSavedFlash] = useState("");
  const [staleNotice, setStaleNotice] = useState("");
  const [skipped, setSkipped] = useState<string[]>([]);
  const [trail, setTrail] = useState<QueueEntry[]>([]);
  const [reviewKey, setReviewKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<QuestionDraft>({ selected: [], otherText: "" });
  const [showHistory, setShowHistory] = useState(false);
  const [syncingNote, setSyncingNote] = useState("");
  const [copiedQuestions, setCopiedQuestions] = useState(false);
  const [activeBatch, setActiveBatch] = useState<number>(1);
  const [batchInitialized, setBatchInitialized] = useState(false);
  const [batchDrafts, setBatchDrafts] = useState<Record<string, QuestionDraft>>({});
  const [polishedMap, setPolishedMap] = useState<Record<string, { original: string; polished: string; method: string }>>({});
  const currentKeyRef = useRef<string>("");
  const creatingSessionRef = useRef(false);
  const flashTimer = useRef<number | null>(null);
  const copyTimer = useRef<number | null>(null);

  const domain = useMemo(() => domainKey(analysis), [analysis]);
  const canAnswer = can("studio.edit") || can("brief.edit") || can("request.edit") || can("scope.propose");

  const fetchState = useCallback(async () => {
    const [requestRecord, analysisData, projectData, sessions] = await Promise.all([
      api.getRequest(requestId),
      api.getAnalysis(requestId),
      studioApi.getProject(projectId),
      studioApi.listSessions(projectId),
    ]);
    let sessionList: any[] = sessions || [];
    let warning = "";
    const editable = can("studio.edit") || can("brief.edit") || can("request.edit") || can("scope.propose");
    if (sessionList.length === 0 && editable && !creatingSessionRef.current) {
      creatingSessionRef.current = true;
      try {
        const created = await studioApi.createSession(projectId);
        sessionList = [created];
      } catch (err) {
        warning = `We could not start a planning session (${err instanceof Error ? err.message : "unknown error"}). Questions from your request can still be answered, but "I am not sure yet" needs a planning session.`;
      } finally {
        creatingSessionRef.current = false;
      }
    }
    return { requestRecord, analysisData, projectData, sessionData: sessionList[0] || null, warning };
  }, [projectId, requestId, can]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const state = await fetchState();
      setAnalysis(state.analysisData);
      setProject(state.projectData);
      setSession(state.sessionData);
      setSessionWarning(state.warning);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load questions");
    } finally {
      setLoading(false);
    }
  }, [fetchState]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return () => {
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const queue = useMemo(() => buildQueue(analysis, session, domain), [analysis, session, domain]);

  // All 15 loop entries sorted by Q1..Q15 for 5-at-a-time batch mode.
  const allLoopEntries = useMemo(() => {
    if (!queue.isQuestionLoop) return [];
    return [...queue.active, ...queue.history].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }, [queue]);

  // Initialize batch drafts from persisted answers and open the first incomplete batch.
  useEffect(() => {
    if (!queue.isQuestionLoop || allLoopEntries.length === 0) return;
    setBatchDrafts((prev) => {
      const next = { ...prev };
      for (const item of allLoopEntries) {
        if (!next[item.key]) {
          next[item.key] = draftFromAnswer(item);
        }
      }
      return next;
    });
    if (!batchInitialized) {
      const firstOpen = allLoopEntries.find((item) => !item.persistedAnswer);
      setActiveBatch(firstOpen?.batch || 1);
      setBatchInitialized(true);
    }
  }, [queue.isQuestionLoop, allLoopEntries, batchInitialized]);

  const batchEntries = useMemo(() => {
    if (!queue.isQuestionLoop) return [];
    return allLoopEntries.filter((item) => (item.batch || 1) === activeBatch);
  }, [queue.isQuestionLoop, allLoopEntries, activeBatch]);

  const batch1Entries = useMemo(() => {
    if (!queue.isQuestionLoop) return [];
    return allLoopEntries.filter((item) => (item.batch || 1) === 1);
  }, [queue.isQuestionLoop, allLoopEntries]);

  const hasApprovedBaseline = Boolean(project?.baseline?.id);
  const stopToSrsLabel = hasApprovedBaseline ? "Stop & go to SRS" : "Stop & continue to SRS";

  const maxBatchNumber = useMemo(
    () => (queue.batches.length > 0 ? Math.max(...queue.batches.map((b) => b.batch)) : 1),
    [queue.batches],
  );

  const selectBatchOption = (entry: QueueEntry, value: string) => {
    setSaveError("");
    setBatchDrafts((prev) => {
      const currentDraft = prev[entry.key] || { selected: [], otherText: "" };
      if (value === NOT_SURE) {
        return { ...prev, [entry.key]: { selected: [NOT_SURE], otherText: "" } };
      }
      if (!entry.multi) {
        return {
          ...prev,
          [entry.key]: {
            selected: [value],
            otherText: value === OTHER ? currentDraft.otherText : "",
          },
        };
      }
      const base = currentDraft.selected.filter((v) => v !== NOT_SURE && v !== OTHER);
      const exists = base.includes(value);
      return {
        ...prev,
        [entry.key]: {
          selected: exists ? base.filter((v) => v !== value) : [...base, value],
          otherText: "",
        },
      };
    });
  };

  const setBatchCustomText = (entry: QueueEntry, text: string) => {
    setSaveError("");
    setBatchDrafts((prev) => ({
      ...prev,
      [entry.key]: {
        selected: text.trim() ? [OTHER] : [],
        otherText: text,
      },
    }));
  };

  const effectiveBatchValue = (entry: QueueEntry): { value: string; isCustom: boolean; notSure: boolean } => {
    const d = batchDrafts[entry.key] || draftFromAnswer(entry);
    if (d.selected.includes(NOT_SURE)) return { value: "Decide later", isCustom: false, notSure: true };
    if (d.otherText.trim()) return { value: d.otherText.trim(), isCustom: true, notSure: false };
    const chosen = d.selected.filter((v) => v !== OTHER && v !== NOT_SURE);
    if (chosen.length > 0) return { value: entry.multi ? chosen.join("; ") : chosen[0], isCustom: false, notSure: false };
    return { value: "", isCustom: false, notSure: false };
  };

  const finishAfterStop = async (wantSrs?: boolean) => {
    if (session?.id) await studioApi.stopSession(projectId, session.id).catch(() => undefined);
    if (wantSrs && hasApprovedBaseline && onGoToSrs) {
      notify?.("Questions stopped — opening your SRS document.");
      onGoToSrs();
    } else if (wantSrs) {
      notify?.("First 5 answers saved! Approve scope once to unlock your SRS (Step 5).");
      onContinue();
    } else {
      onContinue();
    }
  };

  const saveBatchAndAdvance = async (opts?: { goToScope?: boolean; goToSrs?: boolean; targetBatch?: number }) => {
    if (!canAnswer || saving) return;
    setSaveError("");

    const entries = batchEntries;
    if (entries.length === 0) {
      if (opts?.goToScope || opts?.goToSrs) await finishAfterStop(opts?.goToSrs);
      return;
    }

    // Minimum 5 required questions (Batch 1, Q1–Q5) must be answered before advancing or stopping.
    if (activeBatch === 1) {
      const missing = entries.filter((item) => !effectiveBatchValue(item).value && !item.persistedAnswer);
      if (missing.length > 0) {
        const nums = missing.map((m) => `Q${m.position || "?"}`).join(", ");
        setSaveError(`Please answer all 5 required questions in Batch 1 before continuing (missing: ${nums}).`);
        return;
      }
    } else if (opts?.goToScope || opts?.goToSrs) {
      const b1Missing = batch1Entries.filter((item) => !effectiveBatchValue(item).value && !item.persistedAnswer);
      if (b1Missing.length > 0) {
        const nums = b1Missing.map((m) => `Q${m.position || "?"}`).join(", ");
        setActiveBatch(1);
        setSaveError(`Answer the minimum 5 required questions in Batch 1 before stopping (missing: ${nums}).`);
        return;
      }
    }

    const toSave: Array<{ entry: QueueEntry; value: string; isCustom: boolean; notSure: boolean }> = [];
    for (const item of entries) {
      const eff = effectiveBatchValue(item);
      if (!eff.value) continue;
      if (norm(eff.value) === norm(item.persistedAnswer) && !polishedMap[item.key]) continue;
      if (norm(eff.value) === norm(item.persistedAnswer)) continue;
      toSave.push({ entry: item, ...eff });
    }

    if (toSave.length === 0) {
      if (opts?.goToScope || opts?.goToSrs) {
        await finishAfterStop(opts?.goToSrs);
      } else if (typeof opts?.targetBatch === "number") {
        setActiveBatch(opts.targetBatch);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else if (activeBatch < maxBatchNumber) {
        setActiveBatch(activeBatch + 1);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        await finishAfterStop(false);
      }
      return;
    }

    setSaving(true);
    try {
      // Polish ALL custom free-text answers in this batch with ONE call (LLM -> rule fallback).
      const customItems = toSave.filter((item) => item.isCustom && item.value.trim());
      const polishedByQid = new Map<string, { original: string; polished: string; method: string }>();
      if (customItems.length > 0) {
        setSyncingNote(`Formatting ${customItems.length} custom answer${customItems.length === 1 ? "" : "s"} for grammar & clarity…`);
        try {
          const polishedRes = await api.polishAnswers(
            requestId,
            customItems.map((c) => ({
              question_id: c.entry.id,
              question_text: c.entry.text,
              answer: c.value,
            })),
          );
          for (const row of polishedRes.items || []) {
            polishedByQid.set(row.question_id, {
              original: row.original,
              polished: row.polished,
              method: row.method,
            });
          }
        } catch {
          // Graceful fallback: backend PATCH also cleans when polish=true.
        }
      }

      setSyncingNote(`Saving ${toSave.length} answer${toSave.length === 1 ? "" : "s"}…`);
      const nextPolishedUpdates: Record<string, { original: string; polished: string; method: string }> = {};
      const nextDraftUpdates: Record<string, QuestionDraft> = {};
      const batchItems = toSave.map((item) => {
        const polishedRow = polishedByQid.get(item.entry.id);
        const finalValue = polishedRow?.polished || item.value;
        if (polishedRow) {
          nextPolishedUpdates[item.entry.key] = polishedRow;
        }
        if (item.isCustom) {
          nextDraftUpdates[item.entry.key] = { selected: [OTHER], otherText: finalValue };
        }
        return {
          question_id: item.entry.id,
          question_text: item.entry.text,
          answer: finalValue,
          polish: item.isCustom && !polishedRow,
        };
      });

      // Fast path: save all answers + Plan Mode mirrors in ONE HTTP request and ONE DB commit.
      let savedRows: Array<{ question_id: string; question: string; answer: string; status: string; resolved: boolean }> = [];
      let followUpsAdded: Array<{
        id: string;
        question_id: string;
        question: string;
        answer: string;
        source: string;
        created_at: string;
      }> = [];
      try {
        const batchRes = await api.batchAnswerQuestions(requestId, {
          project_id: projectId,
          session_id: session?.id,
          items: batchItems,
        });
        savedRows = batchRes.saved || [];
        followUpsAdded = batchRes.follow_ups_added || [];
      } catch (batchErr: any) {
        // Backwards-compatible fallback only if backend hasn't deployed batch-answer yet.
        const status = batchErr?.status ?? batchErr?.response?.status;
        if (status !== 404 && status !== 405) throw batchErr;
        for (const item of batchItems) {
          await api.answerQuestion(requestId, item.question_id, item.answer, Boolean(item.polish));
          if (session?.id) {
            await studioApi
              .postPlanAnswer(projectId, session.id, {
                question_id: item.question_id,
                question: item.question_text || "",
                answer: item.answer,
              })
              .catch(() => undefined);
          }
          savedRows.push({
            question_id: item.question_id,
            question: item.question_text || "",
            answer: item.answer,
            status: item.answer ? "answered" : "open",
            resolved: Boolean(item.answer),
          });
        }
      }

      if (Object.keys(nextPolishedUpdates).length > 0) {
        setPolishedMap((prev) => ({ ...prev, ...nextPolishedUpdates }));
      }
      if (Object.keys(nextDraftUpdates).length > 0) {
        setBatchDrafts((prev) => ({ ...prev, ...nextDraftUpdates }));
      }

      // Apply the committed DB results to local state immediately (no blocking 4-GET fetchState waterfall).
      const savedById = new Map(savedRows.map((row) => [row.question_id, row]));
      setAnalysis((prev) => {
        if (!prev) return prev;
        const patchQuestion = (q: any) => {
          const hit = savedById.get(String(q.id));
          if (!hit) return q;
          return { ...q, answer: hit.answer, status: hit.status, resolved: hit.resolved };
        };
        return {
          ...prev,
          questions: Array.isArray(prev.questions) ? prev.questions.map(patchQuestion) : prev.questions,
          question_loop: prev.question_loop
            ? {
                ...prev.question_loop,
                questions: Array.isArray(prev.question_loop.questions)
                  ? prev.question_loop.questions.map(patchQuestion)
                  : prev.question_loop.questions,
              }
            : prev.question_loop,
        };
      });
      if (session?.id) {
        const nowIso = new Date().toISOString();
        setSession((prev: any) => {
          if (!prev) return prev;
          const prevAnswers: any[] = Array.isArray(prev.answers) ? prev.answers : [];
          const nextAnswers = [...prevAnswers];
          for (const row of savedRows) {
            if (!row.answer.trim()) continue;
            nextAnswers.push({
              id: `local-${row.question_id}-${Date.now()}`,
              question_id: row.question_id,
              question: row.question,
              answer: row.answer,
              source: "user",
              created_at: nowIso,
            });
          }
          for (const fu of followUpsAdded) {
            nextAnswers.push(fu);
          }
          return { ...prev, answers: nextAnswers };
        });
      }
      setSyncingNote("");

      const customCount = customItems.length;
      const msg =
        customCount > 0
          ? `Saved ${toSave.length} answer${toSave.length === 1 ? "" : "s"} (${customCount} custom formatted).`
          : `Saved ${toSave.length} answer${toSave.length === 1 ? "" : "s"}.`;
      finishSaved(msg);
      notify?.(msg);

      if (opts?.goToScope || opts?.goToSrs) {
        await finishAfterStop(opts?.goToSrs);
      } else if (typeof opts?.targetBatch === "number") {
        setActiveBatch(opts.targetBatch);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else if (activeBatch < maxBatchNumber) {
        setActiveBatch(activeBatch + 1);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        await finishAfterStop(false);
      }
    } catch (err) {
      setSaveError(`${err instanceof Error ? err.message : "Could not save your answers"}. Your selections are still here — retry when ready.`);
    } finally {
      setSaving(false);
      setSyncingNote("");
    }
  };

  const copyQuestionList = async () => {
    if (!queue.active.length) return;
    const lines = queue.active.map((item, index) => `${index + 1}. [${humanize(item.priority || "planning")}] ${item.text}`);
    const ok = await copyToClipboard(`Open questions\n\n${lines.join("\n")}`);
    if (ok) {
      setCopiedQuestions(true);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedQuestions(false), 4000);
    }
    notify?.(ok ? "Open questions copied to the clipboard." : "Clipboard access is unavailable in this browser.");
  };
  const copyQuestionsButton = queue.active.length > 0 ? (
    <button type="button" onClick={() => void copyQuestionList()} className={QUIET_BTN} aria-label="Copy all open questions">
      {copiedQuestions ? <Check size={14} aria-hidden="true" /> : <ClipboardCopy size={14} aria-hidden="true" />}
      {copiedQuestions ? "Copied" : "Copy questions"}
    </button>
  ) : null;
  const remainingActive = useMemo(() => queue.active.filter((entry) => !skipped.includes(entry.key)), [queue.active, skipped]);
  const reviewEntry = useMemo(() => {
    if (!reviewKey) return null;
    return queue.history.find((entry) => entry.key === reviewKey) || trail.find((entry) => entry.key === reviewKey) || null;
  }, [reviewKey, queue.history, trail]);
  const current: QueueEntry | null = reviewEntry || remainingActive[0] || null;
  const isReview = Boolean(reviewEntry);
  const activeIndex = current && !isReview ? queue.active.findIndex((entry) => entry.key === current.key) : -1;
  const canStopAndContinue = !queue.isQuestionLoop || queue.requiredAnsweredCount >= queue.requiredCount;
  const questionCounter =
    current && !isReview
      ? queue.isQuestionLoop && current.position
        ? `Question ${current.position} of ${queue.totalCount} · Batch ${current.batch || 1} (${current.required ? "Required" : "Optional"})`
        : activeIndex >= 0
          ? `Question ${activeIndex + 1} of ${queue.active.length}`
          : ""
      : "";

  const stopAndContinue = async () => {
    if (!canStopAndContinue) {
      setSaveError(`Please answer the first ${queue.requiredCount} required questions before continuing to scope.`);
      return;
    }
    setSaving(true);
    setSaveError("");
    try {
      if (session?.id) {
        await studioApi.stopSession(projectId, session.id).catch(() => undefined);
      }
      onContinue();
    } finally {
      setSaving(false);
    }
  };

  // Reset the local choice when the visible question changes.
  useEffect(() => {
    const key = current?.key || "";
    if (key === currentKeyRef.current) return;
    currentKeyRef.current = key;
    setSaveError("");
    setDraft(current ? draftFromAnswer(current) : { selected: [], otherText: "" });
    onDirtyChange?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.key]);

  useEffect(() => {
    if (!current) {
      onDirtyChange?.(false);
      return;
    }
    const initial = draftFromAnswer(current);
    const changed = JSON.stringify(initial) !== JSON.stringify(draft);
    onDirtyChange?.(changed);
  }, [draft, current, onDirtyChange]);

  const selectOption = (value: string) => {
    setSaveError("");
    setDraft((prev) => {
      if (value === NOT_SURE) return { selected: [NOT_SURE], otherText: "" };
      if (!current?.multi) {
        return { selected: [value], otherText: value === OTHER ? prev.otherText : "" };
      }
      // Multi-select: Other/Not sure are exclusive toggles.
      if (value === OTHER) {
        const hasOther = prev.selected.includes(OTHER);
        return { selected: hasOther ? prev.selected.filter((v) => v !== OTHER) : [OTHER], otherText: hasOther ? "" : prev.otherText };
      }
      const base = prev.selected.filter((v) => v !== NOT_SURE && v !== OTHER);
      const exists = base.includes(value);
      return { selected: exists ? base.filter((v) => v !== value) : [...base, value], otherText: "" };
    });
  };

  const finishSaved = (message = "Saved") => {
    setSavedFlash(message);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setSavedFlash(""), 4000);
  };

  const saveAnswer = async (options?: { advance?: boolean }): Promise<boolean> => {
    if (!current || saving) return false;
    setSaveError("");
    const answerValue = draftValue(current, draft);
    if (draft.selected.length === 0) {
      setSaveError("Choose an option, select Other to type your answer, or skip for now.");
      return false;
    }
    if (draft.selected.includes(OTHER) && !draft.otherText.trim() && !current.multi) {
      setSaveError("Type your answer for Other, or choose a different option.");
      return false;
    }
    if (draft.selected.includes(OTHER) && current.multi && !draft.otherText.trim() && draft.selected.length === 1) {
      setSaveError("Type your answer for Other, or choose a different option.");
      return false;
    }
    if (!answerValue) {
      setSaveError("Choose an option, select Other to type your answer, or skip for now.");
      return false;
    }
    if (current.source === "plan" && !session) {
      setSaveError("A planning session is required to save this answer. Check your permissions and retry.");
      return false;
    }

    setSaving(true);
    setSyncingNote("");
    try {
      const notSure = draft.selected.includes(NOT_SURE);
      const storedValue = notSure ? "Decide later" : answerValue;
      const hadDownstream = Boolean(project?.baseline);
      const previousValue = current.persistedAnswer;

      if (current.source === "analysis") {
        if (notSure) {
          if (queue.isQuestionLoop) {
            await api.answerQuestion(requestId, current.id, "Decide later");
          } else {
            if (!session) throw new Error("A planning session is required to keep an answer as “I am not sure yet”.");
            // Clear any earlier concrete answer so the analysis question truly stays unresolved.
            if (previousValue && !isDeferredAnswer(previousValue) && !current.deferred) {
              await api.answerQuestion(requestId, current.id, "");
            }
          }
          if (session) {
            await studioApi.postPlanAnswer(projectId, session.id, {
              question_id: current.id,
              question: current.text,
              answer: "Decide later",
            });
          }
        } else {
          await api.answerQuestion(requestId, current.id, storedValue);
          if (session) {
            const existing = (session.answers || []).find((item: any) => item.question_id === current.id && String(item.source || "user") !== "follow_up_rule");
            if (!existing) {
              setSyncingNote("Syncing your answer with the project plan…");
              await studioApi.postPlanAnswer(projectId, session.id, {
                question_id: current.id,
                question: current.text,
                answer: storedValue,
              });
            }
          }
        }
      } else {
        await studioApi.postPlanAnswer(projectId, session.id, {
          question_id: current.id,
          question: current.text,
          answer: storedValue,
        });
      }

      // Reload all persisted state after backend confirms.
      const state = await fetchState();
      setAnalysis(state.analysisData);
      setProject(state.projectData);
      setSession(state.sessionData);
      setSessionWarning(state.warning);
      setSyncingNote("");
      finishSaved("Saved");

      const changed = Boolean(previousValue && norm(previousValue) !== norm(storedValue)) || Boolean(current.deferred && !notSure);
      if (hadDownstream && (changed || isReview)) {
        setStaleNotice(
          "Your earlier answer changed. Later outputs — the approved scope draft, SRS, developer instructions and any build — are based on the previous answer and are marked Needs update. Review and regenerate them to include this change. Previously approved versions stay intact.",
        );
      } else if (changed && isReview) {
        setStaleNotice("Answer updated. Later steps will use the revised answer when you continue.");
      }

      const answeredEntry: QueueEntry = {
        ...current,
        persistedAnswer: storedValue,
        deferred: notSure,
      };
      setTrail((prev) => [...prev.filter((item) => item.key !== current.key), answeredEntry]);
      setReviewKey(null);

      if (options?.advance) {
        // The re-rendered queue below decides whether to advance automatically.
        setPendingAdvance(true);
      }
      return true;
    } catch (err) {
      setSaveError(
        `${err instanceof Error ? err.message : "Could not save your answer"}. Your selection is still here — retry when ready.`,
      );
      return false;
    } finally {
      setSaving(false);
    }
  };

  // Auto-advance after a successful save on Continue:
  // if the last relevant question was answered and no optional questions were skipped,
  // go straight to Step 4. If follow-ups appeared, remain and show them.
  const [pendingAdvance, setPendingAdvance] = useState(false);
  useEffect(() => {
    if (!pendingAdvance || saving) return;
    setPendingAdvance(false);
    // If the saved question is still visible (e.g. history review), don't jump away.
    if (isReview) return;
    if (remainingActive.length === 0 && skipped.length === 0 && queue.active.length === 0) {
      onContinue();
    }
  }, [pendingAdvance, saving, isReview, remainingActive.length, skipped.length, queue.active.length, onContinue]);

  const onContinueClick = async () => {
    if (!current) {
      onContinue();
      return;
    }
    if (!canAnswer) {
      setSaveError("Your role cannot save answers. Ask a workspace owner or admin for edit access.");
      return;
    }
    await saveAnswer({ advance: true });
  };

  const skipCurrent = () => {
    if (!current) return;
    setSaveError("");
    if (isReview) {
      setReviewKey(null);
      return;
    }
    setSkipped((prev) => (prev.includes(current.key) ? prev : [...prev, current.key]));
  };

  const openReview = (entry: QueueEntry) => {
    setSaveError("");
    setReviewKey(entry.key);
    setShowHistory(false);
  };

  const backToPreviousQuestion = () => {
    if (reviewKey) {
      const index = trail.findIndex((item) => item.key === reviewKey);
      if (index > 0) setReviewKey(trail[index - 1].key);
      else setReviewKey(null);
      return;
    }
    const last = trail[trail.length - 1];
    if (last) {
      const latest = queue.history.find((entry) => entry.key === last.key) || last;
      openReview(latest);
    }
  };

  if (loading) {
    return (
      <StepScaffold step={3} title="Let’s clarify your project" intro="Loading the open questions…" onExit={onExit}>
        <LoadingCard label="Loading open questions…" />
      </StepScaffold>
    );
  }

  if (loadError) {
    return (
      <StepScaffold step={3} title="Let’s clarify your project" intro="We could not load the questions for this request." onExit={onExit}>
        <Notice tone="red" title="Questions could not be loaded" action={<button type="button" onClick={() => void load()} className={PRIMARY_BTN}><RotateCcw size={15} aria-hidden="true" /> Retry</button>}>
          {loadError}
        </Notice>
        <GuidedFooter onBack={onBack} onNext={onContinue} nextLabel="Continue to confirm scope" />
      </StepScaffold>
    );
  }

  const answeredCount = queue.history.length;
  const skippedEntries = queue.active.filter((entry) => skipped.includes(entry.key));
  const allDone = !queue.isQuestionLoop && !current;

  // -------------------------------------------------------------------------
  // 5-at-a-time Batch Mode (3 loops: Q1–Q5, Q6–Q10, Q11–Q15) + Custom Answers
  // -------------------------------------------------------------------------
  if (queue.isQuestionLoop && allLoopEntries.length > 0) {
    const activeBatchMeta = queue.batches.find((b) => b.batch === activeBatch);
    const isLastBatch = activeBatch >= maxBatchNumber;
    const batch1Target = batch1Entries.length || Math.min(5, queue.requiredCount || 5);
    const batch1MissingEntries = batch1Entries.filter(
      (item) => !effectiveBatchValue(item).value && !item.persistedAnswer,
    );
    const batch1ReadyCount = Math.max(0, batch1Target - batch1MissingEntries.length);
    const batch1Ready = batch1MissingEntries.length === 0;
    const missingInBatch1 = activeBatch === 1 ? batch1MissingEntries.length : 0;
    const batchAnsweredCount = batchEntries.filter((item) => Boolean(item.persistedAnswer)).length;

    return (
      <StepScaffold
        step={3}
        title={`Batch ${activeBatch} of ${maxBatchNumber} · ${activeBatchMeta?.label || ""}`}
        intro={
          activeBatch === 1
            ? "Answer these 5 required questions below — pick an option or write a custom note (auto-formatted for grammar). Once all 5 are answered, you can continue to Batch 2 or stop and move straight to your SRS."
            : "Optional batch: answer as many extra questions as you want, or stop anytime and proceed directly to scope / SRS."
        }
        onExit={onExit}
        width="wide"
        stickyFooter
        headerAside={
          <div className="flex items-center gap-2">
            <Badge tone={batch1Ready ? "green" : "amber"}>
              Min 5 required: {batch1ReadyCount}/{batch1Target}
            </Badge>
            <span className="text-xs font-semibold text-slate-500">
              {queue.answeredCount}/{queue.totalCount} saved
            </span>
            {copyQuestionsButton}
          </div>
        }
        footer={
          <GuidedFooter
            onBack={activeBatch > 1 ? () => setActiveBatch(activeBatch - 1) : onBack}
            backLabel={activeBatch > 1 ? `Back to Batch ${activeBatch - 1}` : "Back"}
            onNext={() => void saveBatchAndAdvance()}
            nextLabel={
              isLastBatch
                ? `Save Batch ${activeBatch} & review scope`
                : `Save Batch ${activeBatch} & next batch`
            }
            busy={saving}
            nextDisabled={!canAnswer || saving || (activeBatch === 1 && missingInBatch1 > 0)}
            nextReason={
              !canAnswer
                ? "Your role cannot save answers."
                : activeBatch === 1 && missingInBatch1 > 0
                  ? `Answer all ${batch1Target} required questions in Batch 1 first (${batch1ReadyCount}/${batch1Target} ready).`
                  : undefined
            }
            secondary={
              <button
                type="button"
                onClick={() => void saveBatchAndAdvance({ goToSrs: true })}
                disabled={!canAnswer || saving || !batch1Ready}
                title={
                  !batch1Ready
                    ? `Complete the minimum ${batch1Target} required questions in Batch 1 first (${batch1ReadyCount}/${batch1Target} ready).`
                    : hasApprovedBaseline
                      ? "Save your answers, stop optional questions, and open your SRS document (Step 5)."
                      : "Save your answers and stop optional questions. Approve scope (Step 4) once to generate your SRS (Step 5)."
                }
                className={cn(
                  SECONDARY_BTN,
                  "rounded-full",
                  batch1Ready && "border-emerald-300 bg-emerald-50 text-emerald-800 hover:border-emerald-400 hover:bg-emerald-100",
                )}
              >
                {batch1Ready && <CheckCircle2 size={15} className="text-emerald-600" aria-hidden="true" />}
                {stopToSrsLabel}
              </button>
            }
            status={
              savedFlash ? (
                <span role="status" aria-live="polite" className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                  <Check size={13} aria-hidden="true" /> {savedFlash}
                </span>
              ) : syncingNote ? (
                <span role="status" aria-live="polite">{syncingNote}</span>
              ) : batch1Ready ? (
                <span>Min 5 complete — continue to optional questions or stop for SRS anytime. ({batchAnsweredCount}/{batchEntries.length} saved in batch)</span>
              ) : (
                <span>Answer Batch 1 ({batch1ReadyCount}/{batch1Target} ready) to unlock continuing or stopping for SRS.</span>
              )
            }
          />
        }
      >
        {sessionWarning && <Notice tone="amber">{sessionWarning}</Notice>}
        {saveError && <Notice tone="red" title="Could not save batch">{saveError}</Notice>}
        {!canAnswer && <Notice tone="amber">You can view the questions, but your role cannot save answers.</Notice>}

        {/* Minimum-5 requirement & early-stop strip */}
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs transition",
            batch1Ready
              ? "border-emerald-200 bg-emerald-50/80 text-emerald-950"
              : "border-violet-200/80 bg-violet-50/60 text-violet-950",
          )}
        >
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 font-bold">
              {batch1Ready ? (
                <>
                  <CheckCircle2 size={15} className="shrink-0 text-emerald-600" aria-hidden="true" />
                  Minimum {batch1Target} questions complete ({batch1ReadyCount}/{batch1Target}) — your choice now
                </>
              ) : (
                <>
                  Minimum {batch1Target} required questions ({batch1ReadyCount}/{batch1Target} answered)
                </>
              )}
            </p>
            <p className={cn("mt-0.5 leading-relaxed", batch1Ready ? "text-emerald-800" : "text-slate-600")}>
              {batch1Ready
                ? hasApprovedBaseline
                  ? "Skip the remaining optional questions and jump straight to your SRS, or keep answering more details."
                  : "Skip the remaining optional questions now — we’ll save your answers and take you to approve scope (Step 4) to unlock your SRS (Step 5)."
                : activeBatch === 1
                  ? `Finish Q1–Q${batch1Target} below. Batches 2 & 3 (Q6–Q${queue.totalCount}) are completely optional.`
                  : `Batches 2 & 3 are optional, but finish Q1–Q${batch1Target} in Batch 1 first before stopping.`}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {!batch1Ready && activeBatch !== 1 && (
              <button
                type="button"
                onClick={() => setActiveBatch(1)}
                className={cn(PRIMARY_BTN, "rounded-full px-3.5 py-1.5 text-xs")}
              >
                Go to Batch 1
              </button>
            )}
            {batch1Ready && (
              <>
                <button
                  type="button"
                  onClick={() => void saveBatchAndAdvance({ goToSrs: true })}
                  disabled={!canAnswer || saving}
                  className={cn(
                    SECONDARY_BTN,
                    "rounded-full border-emerald-300 bg-white px-3.5 py-1.5 text-xs text-emerald-800 hover:bg-emerald-50",
                  )}
                >
                  {stopToSrsLabel}
                </button>
                {!isLastBatch && (
                  <button
                    type="button"
                    onClick={() => void saveBatchAndAdvance()}
                    disabled={!canAnswer || saving}
                    className={cn(PRIMARY_BTN, "rounded-full px-3.5 py-1.5 text-xs")}
                  >
                    Save &amp; next batch
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Clickable 3-batch selector */}
        <div className="grid gap-2.5 sm:grid-cols-3" role="tablist" aria-label="Question batches">
          {queue.batches.map((b) => {
            const isActive = b.batch === activeBatch;
            const complete = b.answered >= b.total && b.total > 0;
            return (
              <button
                key={b.batch}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setSaveError("");
                  setActiveBatch(b.batch);
                }}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-left text-xs transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500",
                  isActive
                    ? "border-violet-400 bg-violet-50/90 text-violet-900 shadow-sm ring-1 ring-violet-200"
                    : complete
                      ? "border-emerald-200 bg-emerald-50/70 text-emerald-900 hover:border-emerald-300"
                      : "border-slate-200 bg-white/90 text-slate-600 hover:border-violet-200 hover:bg-white",
                )}
              >
                <span className="font-semibold">
                  Batch {b.batch} · {b.label}
                  <span className="ml-1.5 font-normal text-slate-500">({b.required ? "Required" : "Optional"})</span>
                </span>
                <span className="shrink-0 rounded-full bg-white/80 px-2 py-0.5 font-bold tabular-nums shadow-sm">
                  {b.answered}/{b.total}
                </span>
              </button>
            );
          })}
        </div>

        {/* All 5 questions in the active batch */}
        <div className="space-y-4">
          {batchEntries.map((item) => {
            const itemDraft = batchDrafts[item.key] || draftFromAnswer(item);
            const presetOptions = item.options.filter((o) => o.value !== OTHER);
            const isSaved = Boolean(item.persistedAnswer);
            const polished = polishedMap[item.key];
            const disabledItem = saving || !canAnswer;
            return (
              <article
                key={item.key}
                className="animate-in rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_6px_24px_rgba(15,23,42,0.04)] transition hover:border-violet-200/80 sm:p-6"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-6 min-w-[28px] items-center justify-center rounded-full bg-violet-600 px-2 text-xs font-bold text-white">
                    Q{item.position}
                  </span>
                  <Badge tone={item.required ? "amber" : "slate"}>{item.required ? "Required" : "Optional"}</Badge>
                  {item.originSource && (
                    <Badge tone={isLlmOrigin(item.originSource) ? "green" : item.originSource === "stored_llm" ? "violet" : "slate"}>
                      {isLlmOrigin(item.originSource) ? "Gemini AI" : item.originSource === "stored_llm" ? "Saved AI bank" : "Rule-based"}
                    </Badge>
                  )}
                  {isSaved && <Badge tone="green" icon>Saved</Badge>}
                </div>

                <h2 className="mt-3 text-base font-bold leading-snug tracking-[-0.01em] text-slate-900 sm:text-lg">
                  {item.text}
                </h2>

                <fieldset disabled={disabledItem} className="mt-4 grid gap-2 sm:grid-cols-2">
                  <legend className="sr-only">{item.text}</legend>
                  {presetOptions.map((option) => {
                    const checked =
                      !itemDraft.otherText.trim() && itemDraft.selected.includes(option.value);
                    return (
                      <label
                        key={option.value}
                        className={cn(
                          "flex cursor-pointer items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-sm transition focus-within:ring-2 focus-within:ring-violet-500",
                          checked
                            ? "border-violet-500 bg-violet-50/75 text-violet-950 shadow-sm"
                            : "border-slate-200/90 bg-slate-50/40 text-slate-700 hover:border-violet-200 hover:bg-violet-50/30",
                          disabledItem && "cursor-not-allowed opacity-70",
                        )}
                      >
                        <input
                          type={item.multi && option.value !== NOT_SURE ? "checkbox" : "radio"}
                          name={`batch-q-${item.key}`}
                          checked={checked}
                          onChange={() => selectBatchOption(item, option.value)}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-violet-600"
                        />
                        <span className="min-w-0 flex-1 font-medium leading-snug">
                          {option.label}
                          {option.hint && <span className="mt-0.5 block text-[11px] font-normal text-slate-500">{option.hint}</span>}
                        </span>
                      </label>
                    );
                  })}
                </fieldset>

                {/* Always-visible custom answer box */}
                <div className="mt-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-3.5">
                  <label htmlFor={`custom-${item.key}`} className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                    <span>Custom answer (optional — overrides selection above)</span>
                    <span className="font-normal text-slate-400">Auto-formatted for grammar &amp; clarity</span>
                  </label>
                  <textarea
                    id={`custom-${item.key}`}
                    value={itemDraft.otherText}
                    onChange={(event) => setBatchCustomText(item, event.target.value)}
                    disabled={disabledItem}
                    rows={2}
                    placeholder="Type your answer in your own words (rough notes are fine — we'll clean up grammar and formatting automatically)…"
                    className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-violet-400 focus:ring-4 focus:ring-violet-100"
                  />
                  {polished && (
                    <p className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs leading-relaxed text-emerald-900">
                      <strong className="font-semibold">
                        Formatted{polished.method === "llm" ? " with AI" : ""}:
                      </strong>{" "}
                      {polished.polished}
                    </p>
                  )}
                </div>

                {item.reason && (
                  <details className="mt-3 rounded-xl bg-slate-50/70 px-3.5 py-2">
                    <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-500">
                      <CircleHelp size={13} aria-hidden="true" /> Why we ask
                    </summary>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.reason}</p>
                  </details>
                )}
              </article>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/75 px-4 py-2.5 text-xs text-slate-500">
          <span>
            Answering as <strong className="text-slate-700">{me.user.name}</strong> · all answers are polished and saved directly to your project scope.
          </span>
          <span className="tabular-nums text-slate-400">
            Batch {activeBatch} of {maxBatchNumber} · {queue.answeredCount}/{queue.totalCount} total saved
          </span>
        </div>
      </StepScaffold>
    );
  }

  if (allDone) {
    return (
      <StepScaffold
        step={3}
        title={answeredCount > 0 || skippedEntries.length > 0 ? "No extra answers needed" : "No extra answers needed"}
        intro={
          skippedEntries.length > 0
            ? "Some questions were skipped for now and stay open. You can answer them now or continue and keep them unresolved."
            : answeredCount > 0
              ? "You have answered the open questions. Your answers are saved to this project."
              : "No open questions were found for this request. You can continue to confirm your project scope."
        }
        onExit={onExit}
        headerAside={
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Answer a few questions</span>
            {copyQuestionsButton}
          </div>
        }
        footer={
          <GuidedFooter
            onBack={onBack}
            backLabel="Back"
            onNext={() => void stopAndContinue()}
            nextLabel="Continue to confirm scope"
            nextDisabled={!canStopAndContinue}
            nextReason={
              !canStopAndContinue
                ? `Answer the first ${queue.requiredCount} required questions (${queue.requiredAnsweredCount}/${queue.requiredCount} done) before continuing.`
                : undefined
            }
            status={
              !canStopAndContinue
                ? `${queue.requiredCount - queue.requiredAnsweredCount} required question${queue.requiredCount - queue.requiredAnsweredCount === 1 ? "" : "s"} still unanswered.`
                : skippedEntries.length > 0
                  ? `${skippedEntries.length} question${skippedEntries.length === 1 ? "" : "s"} still open — unresolved answers stay clearly marked as needs confirmation.`
                  : "All open questions are addressed."
            }
          />
        }
      >
        {staleNotice && <Notice tone="amber" title="Later outputs need review">{staleNotice}</Notice>}
        {staleNotice && <button type="button" onClick={() => setStaleNotice("")} className={QUIET_BTN}>Dismiss notice</button>}
        {saveError && <Notice tone="red">{saveError}</Notice>}

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <CheckCircle2 size={22} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-emerald-900">{skippedEntries.length > 0 ? "Ready to review your scope" : "All set for now"}</h2>
              <p className="mt-1 text-sm leading-relaxed text-emerald-800">
                {answeredCount} answer{answeredCount === 1 ? "" : "s"} recorded{skippedEntries.length > 0 ? ` · ${skippedEntries.length} left open for now` : ""}. Answers you gave are treated as your clarifications; anything left open stays unresolved.
              </p>
            </div>
          </div>
        </div>

        {skippedEntries.length > 0 && (
          <section className="rounded-2xl border border-amber-200 bg-white p-4 sm:p-5" aria-labelledby="skipped-heading">
            <h2 id="skipped-heading" className="text-base font-bold text-slate-900">Skipped for now ({skippedEntries.length})</h2>
            <p className="mt-1 text-sm text-slate-500">These still need a decision. Choose one to answer it now, or continue and leave it unresolved.</p>
            <ul className="mt-3 space-y-2">
              {skippedEntries.map((entry) => (
                <li key={entry.key} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5">
                  <span className="min-w-0 flex-1 text-sm font-medium text-slate-700">{entry.text}</span>
                  <button type="button" onClick={() => { setSkipped((prev) => prev.filter((key) => key !== entry.key)); setReviewKey(null); }} className={SECONDARY_BTN}>
                    Answer this
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {queue.history.length > 0 && (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby="history-heading">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="history-heading" className="flex items-center gap-2 text-base font-bold text-slate-900">
                <History size={16} aria-hidden="true" /> Answered or left open ({queue.history.length})
              </h2>
              <button type="button" onClick={() => setShowHistory((v) => !v)} className={QUIET_BTN} aria-expanded={showHistory}>
                {showHistory ? "Hide list" : "Review answers"} {showHistory ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
              </button>
            </div>
            {showHistory && (
              <ul className="mt-3 space-y-2">
                {queue.history.map((entry) => (
                  <li key={entry.key} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-800">{entry.text}</p>
                        <p className="mt-1 text-sm text-slate-600">
                          <span className="font-semibold text-slate-500">Your answer: </span>
                          {displayAnswer(entry)}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <Badge tone={entry.deferred ? "amber" : "green"}>{entry.deferred ? "Left open" : "Saved"}</Badge>
                        <button type="button" onClick={() => openReview(entry)} disabled={!canAnswer} className={QUIET_BTN}>
                          Change answer
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {!showHistory && <p className="mt-2 text-xs text-slate-400">Open the list to change an earlier answer. Changing it may mark later outputs as Needs update.</p>}
          </section>
        )}
      </StepScaffold>
    );
  }

  // Active or review question
  const entry = current!;
  const title = entry.text;
  const options = entry.options;
  const otherSelected = draft.selected.includes(OTHER);
  const disabled = saving || !canAnswer;

  return (
    <StepScaffold
      step={3}
      title={title}
      intro={isReview ? "Reviewing an earlier answer. Saving a change may mark later outputs as Needs update." : "Choose the option that best matches what you need."}
      onExit={onExit}
      headerAside={
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-500">
            {isReview ? "Reviewing a previous answer" : questionCounter}
          </span>
          {copyQuestionsButton}
        </div>
      }
      footer={
        <GuidedFooter
          onBack={onBack}
          backLabel="Back"
          onNext={() => void onContinueClick()}
          nextLabel={isReview ? "Save changes" : remainingActive.length <= 1 ? "Review scope" : "Next question"}
          busy={saving}
          nextDisabled={disabled || draft.selected.length === 0}
          nextReason={!canAnswer ? "Your role cannot save answers. Ask a workspace owner or admin for edit access." : draft.selected.length === 0 ? "Choose an answer, select Other, or use Skip for now." : undefined}
          secondary={
            <>
              {isReview ? (
                <button type="button" onClick={() => setReviewKey(null)} className={SECONDARY_BTN} disabled={saving}>
                  Cancel review
                </button>
              ) : (
                <button type="button" onClick={skipCurrent} className={SECONDARY_BTN} disabled={saving || Boolean(queue.isQuestionLoop && entry.required && queue.active.filter((item) => item.required && !skipped.includes(item.key)).length <= 1)}>
                  <SkipForward size={15} aria-hidden="true" /> Skip for now
                </button>
              )}
              {!isReview && queue.isQuestionLoop && canStopAndContinue && (
                <button type="button" onClick={() => void stopAndContinue()} className={SECONDARY_BTN} disabled={saving}>
                  Stop &amp; continue to scope
                </button>
              )}
              {!isReview && trail.length > 0 && (
                <button type="button" onClick={backToPreviousQuestion} className={SECONDARY_BTN} disabled={saving}>
                  <ArrowLeft size={15} aria-hidden="true" /> Previous question
                </button>
              )}
            </>
          }
          status={
            savedFlash ? (
              <span role="status" aria-live="polite" className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                <Check size={13} aria-hidden="true" /> {savedFlash}
              </span>
            ) : syncingNote ? (
              <span role="status" aria-live="polite">{syncingNote}</span>
            ) : queue.isQuestionLoop && !canStopAndContinue ? (
              <span>Answer the first {queue.requiredCount} required questions ({queue.requiredAnsweredCount}/{queue.requiredCount} done), then stop anytime up to Q{queue.totalCount}.</span>
            ) : queue.isQuestionLoop ? (
              <span>First {queue.requiredCount} answered — continue up to Q{queue.totalCount} or stop &amp; continue to scope anytime.</span>
            ) : (
              <span>Your answer is saved only after BriefReady confirms it.</span>
            )
          }
        />
      }
    >
      {staleNotice && (
        <Notice tone="amber" title="Later outputs need review" action={<button type="button" onClick={() => setStaleNotice("")} className={QUIET_BTN}>Dismiss</button>}>
          {staleNotice}
        </Notice>
      )}
      {sessionWarning && <Notice tone="amber">{sessionWarning}</Notice>}
      {!canAnswer && <Notice tone="amber">You can view the questions, but your role cannot save answers. Ask a workspace owner or admin for edit access.</Notice>}

      {queue.isQuestionLoop && queue.batches.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-3" aria-label="Question batches">
          {queue.batches.map((b) => {
            const activeBatch = !isReview && entry.batch === b.batch;
            const complete = b.answered >= b.total && b.total > 0;
            return (
              <div
                key={b.batch}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition",
                  activeBatch
                    ? "border-violet-400 bg-violet-50/80 text-violet-900"
                    : complete
                      ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                      : "border-slate-200 bg-white/80 text-slate-600",
                )}
              >
                <span className="font-semibold">
                  Batch {b.batch} · {b.label}
                  <span className="ml-1 font-normal text-slate-500">({b.required ? "Required" : "Optional"})</span>
                </span>
                <span className="shrink-0 font-bold tabular-nums">
                  {b.answered}/{b.total}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_6px_24px_rgba(76,66,140,0.05)] sm:p-6">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Badge tone="violet" icon>{entry.multi ? "Choose all that apply" : "Choose one option"}</Badge>
          {queue.isQuestionLoop && (
            <Badge tone={entry.required ? "amber" : "slate"}>{entry.required ? "Required (Q1–Q5)" : "Optional"}</Badge>
          )}
          {entry.originSource && (
            <Badge tone={isLlmOrigin(entry.originSource) ? "green" : entry.originSource === "stored_llm" ? "violet" : "slate"}>
              {isLlmOrigin(entry.originSource)
                ? "Gemini AI"
                : entry.originSource === "stored_llm"
                  ? "Saved AI bank"
                  : "Rule-based"}
            </Badge>
          )}
          {entry.question?.priority && <span className="text-xs text-slate-400">Priority: {humanize(entry.question.priority)}</span>}
          {isReview && <Badge tone="amber">Previous answer</Badge>}
        </div>

        <form onSubmit={(event) => { event.preventDefault(); void onContinueClick(); }}>
          <fieldset disabled={disabled} className="space-y-2.5">
            <legend className="sr-only">{entry.text}</legend>
            {options.map((option) => {
              const checked = draft.selected.includes(option.value);
              const isSpecial = option.value === OTHER || option.value === NOT_SURE;
              return (
                <div key={option.value}>
                  <label
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition focus-within:ring-2 focus-within:ring-violet-500 focus-within:ring-offset-1 sm:p-4",
                      checked ? "border-violet-500 bg-violet-50/70 shadow-sm" : "border-slate-200 bg-white hover:border-violet-200 hover:bg-violet-50/30",
                      disabled && "cursor-not-allowed opacity-70",
                    )}
                  >
                    <input
                      type={entry.multi && !isSpecial ? "checkbox" : "radio"}
                      name={`question-${entry.key}`}
                      value={option.value}
                      checked={checked}
                      onChange={() => selectOption(option.value)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-violet-600"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold leading-snug text-slate-800">{option.label}</span>
                      {option.hint && <span className="mt-0.5 block text-xs text-slate-500">{option.hint}</span>}
                    </span>
                    {checked && <Check size={17} className="mt-0.5 shrink-0 text-violet-600" aria-hidden="true" />}
                  </label>
                  {option.value === OTHER && checked && (
                    <div className="mt-2 pl-1 sm:pl-4">
                      <label htmlFor={`other-${entry.key}`} className="text-xs font-semibold text-slate-600">
                        Your answer
                      </label>
                      <textarea
                        id={`other-${entry.key}`}
                        value={draft.otherText}
                        onChange={(event) => { setDraft((prev) => ({ ...prev, otherText: event.target.value })); setSaveError(""); }}
                        rows={2}
                        disabled={disabled}
                        placeholder="Type your answer in your own words…"
                        className="mt-1 w-full rounded-xl border border-violet-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-100"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </fieldset>
        </form>

        {saveError && (
          <div role="alert" className="mt-3">
            <Notice
              tone="red"
              action={
                <button type="button" onClick={() => void saveAnswer({ advance: true })} disabled={saving} className={SECONDARY_BTN}>
                  {saving ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RotateCcw size={14} aria-hidden="true" />}
                  Retry saving
                </button>
              }
            >
              {saveError}
            </Notice>
          </div>
        )}

        <details className="mt-4 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
          <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-600">
            <CircleHelp size={14} aria-hidden="true" /> Why we ask
          </summary>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{entry.reason || whyWeAsk(entry.text)}</p>
        </details>
      </div>

      {trail.length > 0 && !isReview && (
        <p className="px-1 text-xs text-slate-400">
          {trail.length} question{trail.length === 1 ? "" : "s"} already addressed in this session. Use “Previous question” to change an earlier answer.
        </p>
      )}

      {queue.history.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white/80 p-4" aria-labelledby="answered-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="answered-heading" className="flex items-center gap-2 text-sm font-bold text-slate-800">
              <History size={15} aria-hidden="true" /> Answered or left open ({queue.history.length})
            </h2>
            <button type="button" onClick={() => setShowHistory((v) => !v)} className={QUIET_BTN} aria-expanded={showHistory}>
              {showHistory ? "Hide" : "Review answers"}
            </button>
          </div>
          {showHistory && (
            <ul className="mt-3 space-y-2">
              {queue.history.map((historyEntry) => (
                <li key={historyEntry.key} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-800">{historyEntry.text}</p>
                      <p className="mt-1 text-xs text-slate-600"><span className="font-semibold">Answer: </span>{displayAnswer(historyEntry)}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <Badge tone={historyEntry.deferred ? "amber" : "green"}>{historyEntry.deferred ? "Left open" : "Saved"}</Badge>
                      <button type="button" onClick={() => openReview(historyEntry)} disabled={disabled} className={QUIET_BTN}>Change answer</button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {queue.retiredCount > 0 && (
        <p className="px-1 text-xs text-slate-400">
          {queue.retiredCount} follow-up question{queue.retiredCount === 1 ? " was" : "s were"} automatically retired because your earlier answer made {queue.retiredCount === 1 ? "it" : "them"} not applicable.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/70 px-3.5 py-2.5 text-xs text-slate-500">
        <span>
          Answering as <strong className="text-slate-700">{me.user.name}</strong> · these are saved as your clarifications, not as client-authored evidence.
        </span>
        <span className="text-slate-400">Step 3 of 8 · {queue.active.length + queue.history.length - queue.retiredCount} relevant question{queue.active.length + queue.history.length - queue.retiredCount === 1 ? "" : "s"}</span>
      </div>
    </StepScaffold>
  );
}
