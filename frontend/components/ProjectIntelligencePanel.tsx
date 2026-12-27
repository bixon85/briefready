"use client";

import { useEffect, useMemo, useState } from "react";
import { BadgeCheck, Check, Globe2, Loader2, RefreshCw, ShieldAlert, Sparkles, X } from "lucide-react";
import { api } from "@/lib/api";
import type { Analysis, RequestRecord } from "@/lib/types";

const DOMAIN_OPTIONS: { key: string; label: string }[] = [
  { key: "web_application", label: "Web application" },
  { key: "mobile_application", label: "Mobile application" },
  { key: "saas_platform", label: "SaaS platform" },
  { key: "ai_ml", label: "AI / machine learning" },
  { key: "data_engineering", label: "Data engineering" },
  { key: "api_backend", label: "API / backend service" },
  { key: "iot_embedded", label: "IoT / embedded" },
  { key: "robotics_automation", label: "Robotics / automation" },
  { key: "hardware_software", label: "Hardware + software product" },
  { key: "ecommerce", label: "E-commerce" },
  { key: "education_assessment", label: "Education / project assessment" },
  { key: "college_events", label: "College event management" },
  { key: "food_delivery", label: "Food delivery" },
  { key: "real_estate", label: "Real estate" },
  { key: "productivity", label: "Notes / productivity" },
  { key: "business", label: "Business application" },
  { key: "healthcare", label: "Healthcare technology" },
  { key: "fintech", label: "Fintech" },
  { key: "edtech", label: "Education technology" },
  { key: "enterprise_erp", label: "Enterprise / ERP" },
  { key: "cloud_devops", label: "Cloud / DevOps" },
  { key: "cybersecurity", label: "Cybersecurity" },
  { key: "blockchain", label: "Blockchain / distributed ledger" },
  { key: "desktop_application", label: "Desktop application" },
  { key: "research_data_science", label: "Research / data science" },
];

const LANGUAGE_LABEL: Record<string, string> = {
  en: "English",
  hi: "Hindi (हिन्दी)",
  mr: "Marathi (मराठी)",
  mixed: "Mixed / code-switched",
  hi_roman: "Romanised Hindi (Hinglish)",
};

function labelFor(code: string | undefined): string {
  if (!code) return "—";
  return LANGUAGE_LABEL[code] || code;
}

export function ProjectIntelligencePanel({
  request,
  analysis,
  canEdit,
  onAnalysisUpdated,
  notify,
}: {
  request: RequestRecord;
  analysis: Analysis;
  canEdit: boolean;
  onAnalysisUpdated: (analysis: Analysis | null, request?: RequestRecord) => void;
  notify: (message: string) => void;
}) {
  const language = analysis.language;
  const profile = analysis.project_profile;
  const [selectedDomain, setSelectedDomain] = useState(
    request.domain_override || profile?.domain_override || "",
  );
  const [confirmed, setConfirmed] = useState(Boolean(request.domain_confirmed ?? profile?.domain_confirmed));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setSelectedDomain(request.domain_override || profile?.domain_override || "");
    setConfirmed(Boolean(request.domain_confirmed ?? profile?.domain_confirmed));
    setError("");
  }, [request.id, request.domain_override, request.domain_confirmed, profile?.domain_override, profile?.domain_confirmed]);

  const requirements = analysis.requirements || [];
  const actorPairs = useMemo(() => {
    const seen = new Set<string>();
    const pairs: { actor: string; action: string; object: string; condition?: string }[] = [];
    for (const req of requirements) {
      if (!req.actor || !req.action) continue;
      const key = `${req.actor}|${req.action}|${req.object || ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ actor: req.actor, action: req.action, object: req.object || "", condition: req.condition });
    }
    return pairs;
  }, [requirements]);
  const conditions = useMemo(() => {
    const seen = new Set<string>();
    const rows: { statement: string; condition: string }[] = [];
    for (const req of requirements) {
      if (!req.condition || seen.has(req.condition)) continue;
      seen.add(req.condition);
      rows.push({ statement: req.statement, condition: req.condition });
    }
    return rows;
  }, [requirements]);
  const exclusions = useMemo(
    () => requirements.filter((req) => req.exclusion || req.type === "exclusion"),
    [requirements],
  );
  const translatedQuestions = (analysis.questions || []).filter((q) => q.translated).length;
  const fallbackQuestions = (analysis.questions || []).filter(
    (q) => q.translated === false && Boolean(language?.code) && language?.code !== "en",
  ).length;
  const detectedDomains = profile?.domains || [];
  const primaryLabel =
    detectedDomains.find((item) => item.key === profile?.primary_domain)?.label ||
    DOMAIN_OPTIONS.find((item) => item.key === profile?.primary_domain)?.label ||
    profile?.primary_domain ||
    "—";

  const saveProfile = async (override: string, confirmedFlag: boolean) => {
    if (!canEdit || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await api.confirmProjectProfile(request.id, {
        domain_override: override,
        domain_confirmed: confirmedFlag,
        reanalyze: true,
      });
      onAnalysisUpdated(result.analysis, result.request);
      notify(
        override
          ? `Domain profile set to ${DOMAIN_OPTIONS.find((item) => item.key === override)?.label || override} and re-analyzed`
          : `Domain profile confirmed (${primaryLabel}) and re-analyzed`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the domain profile");
    } finally {
      setSaving(false);
    }
  };

  const dirty =
    selectedDomain !== (request.domain_override || "") || confirmed !== Boolean(request.domain_confirmed);

  return (
    <section
      data-testid="intelligence-panel"
      className="mb-4 space-y-3 rounded-xl border border-line bg-white p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Language &amp; domain intelligence
          </p>
          <h2 className="mt-0.5 flex items-center gap-1.5 text-[15px] font-bold text-ink">
            <Globe2 size={15} className="text-indigo-500" /> {labelFor(language?.code)}
            <span className="text-slate-300">·</span>
            <Sparkles size={14} className="text-violet-500" /> {primaryLabel}
          </h2>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span
            data-testid="language-badge"
            className="rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-semibold text-indigo-700"
          >
            language: {language?.code || "—"}
          </span>
          <span
            data-testid="domain-badge"
            className="rounded-full bg-violet-50 px-2.5 py-1 text-[10px] font-semibold text-violet-700"
          >
            domain: {profile?.primary_domain || "—"}
          </span>
          {profile?.domain_override && (
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-700">
              override: {profile.domain_override}
            </span>
          )}
          <span
            className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
              request.domain_confirmed || profile?.domain_confirmed
                ? "bg-emerald-50 text-emerald-700"
                : "bg-slate-100 text-slate-500"
            }`}
          >
            {request.domain_confirmed || profile?.domain_confirmed ? "domain confirmed" : "domain not confirmed"}
          </span>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-line bg-slate-50/60 p-3">
          <p className="text-[9.5px] font-bold uppercase tracking-wide text-slate-400">Detected language</p>
          {language ? (
            <>
              <dl className="mt-1.5 grid grid-cols-[98px_1fr] gap-x-2 gap-y-1 text-[10.5px]">
                <dt className="text-slate-400">Code</dt>
                <dd className="font-medium text-slate-700">{language.code}</dd>
                {language.primary && (
                  <>
                    <dt className="text-slate-400">Primary</dt>
                    <dd className="font-medium text-slate-700">{labelFor(language.primary)}</dd>
                  </>
                )}
                <dt className="text-slate-400">Scripts</dt>
                <dd className="font-medium text-slate-700">{(language.scripts || []).join(", ") || "—"}</dd>
                <dt className="text-slate-400">Code-switched</dt>
                <dd className="font-medium text-slate-700">{language.mixed_language ? "Yes (mixed)" : "No"}</dd>
                <dt className="text-slate-400">Romanised</dt>
                <dd className="font-medium text-slate-700">{language.romanized ? "Yes" : "No"}</dd>
                <dt className="text-slate-400">Confidence</dt>
                <dd className="font-medium text-slate-700">
                  {typeof language.confidence === "number" ? `${Math.round(language.confidence * 100)}%` : "—"}
                </dd>
              </dl>
              <p className="mt-2 text-[10px] leading-relaxed text-slate-500">{language.note}</p>
            </>
          ) : (
            <p className="mt-1 text-[11px] text-slate-400">Language metadata is not available for this analysis.</p>
          )}
          <p className="mt-2 rounded-md bg-white px-2.5 py-1.5 text-[10px] leading-relaxed text-slate-500 ring-1 ring-line">
            Clarifying questions: <strong className="text-slate-700">{translatedQuestions}</strong> rendered in the
            detected language
            {translatedQuestions > 0 && ` (${labelFor(language?.primary || language?.code)})`}
            {fallbackQuestions > 0 && (
              <>
                ; <strong className="text-slate-700">{fallbackQuestions}</strong> shown in English with an explicit
                English fallback label
              </>
            )}
            ; no wording is invented when no vetted template exists. Original quotes and offsets always stay on the
            source text.
          </p>
        </div>

        <div className="rounded-lg border border-line bg-slate-50/60 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[9.5px] font-bold uppercase tracking-wide text-slate-400">Domain profile</p>
            {profile?.generic_fallback && (
              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-700">
                generic fallback
              </span>
            )}
          </div>
          {detectedDomains.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {detectedDomains.map((domain) => (
                <span
                  key={domain.key}
                  className={`rounded-md border px-2 py-1 text-[10.5px] font-medium ${
                    domain.key === profile?.primary_domain
                      ? "border-violet-200 bg-violet-50 text-violet-700"
                      : "border-line bg-white text-slate-600"
                  }`}
                >
                  {domain.label || domain.key}
                  {typeof domain.confidence === "number" && (
                    <span className="ml-1 text-[9px] text-slate-400">{Math.round(domain.confidence * 100)}%</span>
                  )}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-[11px] text-slate-400">No domain signals detected — using the generic profile.</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[10.5px] text-slate-500">
              Domain used
              <select
                value={selectedDomain}
                disabled={!canEdit || saving}
                data-testid="domain-select"
                onChange={(event) => setSelectedDomain(event.target.value)}
                className="h-7 max-w-[190px] rounded-lg border border-line bg-white px-1.5 text-[10.5px] text-slate-600 outline-none disabled:bg-slate-50"
              >
                <option value="">Automatic ({primaryLabel})</option>
                {DOMAIN_OPTIONS.map((option) => (
                  <option key={option.key} value={option.key}>{option.label}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-[10.5px] text-slate-600">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={!canEdit || saving}
                data-testid="domain-confirm"
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              I confirm this domain
            </label>
          </div>
          {error && (
            <p role="alert" className="mt-2 flex items-start gap-1.5 rounded-md bg-rose-50 p-2 text-[10.5px] text-rose-700">
              <X size={11} className="mt-0.5 shrink-0" /> {error}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canEdit || saving || !dirty}
              data-testid="domain-save"
              onClick={() => void saveProfile(selectedDomain, confirmed)}
              title={!canEdit ? "Your role cannot edit the project profile" : "Save the domain profile and re-run the analysis"}
              className="flex h-7 items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 text-[10.5px] font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
              {saving ? "Re-analyzing..." : "Save & re-analyze"}
            </button>
            {selectedDomain && (
              <button
                type="button"
                disabled={!canEdit || saving}
                onClick={() => {
                  setSelectedDomain("");
                  void saveProfile("", true);
                }}
                className="h-7 rounded-lg border border-line px-2.5 text-[10.5px] font-medium text-slate-500 hover:border-indigo-200 disabled:opacity-40"
              >
                Use automatic detection
              </button>
            )}
            {!canEdit && (
              <span className="text-[10px] text-slate-400">Read-only for your role — editors and owners can confirm or override the domain.</span>
            )}
            {canEdit && !dirty && !saving && (request.domain_confirmed || profile?.domain_confirmed) && (
              <span className="flex items-center gap-1 text-[10px] text-emerald-600">
                <BadgeCheck size={11} /> Confirmed by a user · changes re-run the analysis
              </span>
            )}
          </div>
        </div>
      </div>

      {(actorPairs.length > 0 || conditions.length > 0 || exclusions.length > 0) && (
        <div className="grid gap-3 border-t border-line pt-3 lg:grid-cols-3">
          <div>
            <p className="text-[9.5px] font-bold uppercase tracking-wide text-slate-400">
              Actor → action ({actorPairs.length})
            </p>
            {actorPairs.length === 0 ? (
              <p className="mt-1 text-[10.5px] text-slate-400">No explicit actor duties were extracted.</p>
            ) : (
              <ul className="mt-1.5 space-y-1">
                {actorPairs.slice(0, 8).map((pair, index) => (
                  <li key={`${pair.actor}-${pair.action}-${pair.object}-${index}`} className="text-[10.5px] leading-snug text-slate-600">
                    <span className="rounded bg-indigo-50 px-1 py-0.5 font-semibold text-indigo-700">{pair.actor}</span>{" "}
                    {pair.action}
                    {pair.object ? ` → ${pair.object}` : ""}
                    {pair.condition && <span className="text-[9.5px] text-slate-400"> (if {pair.condition})</span>}
                  </li>
                ))}
                {actorPairs.length > 8 && (
                  <li className="text-[10px] text-slate-400">+{actorPairs.length - 8} more</li>
                )}
              </ul>
            )}
          </div>
          <div>
            <p className="text-[9.5px] font-bold uppercase tracking-wide text-slate-400">
              Conditions ({conditions.length})
            </p>
            {conditions.length === 0 ? (
              <p className="mt-1 text-[10.5px] text-slate-400">No conditional requirements captured.</p>
            ) : (
              <ul className="mt-1.5 space-y-1">
                {conditions.slice(0, 5).map((row, index) => (
                  <li key={`${row.condition}-${index}`} className="text-[10.5px] leading-snug text-slate-600">
                    <span className="rounded bg-sky-50 px-1 py-0.5 font-semibold text-sky-700">if</span> {row.condition}
                    <span className="block text-[9.5px] text-slate-400">{row.statement}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <p className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wide text-slate-400">
              <ShieldAlert size={11} /> Exclusions ({exclusions.length})
            </p>
            {exclusions.length === 0 ? (
              <p className="mt-1 text-[10.5px] text-slate-400">No explicit exclusions or negated requirements.</p>
            ) : (
              <ul className="mt-1.5 space-y-1">
                {exclusions.slice(0, 5).map((req) => (
                  <li key={req.id} className="text-[10.5px] leading-snug text-slate-600">
                    <span className="mr-1 rounded bg-rose-50 px-1 py-0.5 font-semibold text-rose-700">excluded</span>
                    {req.statement.replace(/^Excluded:\s*/i, "")}
                    {req.quote && <span className="block text-[9.5px] text-slate-400">“{req.quote}”</span>}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1.5 text-[9.5px] text-slate-400">
              Excluded requests never enter confirmed scope and are listed under “Out of scope” in the brief.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
