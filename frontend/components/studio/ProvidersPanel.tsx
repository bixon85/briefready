"use client";

import { useCallback, useEffect, useState } from "react";
import { studioApi } from "@/lib/studio-api";
import { Badge, Button, Card, ErrorText, Notice, Spinner } from "./ui";

const TASK_LABELS: Record<string, string> = {
  requirement_extraction: "Requirement extraction",
  evidence_reasoning: "Evidence reasoning",
  conflict_analysis: "Conflict analysis",
  clarification_questions: "Clarification questions",
  srs_sections: "SRS sections",
  master_prompts: "Master prompts",
  architecture_planning: "Architecture planning",
  initial_scaffold: "Initial scaffold",
  incremental_edit: "Incremental edit",
  refactoring: "Refactoring",
  auto_fix: "Auto-fix",
  summaries_chat: "Summaries / chat",
};

export function ProvidersPanel() {
  const [data, setData] = useState<any | null>(null);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [models, setModels] = useState<Record<string, string[]>>({});
  const [testResults, setTestResults] = useState<Record<string, any>>({});
  const [settingsDraft, setSettingsDraft] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await studioApi.getProviders();
      setData(result);
      setSettingsDraft(result.settings || {});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load provider settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (label: string, fn: () => Promise<any>, success?: string) => {
    setBusy(label);
    setError("");
    setNotice("");
    try {
      const result = await fn();
      if (success) setNotice(success);
      await load();
      return result;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
      return null;
    } finally {
      setBusy("");
    }
  };

  const testProvider = async (provider: string, mode: string) => {
    const result = await run(`test:${provider}:${mode}`, () => studioApi.testProvider(provider, mode));
    if (result) setTestResults((prev) => ({ ...prev, [`${provider}:${mode}`]: result }));
  };

  const fetchModels = async (provider: string) => {
    const result = await run(`models:${provider}`, () => studioApi.providerModels(provider));
    if (result?.ok) setModels((prev) => ({ ...prev, [provider]: result.models || [] }));
  };

  const saveKey = (provider: string) => run(`save:${provider}`, async () => {
    const saved = await studioApi.saveCredential(provider, keys[provider] || "", false);
    setKeys((prev) => ({ ...prev, [provider]: "" }));
    return saved;
  }, "Credential encrypted and saved server-side. Full keys are never returned.");

  const deleteKey = (provider: string) => run(`delete:${provider}`, () => studioApi.deleteCredential(provider), "Stored credential removed.");

  const saveSettings = () => run("settings", () => studioApi.patchAiSettings({
    routing_mode: settingsDraft.routing_mode,
    default_provider: settingsDraft.default_provider,
    fallback_provider: settingsDraft.fallback_provider || "",
    allow_cross_privacy_fallback: Boolean(settingsDraft.allow_cross_privacy_fallback),
    enabled: settingsDraft.enabled,
    priority: settingsDraft.priority,
    models: settingsDraft.models,
    task_routes: settingsDraft.task_routes || {},
  }), "Routing settings saved.");

  const updateTaskRoute = (task: string, field: "provider" | "model", value: string) => {
    setSettingsDraft((prev: any) => ({
      ...prev,
      task_routes: {
        ...(prev.task_routes || {}),
        [task]: { ...((prev.task_routes || {})[task] || {}), [field]: value },
      },
    }));
  };

  if (loading && !data) return <Spinner label="Loading AI provider settings…" />;
  if (!data) return <ErrorText error={error || "Provider settings unavailable"} />;

  const providers: any[] = data.providers || [];
  const tasks: string[] = data.tasks || [];
  const providerNames = providers.map((p) => p.provider);

  return (
    <div className="space-y-4">
      <Card title="AI Provider Settings" subtitle="Server-side adapters for Gemini, OpenAI, Groq, xAI and Ollama. Secrets never reach the browser.">
        <ErrorText error={error} />
        {notice && <div className="mb-3"><Notice tone="green">{notice}</Notice></div>}
        <Notice tone="indigo">
          Cloud providers receive project text only when selected or allowed by routing policy. Keys are encrypted at rest with a key stored outside the database; only a masked suffix is shown.
        </Notice>
      </Card>

      <Card title="Automatic Failover &amp; Provider Health" subtitle="Priority chain, persistent health metrics, cooldowns and failover history (Gemini → OpenAI → Groq → deterministic).">
        {(() => {
          const orch = data.orchestrator || {};
          const metrics = orch.providers || {};
          const priority: string[] = orch.priority || settingsDraft.priority || ["gemini", "openai", "groq"];
          const history: any[] = orch.failover_history || [];
          return (
            <div className="space-y-3 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-700">Priority:</span>
                {priority.map((name, index) => (
                  <Badge key={name} tone={metrics[name]?.enabled === false ? "red" : "indigo"}>
                    {index + 1}. {name}
                  </Badge>
                ))}
                <Badge tone="slate">4. deterministic</Badge>
              </div>
              <div className="flex flex-wrap gap-3">
                <span>Active provider: <strong className="text-slate-800">{orch.active_provider || "none"}</strong></span>
                <span>Current selection: <strong className="text-slate-800">{orch.current_provider_selection || "standby"}</strong></span>
                <span>Deterministic fallback: <strong className="text-slate-800">{orch.deterministic_fallback_status || "standby"}</strong></span>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="border-b px-2.5 py-2 font-semibold">Provider</th>
                      <th className="border-b px-2.5 py-2 font-semibold">Availability</th>
                      <th className="border-b px-2.5 py-2 font-semibold">Requests / OK / Fail</th>
                      <th className="border-b px-2.5 py-2 font-semibold">Latency (avg / last ms)</th>
                      <th className="border-b px-2.5 py-2 font-semibold">Last error</th>
                      <th className="border-b px-2.5 py-2 font-semibold">Cooldown until</th>
                    </tr>
                  </thead>
                  <tbody>
                    {priority.map((name) => {
                      const m = metrics[name] || {};
                      return (
                        <tr key={name} className="border-b border-slate-100 last:border-0">
                          <td className="px-2.5 py-1.5 font-mono">{name}</td>
                          <td className="px-2.5 py-1.5"><Badge tone={m.availability === "healthy" ? "green" : m.availability === "disabled" ? "red" : "amber"}>{m.availability || "unknown"}</Badge></td>
                          <td className="px-2.5 py-1.5">{m.request_count || 0} / {m.successes || 0} / {m.failures || 0}</td>
                          <td className="px-2.5 py-1.5">{m.latency_ms_avg ?? 0} / {m.latency_ms_last ?? 0}</td>
                          <td className="px-2.5 py-1.5 font-mono text-[10px]">{m.last_error_category || "—"}{m.admin_alert ? " · admin alert" : ""}</td>
                          <td className="px-2.5 py-1.5 text-[10px]">{m.cooldown_until ? new Date(m.cooldown_until).toLocaleTimeString() : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {priority.filter((name) => metrics[name]?.admin_alert).map((name) => (
                <Notice key={name} tone="red">{metrics[name].admin_alert}</Notice>
              ))}
              {history.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2 text-[10px]">
                  <div className="mb-1 font-semibold text-slate-600">Recent failover events</div>
                  {history.slice(-12).reverse().map((entry, i) => (
                    <div key={`${entry.at}-${i}`} className="border-b border-slate-200/70 py-1 last:border-0">
                      <span className="font-mono">{entry.provider}</span> · {entry.action} · {entry.error_category || "ok"} · {entry.latency_ms} ms · {new Date(entry.at).toLocaleTimeString()}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {providers.map((provider) => {
          const health = testResults[`${provider.provider}:health`] || provider.last_health;
          const structured = testResults[`${provider.provider}:structured`];
          const streaming = testResults[`${provider.provider}:stream`];
          return (
            <Card
              key={provider.provider}
              title={provider.name}
              subtitle={provider.local ? "Local provider — no external API key required" : "Cloud provider — API key required"}
              actions={
                <Badge tone={provider.configured ? "green" : "amber"}>{provider.configured ? "Configured" : "Not configured"}</Badge>
              }
            >
              <div className="space-y-2 text-xs text-slate-600">
                <div className="flex items-center justify-between"><span>Enabled</span><Badge tone={provider.enabled ? "green" : "slate"}>{provider.enabled ? "yes" : "no"}</Badge></div>
                <div className="flex items-center justify-between gap-2"><span>Default model</span><span className="truncate font-mono text-[11px] text-slate-700">{provider.default_model}</span></div>
                <div className="flex items-center justify-between gap-2"><span>Base URL</span><span className="truncate font-mono text-[10px] text-slate-500">{provider.base_url}</span></div>
                <div className="flex items-center justify-between"><span>Key source</span><Badge tone={provider.key_source === "missing" ? "amber" : "indigo"}>{provider.key_source}</Badge></div>
                {provider.key_masked && <div className="flex items-center justify-between"><span>Key</span><span className="font-mono text-[11px]">{provider.key_masked}</span></div>}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {Object.entries(provider.capabilities || {}).map(([key, value]) => (
                    <Badge key={key} tone={value ? "green" : "slate"}>{key}: {value ? "yes" : "no"}</Badge>
                  ))}
                </div>
                {health && (
                  <div className={`rounded-lg border px-2.5 py-2 text-[11px] ${health.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">Health check: {health.ok ? "OK" : "unavailable"}</span>
                      {health.checked_at && <span className="text-[10px] opacity-70">{new Date(health.checked_at).toLocaleString()}</span>}
                    </div>
                    <p className="mt-1 break-words">{health.error || health.text || "Reachable"}</p>
                  </div>
                )}
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => testProvider(provider.provider, "health")} disabled={busy === `test:${provider.provider}:health`}>Test connection</Button>
                <Button variant="secondary" onClick={() => testProvider(provider.provider, "structured")} disabled={busy === `test:${provider.provider}:structured` || !provider.configured}>Test structured</Button>
                <Button variant="secondary" onClick={() => testProvider(provider.provider, "stream")} disabled={busy === `test:${provider.provider}:stream` || !provider.configured}>Test streaming</Button>
                <Button variant="ghost" onClick={() => fetchModels(provider.provider)} disabled={busy === `models:${provider.provider}` || !provider.configured}>List models</Button>
              </div>
              {(structured || streaming) && (
                <div className="mt-2 space-y-1 text-[10px]">
                  {structured && <p className={structured.ok ? "text-emerald-700" : "text-amber-700"}>Structured: {structured.ok ? "OK" : structured.error}</p>}
                  {streaming && <p className={streaming.ok ? "text-emerald-700" : "text-amber-700"}>Streaming: {streaming.ok ? `OK (${(streaming.text || "").slice(0, 60)})` : streaming.error}</p>}
                </div>
              )}
              {models[provider.provider]?.length > 0 && (
                <div className="mt-2 max-h-24 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2">
                  {models[provider.provider].map((model) => (
                    <button
                      key={model}
                      onClick={() => setSettingsDraft((prev: any) => ({ ...prev, models: { ...(prev.models || {}), [provider.provider]: model } }))}
                      className="block w-full truncate rounded px-1.5 py-0.5 text-left font-mono text-[10px] text-slate-600 hover:bg-white"
                    >
                      {model}
                    </button>
                  ))}
                </div>
              )}

              {!provider.local && (
                <div className="mt-3 border-t border-slate-100 pt-3">
                  {provider.key_source === "encrypted_store" ? (
                    <div className="flex items-center gap-2">
                      <span className="flex-1 text-[11px] text-slate-500">Stored encrypted. Delete to remove it.</span>
                      <Button variant="danger" onClick={() => deleteKey(provider.provider)} disabled={busy === `delete:${provider.provider}`}>Delete key</Button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <input
                        type="password"
                        value={keys[provider.provider] || ""}
                        onChange={(event) => setKeys((prev) => ({ ...prev, [provider.provider]: event.target.value }))}
                        placeholder={`${provider.name} API key`}
                        autoComplete="off"
                        className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs outline-none focus:border-indigo-400"
                      />
                      <Button onClick={() => saveKey(provider.provider)} disabled={busy === `save:${provider.provider}` || !(keys[provider.provider] || "").trim()}>Save key</Button>
                    </div>
                  )}
                  {provider.key_source === "environment" && <p className="mt-1 text-[10px] text-slate-400">An environment variable is currently providing this key.</p>}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      <Card title="Routing policy" subtitle="Manual, automatic or local-only. Task routes are only used in automatic mode.">
        <div className="grid gap-3 md:grid-cols-3">
          <label className="text-xs text-slate-600">
            <span className="mb-1 block font-semibold">Routing mode</span>
            <select
              value={settingsDraft.routing_mode || "local_only"}
              onChange={(event) => setSettingsDraft((prev: any) => ({ ...prev, routing_mode: event.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none focus:border-indigo-400"
            >
              {(data.routing_modes || []).map((mode: string) => <option key={mode} value={mode}>{mode.replace("_", " ")}</option>)}
            </select>
          </label>
          <label className="text-xs text-slate-600">
            <span className="mb-1 block font-semibold">Default provider</span>
            <select
              value={settingsDraft.default_provider || "ollama"}
              onChange={(event) => setSettingsDraft((prev: any) => ({ ...prev, default_provider: event.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none focus:border-indigo-400"
            >
              {providerNames.map((name: string) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <label className="text-xs text-slate-600">
            <span className="mb-1 block font-semibold">Fallback provider</span>
            <select
              value={settingsDraft.fallback_provider || ""}
              onChange={(event) => setSettingsDraft((prev: any) => ({ ...prev, fallback_provider: event.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none focus:border-indigo-400"
            >
              <option value="">None</option>
              {providerNames.map((name: string) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap gap-3">
          {providers.map((provider) => (
            <label key={provider.provider} className="flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={Boolean((settingsDraft.enabled || {})[provider.provider])}
                onChange={(event) => setSettingsDraft((prev: any) => ({ ...prev, enabled: { ...(prev.enabled || {}), [provider.provider]: event.target.checked } }))}
              />
              Enable {provider.provider}
            </label>
          ))}
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={Boolean(settingsDraft.allow_cross_privacy_fallback)}
              onChange={(event) => setSettingsDraft((prev: any) => ({ ...prev, allow_cross_privacy_fallback: event.target.checked }))}
            />
            Allow local↔cloud fallback
          </label>
        </div>

        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead className="bg-slate-50 text-slate-500">
              <tr><th className="border-b border-slate-200 px-2.5 py-2 font-semibold">Task</th><th className="border-b border-slate-200 px-2.5 py-2 font-semibold">Provider</th><th className="border-b border-slate-200 px-2.5 py-2 font-semibold">Model override</th></tr>
            </thead>
            <tbody>
              {tasks.map((task) => {
                const route = (settingsDraft.task_routes || {})[task] || {};
                return (
                  <tr key={task} className="border-b border-slate-100 last:border-0">
                    <td className="px-2.5 py-1.5 text-slate-700">{TASK_LABELS[task] || task}</td>
                    <td className="px-2.5 py-1.5">
                      <select value={route.provider || ""} onChange={(event) => updateTaskRoute(task, "provider", event.target.value)} className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px]">
                        <option value="">Default</option>
                        {providerNames.map((name: string) => <option key={name} value={name}>{name}</option>)}
                      </select>
                    </td>
                    <td className="px-2.5 py-1.5">
                      <input value={route.model || ""} onChange={(event) => updateTaskRoute(task, "model", event.target.value)} placeholder="default" className="w-full rounded-md border border-slate-200 px-2 py-1 text-[11px]" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500">Model names are validated against the provider only when you click “List models” or test the provider.</p>
          <Button onClick={saveSettings} disabled={busy === "settings"}>{busy === "settings" ? "Saving…" : "Save routing settings"}</Button>
        </div>
      </Card>
    </div>
  );
}
