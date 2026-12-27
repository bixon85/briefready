import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE_URL || "http://localhost:3000";
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const RUN_DIR = process.env.MBA_RUN_DIR;
if (!RUN_DIR) throw new Error("MBA_RUN_DIR required");
const SHOTS = path.join(RUN_DIR, "screenshots");
const TRACES = path.join(RUN_DIR, "traces");
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(TRACES, { recursive: true });
const OUTPUT = process.env.AUDIT_OUTPUT || "lead_multilingual_live.json";
const SHOT_PREFIX = process.env.AUDIT_SHOT_PREFIX || "lead_live014";

const PROMPTS = {
  hi_mixed:
    "स्कूल के लिए एक management system चाहिए. Teachers हर दिन attendance दर्ज करेंगे. Students अपने results देख सकेंगे. Admin users और courses manage करेगा. Parents को SMS notification मिलेगा. ऑनलाइन फी भरणा नको आहे. Launch in 30 days.",
  mr_mixed:
    "आम्हाला college event management system हवी आहे. Teachers attendance mark करतील. Students events view करू शकतील. Admin users आणि events manage करेल. Parents ला SMS notification मिळेल. Online fee payment नको आहे. Launch in 30 days.",
};

const report = {
  started_at: new Date().toISOString(),
  base_url: BASE,
  prompts: PROMPTS,
  projects: [],
  console_errors: [],
  page_errors: [],
  failed_requests: [],
  checks: {},
};

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
page.setDefaultTimeout(30000);
page.on("console", (m) => { if (m.type() === "error") report.console_errors.push({ text: m.text() }); });
page.on("pageerror", (e) => report.page_errors.push(String(e)));
page.on("requestfailed", (r) => report.failed_requests.push({ url: r.url(), failure: r.failure()?.errorText }));

async function api(p) {
  return await page.evaluate(async (p) => {
    const r = await fetch(p, { credentials: "include" });
    let body = null;
    try { body = await r.json(); } catch {}
    return { status: r.status, body };
  }, p);
}
async function shot(name) { await page.screenshot({ path: path.join(SHOTS, name), fullPage: false }); }
function codepointSlice(text, start, end) { return Array.from(text).slice(start, end).join(""); }

function verifyOffsets(raw, analysis) {
  const issues = [];
  let checkedReq = 0;
  let checkedEvidence = 0;
  for (const req of analysis.requirements || []) {
    if (req.quote) {
      if (Number.isInteger(req.start_char) && Number.isInteger(req.end_char)) {
        checkedReq += 1;
        const actual = codepointSlice(raw, req.start_char, req.end_char);
        if (actual !== req.quote) issues.push({ kind: "requirement", id: req.id, quote: req.quote, actual, start: req.start_char, end: req.end_char });
      } else {
        issues.push({ kind: "requirement_missing_offsets", id: req.id, status: req.status });
      }
    }
    for (const ev of req.evidence || []) {
      if (ev.quote) {
        const s = Number.isInteger(ev.start) ? ev.start : ev.start_char;
        const e = Number.isInteger(ev.end) ? ev.end : ev.end_char;
        if (Number.isInteger(s) && Number.isInteger(e)) {
          checkedEvidence += 1;
          const actual = codepointSlice(raw, s, e);
          if (actual !== ev.quote) issues.push({ kind: "requirement_evidence", quote: ev.quote, actual, start: s, end: e });
        }
      }
    }
  }
  for (const finding of analysis.findings || []) {
    for (const ev of finding.evidence || []) {
      if (ev.quote) {
        const s = Number.isInteger(ev.start) ? ev.start : ev.start_char;
        const e = Number.isInteger(ev.end) ? ev.end : ev.end_char;
        if (Number.isInteger(s) && Number.isInteger(e)) {
          checkedEvidence += 1;
          const actual = codepointSlice(raw, s, e);
          if (actual !== ev.quote) issues.push({ kind: "finding_evidence", quote: ev.quote, actual, start: s, end: e });
        }
      }
    }
  }
  return { checked_requirement_slices: checkedReq, checked_evidence_slices: checkedEvidence, mismatches: issues };
}

async function createProject(title, prompt) {
  await page.getByRole("button", { name: "New", exact: true }).first().click();
  await page.getByRole("heading", { name: "New request" }).waitFor();
  await page.getByPlaceholder("e.g. Bakery e-commerce website").fill(title);
  await page.getByPlaceholder("Optional client or team name").fill("Synthetic Bilingual Client (example.test)");
  const brief = page.getByLabel("Client brief");
  await brief.fill(prompt);
  const typed = await brief.inputValue();
  if (typed !== prompt) throw new Error("Unicode prompt did not match in intake textarea");
  const created = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/requests");
  await page.getByRole("button", { name: "Analyze request" }).click();
  const cr = await created;
  const cj = await cr.json();
  await page.getByRole("heading", { name: title }).waitFor({ timeout: 60000 });
  await page.getByTestId("requirement-card-confirmed").first().waitFor({ timeout: 60000 });
  await page.waitForLoadState("networkidle");
  return { id: cj.id, create_status: cr.status(), creation_echo: cj.original_text };
}

try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByTestId("demo-owner").click();
  await page.getByText("Turn your idea into a complete, working application.").waitFor();

  for (const [key, prompt] of Object.entries(PROMPTS)) {
    const title = key === "hi_mixed" ? "LEAD LIVE-014 Mixed Hindi-Unicode" : "LEAD LIVE-014 Mixed Marathi-Unicode";
    const proj = await createProject(title, prompt);
    const reqApi = await api(`/api/requests/${proj.id}`);
    const analysisApi = await api(`/api/requests/${proj.id}/analysis`);
    const raw = reqApi.body?.original_text || "";
    const a = analysisApi.body || {};
    const lang = a.language || {};
    const offsets = verifyOffsets(raw, a);
    const questions = a.questions || [];
    const translated = questions.filter((q) => q.translated === true);
    const fallback = questions.filter((q) => q.translated === false);
    const project = {
      key, title, id: proj.id, api_statuses: { request: reqApi.status, analysis: analysisApi.status },
      create_status: proj.create_status,
      creation_echo_exact: proj.creation_echo === prompt,
      stored_original_exact: raw === prompt,
      stored_length: raw.length,
      language: lang,
      project_profile: a.project_profile ? { primary_domain: a.project_profile.primary_domain, domains: a.project_profile.domains, language: a.project_profile.language, language_primary: a.project_profile.language_primary } : null,
      requirement_count: (a.requirements || []).length,
      findings_count: (a.findings || []).length,
      questions_total: questions.length,
      translated_count: translated.length,
      fallback_count: fallback.length,
      offsets,
    };
    report.checks[`${key}_intake_echo_exact`] = project.creation_echo_exact && project.stored_original_exact;
    report.checks[`${key}_detected_mixed_script`] = lang.code === "mixed" && lang.mixed_language === true && (lang.scripts || []).some((s) => /devanagari/i.test(s)) && (lang.scripts || []).some((s) => /latin/i.test(s));
    report.checks[`${key}_detected_primary_devanagari`] = ["hi", "mr"].includes(lang.primary);
    report.checks[`${key}_offset_mismatches_zero`] = offsets.mismatches.length === 0 && offsets.checked_requirement_slices > 0;
    report.checks[`${key}_has_translated_and_fallback_questions`] = translated.length > 0 && fallback.length > 0;

    // Requirements panel + Intelligence metadata
    await page.getByTestId("tab-requirements").click();
    await page.getByTestId("requirement-card-confirmed").first().waitFor();
    await page.waitForLoadState("networkidle");
    const intel = page.getByTestId("intelligence-panel");
    await intel.waitFor();
    const intelText = (await intel.innerText()).replace(/\s+/g, " ");
    const langBadge = (await page.getByTestId("language-badge").innerText()).trim();
    const domainBadge = (await page.getByTestId("domain-badge").innerText()).trim();
    const reqText = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    project.ui = {
      language_badge: langBadge,
      domain_badge: domainBadge,
      intel_excerpt: intelText.slice(0, 1500),
      intel_shows_devanagari: /Devanagari/i.test(intelText),
      intel_shows_latin: /Latin script/i.test(intelText),
      intel_shows_code_switched_yes: /Code-switched\s*Yes \(mixed\)/i.test(intelText),
      intel_label_uses_hinglish_for_devanagari_mix: /Hinglish/i.test(intelText),
      question_translation_summary: intelText.match(/Clarifying questions:.*$/i)?.[0] || "",
      requirements_ui_has_devanagari: /[\u0900-\u097F]/.test(reqText),
    };
    await shot(`${SHOT_PREFIX}_${key}_01_requirements.png`);

    // Source tab preserves exact Unicode
    await page.getByTestId("tab-source").click();
    await page.waitForTimeout(400);
    const sourceText = await page.locator("main").innerText();
    project.ui.source_exact_visible = sourceText.includes(prompt);
    project.ui.source_excerpt = sourceText.replace(/\s+/g, " ").slice(0, 600);
    report.checks[`${key}_original_visible_exact_ui`] = project.ui.source_exact_visible;
    await shot(`${SHOT_PREFIX}_${key}_02_source.png`);

    // Questions tab: vetted translation used and English fallback labelled
    await page.getByTestId("tab-requirements").click();
    await page.getByRole("tab", { name: "Questions", exact: true }).click();
    await page.locator('div[data-testid^="question-"]').first().waitFor();
    await page.waitForTimeout(600);
    const qCards = [];
    for (const q of questions) {
      const card = page.getByTestId(`question-${q.id}`);
      await card.waitFor();
      const badge = card.locator(`[data-testid="question-language-badge-${q.id}"]`);
      const badgeCount = await badge.count();
      const badgeText = badgeCount ? (await badge.innerText()).replace(/\s+/g, " ").trim() : "";
      const text = (await card.innerText()).replace(/\s+/g, " ");
      qCards.push({
        id: q.id,
        language: q.language,
        translated: q.translated,
        translation_note: q.translation_note,
        expected_text: q.text,
        text_shown: text.includes(q.text),
        badge_present: badgeCount > 0,
        badge_text: badgeText,
        card_excerpt: text.slice(0, 420),
      });
    }
    project.ui.question_cards = qCards;
    const translatedCards = qCards.filter((q) => q.translated === true);
    const fallbackCards = qCards.filter((q) => q.translated === false);
    project.ui.translated_cards_show_badge = translatedCards.length > 0 && translatedCards.every((q) => q.badge_present && /translated/i.test(q.badge_text));
    project.ui.translated_cards_show_text = translatedCards.every((q) => q.text_shown);
    project.ui.fallback_cards_labelled_english_fallback = fallbackCards.length > 0 && fallbackCards.every((q) => q.badge_present && /English fallback/i.test(q.badge_text));
    project.ui.fallback_cards_show_english_text = fallbackCards.every((q) => q.text_shown);
    report.checks[`${key}_translated_questions_visible_as_translated`] = project.ui.translated_cards_show_badge && project.ui.translated_cards_show_text;
    report.checks[`${key}_untranslated_questions_labelled_english_fallback`] = project.ui.fallback_cards_labelled_english_fallback && project.ui.fallback_cards_show_english_text;
    report.checks[`${key}_intelligence_label_sensible_not_hinglish_for_non_romanized_mix`] = !project.ui.intel_label_uses_hinglish_for_devanagari_mix;
    await shot(`${SHOT_PREFIX}_${key}_03_questions.png`);

    report.projects.push(project);
  }

  report.passed_checks = Object.values(report.checks).filter(Boolean).length;
  report.failed_checks = Object.entries(report.checks).filter(([, v]) => !v).map(([k]) => k);
  report.passed = report.failed_checks.length === 0;
} catch (err) {
  report.fatal_error = String(err?.stack || err);
  report.passed = false;
  try { await shot(`${SHOT_PREFIX}_failure.png`); } catch {}
} finally {
  report.finished_at = new Date().toISOString();
  fs.writeFileSync(path.join(TRACES, OUTPUT), JSON.stringify(report, null, 2));
  await browser.close();
}
console.log(JSON.stringify({ passed: report.passed, failed_checks: report.failed_checks || [], fatal_error: report.fatal_error || null, checks: report.checks }, null, 2));
process.exit(report.passed ? 0 : 1);
