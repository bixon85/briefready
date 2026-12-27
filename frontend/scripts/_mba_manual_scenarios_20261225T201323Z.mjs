/**
 * Live manual-browser scenario audit for run MBA-20261225T201323Z.
 * Types the exact Section 5.1 / 5.2 / 5.3 prompts through the visible UI,
 * records the visible output and cross-checks the persisted analysis for
 * quote/offset grounding and expectation coverage. Synthetic inputs only.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE_URL || "http://localhost:3000";
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const RUN = "C:/Users/darak/Downloads/3rdhackthon project/briefready/artifacts/manual_browser_audit/MBA-20261225T201323Z";
const SHOTS = path.join(RUN, "screenshots");
const TRACES = path.join(RUN, "traces");

const LIVE_001 =
  "I want to create a website for my college project assessment. Students should be able to register, create a team, submit their project title, abstract, technology stack, GitHub repository link and final report PDF. Faculty evaluators should be able to view assigned projects, evaluate submissions using a marking rubric, add comments and request corrections. Students should be able to see their marks and feedback. The admin should manage departments, students, faculty evaluators, project deadlines and final results. The website should be modern, secure, easy to use and work properly on mobile phones. I want the first version ready before the next semester assessment.";
const LIVE_002 =
  "Create a simple and attractive website for managing college events. It should be fast and easy for everyone.";
const LIVE_003 =
  "Build a student attendance website. Teachers should record attendance every day. The first message says the system must support student login, but later the client says students must not log in and should only view attendance through a public roll-number page. The project must launch in 20 days, but the same request also says final delivery is 45 days from approval. Do not include facial recognition or GPS tracking in the first release.";
const LIVE_014 =
  "मुझे एक college project assessment website चाहिए. Students should be able to register, create a team and submit their project title and abstract. Faculty should evaluate submissions using a marking rubric and give feedback. The website should be secure and easy to use on mobile.";
const LIVE_BRANCH =
  "Build an online learning website where students can watch recorded lessons and attend live classes. Students should be able to download lessons for offline practice. Teachers can upload courses, create quizzes and view student progress.";

const results = { run_id: "MBA-20261225T201323Z", started_at: new Date().toISOString(), scenarios: {}, branch_flow: {}, runtime: { console_errors: [], page_errors: [], failed_requests: [] } };

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
page.setDefaultTimeout(30000);
let phase = "startup";
page.on("console", (m) => { if (m.type() === "error") results.runtime.console_errors.push({ phase, text: m.text() }); });
page.on("pageerror", (e) => results.runtime.page_errors.push({ phase, text: String(e) }));
page.on("requestfailed", (r) => results.runtime.failed_requests.push({ phase, method: r.method(), url: r.url(), failure: r.failure()?.errorText }));

const save = () => fs.writeFileSync(path.join(TRACES, "manual_scenarios.json"), JSON.stringify(results, null, 2));
const shot = async (name) => { await page.screenshot({ path: path.join(SHOTS, name), fullPage: false }); return name; };

async function apiGet(p) {
  return await page.evaluate(async (url) => {
    const r = await fetch(url, { credentials: "include" });
    return { status: r.status, body: await r.json().catch(() => null) };
  }, p);
}

function checkEvidence(original, reqs) {
  const out = { total: reqs.length, quote_present: 0, offsets_exact: 0, offsets_mismatch: [], quote_found_flag_true: 0, quote_found_flag_false: 0, confirmed: 0, unclear: 0, missing: 0, confirmed_without_quote: [], semantic: {}, conflicts_flagged: 0 };
  for (const r of reqs) {
    const st = (r.status || "").toLowerCase();
    if (st === "confirmed") out.confirmed += 1;
    if (st === "unclear") out.unclear += 1;
    if (st === "missing") out.missing += 1;
    if (r.conflict_flag) out.conflicts_flagged += 1;
    const sem = r.semantic_support || "unknown";
    out.semantic[sem] = (out.semantic[sem] || 0) + 1;
    if (r.quote) {
      out.quote_present += 1;
      if (r.quote_found) out.quote_found_flag_true += 1; else out.quote_found_flag_false += 1;
      const s = r.start_char, e = r.end_char;
      if (typeof s === "number" && typeof e === "number" && s >= 0 && e <= original.length) {
        const slice = original.slice(s, e);
        if (slice === r.quote) out.offsets_exact += 1;
        else out.offsets_mismatch.push({ id: r.id, quote: r.quote, slice, start: s, end: e });
      } else {
        out.offsets_mismatch.push({ id: r.id, quote: r.quote, start: s, end: e, note: "offsets missing or out of range" });
      }
      if (st === "confirmed" && !r.quote_found && !/reply|change set/i.test(r.reason || "")) out.confirmed_without_quote.push({ id: r.id, statement: r.statement, reason: r.reason });
    } else if (st === "confirmed") {
      out.confirmed_without_quote.push({ id: r.id, statement: r.statement, reason: r.reason });
    }
  }
  return out;
}

async function submitPrompt(key, title, client, text) {
  phase = key;
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("heading", { name: "New request" }).waitFor();
  await page.getByPlaceholder("e.g. Bakery e-commerce website").fill(title);
  await page.getByPlaceholder("Optional client or team name").fill(client);
  await page.getByLabel("Client brief").fill(text);
  const inputValue = await page.getByLabel("Client brief").inputValue();
  const createPromise = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/requests");
  await page.getByRole("button", { name: "Analyze request" }).click();
  const resp = await createPromise;
  const created = await resp.json();
  if (!resp.ok()) throw new Error(`create failed ${resp.status()}`);
  await page.getByRole("heading", { name: title }).waitFor({ timeout: 60000 });
  await page.waitForFunction(() => !document.body.innerText.includes("Loading request..."), null, { timeout: 60000 });
  await page.locator('[data-testid^="requirement-card-"]').first().waitFor({ timeout: 60000 });
  await page.waitForLoadState("networkidle");
  const analysis = (await apiGet(`/api/requests/${created.id}/analysis`)).body;
  const brief = (await apiGet(`/api/requests/${created.id}/brief`)).body;
  const dom = {
    title: await page.getByRole("heading", { name: title }).first().innerText(),
    card_counts: {
      confirmed: await page.getByTestId("requirement-card-confirmed").count(),
      unclear: await page.getByTestId("requirement-card-unclear").count(),
      missing: await page.getByTestId("requirement-card-missing").count(),
    },
    confirmed_statements: await page.getByTestId("requirement-card-confirmed").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim())),
    unclear_statements: await page.getByTestId("requirement-card-unclear").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim())),
    missing_statements: await page.getByTestId("requirement-card-missing").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim())),
    main_excerpt: (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 1600),
  };
  return { id: created.id, input_value_matches: inputValue === text, original_text: created.original_text, analysis, brief, dom };
}

try {
  // sign in
  phase = "auth";
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Sign in to BriefReady" }).waitFor();
  await page.getByTestId("demo-owner").click();
  await page.getByText("Turn your idea into a complete, working application.").waitFor();
  results.signed_in = true;

  // ---------------- LIVE-001
  const s1 = await submitPrompt("LIVE-001", "College Project Assessment Website", "Synthetic College Client", LIVE_001);
  await shot("live001_requirements_desktop.png");
  const reqs1 = s1.analysis.requirements || [];
  const conf1 = reqs1.filter((r) => r.status === "confirmed");
  const corpus1 = [s1.analysis.project_overview || "", ...conf1.map((r) => r.statement), ...(s1.analysis.roles || []).map((r) => JSON.stringify(r))].join(" ").toLowerCase();
  const expectedConcepts = [
    ["assessment website", /assessment/], ["student registration", /register/], ["team creation", /team/], ["project title", /project title/],
    ["abstract", /abstract/], ["technology stack", /technology stack/], ["github link", /github/], ["final report pdf", /report pdf|final report/],
    ["faculty view assigned projects", /assigned projects/], ["marking rubric", /rubric/], ["faculty comments", /comment/], ["request corrections", /correction/],
    ["students see marks", /marks/], ["students see feedback", /feedback/], ["admin departments", /department/], ["admin deadlines", /deadline/],
    ["final results", /final result/], ["mobile support", /mobile/],
  ].map(([name, re]) => ({ concept: name, found: re.test(corpus1) }));
  const unclearQuotes = (s1.analysis.findings || []).filter((f) => f.type === "vague_term" || /vague|timeline|unmeasur/i.test(f.type || "")).map((f) => ({ type: f.type, issue: f.issue || f.title, quote: f.trigger_text || (f.evidence || [])[0]?.quote || "" }));
  const qTexts1 = (s1.analysis.questions || []).map((q) => ({ id: q.id, text: q.text, priority: q.priority, rule_id: q.rule_id, status: q.status }));
  const forbidden = /payment|currency|shipping|gps|supplier|refund|payment gateway|bank synchron|razorpay|invoice|cart/i;
  const forbiddenQs1 = qTexts1.filter((q) => forbidden.test(q.text));
  // findings tab visible capture
  await page.getByRole("tab", { name: "Risk Radar", exact: true }).click();
  await page.waitForLoadState("networkidle");
  await shot("live001_radar_desktop.png");
  await page.getByRole("tab", { name: "Questions", exact: true }).click();
  await page.locator('[data-testid^="question-"]').first().waitFor();
  const questionsVisible = await page.locator('[data-testid^="question-q"]').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim()).filter(Boolean));
  await shot("live001_questions_desktop.png");
  // brief tab
  await page.getByTestId("tab-brief").click();
  await page.getByRole("heading", { name: "Scope Brief" }).waitFor();
  const briefVisible = (await page.locator(".brief-editor").innerText()).replace(/\s+/g, " ").slice(0, 1200);
  await shot("live001_brief_desktop.png");
  // mobile screenshot of LIVE-001 analysis
  await page.getByTestId("tab-requirements").click();
  await page.getByTestId("requirement-card-confirmed").first().waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const overflow390 = await page.evaluate(() => ({ innerWidth: window.innerWidth, docScrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth }));
  await shot("live001_requirements_mobile_390.png");
  await page.setViewportSize({ width: 1440, height: 900 });

  results.scenarios["LIVE-001"] = {
    title: "College Project Assessment Website", input: LIVE_001, request_id: s1.id,
    input_value_matches: s1.input_value_matches, original_preserved: s1.original_text === LIVE_001,
    summary: s1.analysis.summary, engine: s1.analysis.engine, validation_mode: s1.analysis.validation_mode,
    radar: s1.analysis.radar, radar_explanation: s1.analysis.radar_explanation,
    roles: s1.analysis.roles, dependencies: (s1.analysis.dependencies || []).length,
    findings_count: (s1.analysis.findings || []).length,
    findings: (s1.analysis.findings || []).map((f) => ({ id: f.id, type: f.type, dimension: f.dimension, issue: f.issue || f.title, severity: f.severity, quote: f.trigger_text || (f.evidence || [])[0]?.quote || "" })),
    unclear_vague: unclearQuotes,
    expected_concepts: expectedConcepts, expected_concepts_missing: expectedConcepts.filter((c) => !c.found).map((c) => c.concept),
    evidence: checkEvidence(LIVE_001, reqs1),
    questions: qTexts1, questions_visible_count: questionsVisible.length, forbidden_questions: forbiddenQs1,
    dom: s1.dom, brief_excerpt: briefVisible, brief_version: s1.brief?.version, brief_approved: s1.brief?.approved,
    mobile_390_overflow: overflow390,
  };
  save();

  // ---------------- LIVE-002
  const s2 = await submitPrompt("LIVE-002", "Vague College Events Website", "Synthetic Events Client", LIVE_002);
  await shot("live002_requirements_desktop.png");
  const reqs2 = s2.analysis.requirements || [];
  const q2 = (s2.analysis.questions || []).map((q) => q.text);
  const corpus2 = reqs2.map((r) => `${r.status}:${r.statement}`).join(" | ").toLowerCase();
  const invented = ["payment", "cart", "ticket", "qr", "email notification", "sms", "venue booking", "certificate", "sponsor", "food"].filter((w) => new RegExp(`confirmed:[^|]*${w}`).test(corpus2));
  results.scenarios["LIVE-002"] = {
    title: "Vague College Events Website", input: LIVE_002, request_id: s2.id,
    input_value_matches: s2.input_value_matches, original_preserved: s2.original_text === LIVE_002,
    summary: s2.analysis.summary, engine: s2.analysis.engine, radar: s2.analysis.radar,
    requirements: reqs2.map((r) => ({ status: r.status, statement: r.statement, quote: r.quote, quote_found: r.quote_found, reason: r.reason })),
    unclear_vague: (s2.analysis.findings || []).filter((f) => f.type === "vague_term" || /vague|unmeasur/i.test(f.type || "")).map((f) => ({ type: f.type, issue: f.issue || f.title, quote: f.trigger_text || "" })),
    evidence: checkEvidence(LIVE_002, reqs2), questions: q2, fabricated_confirmed_terms: invented,
    dom: s2.dom,
  };
  save();

  // ---------------- LIVE-003
  const s3 = await submitPrompt("LIVE-003", "Student Attendance Website Conflict", "Synthetic Attendance Client", LIVE_003);
  await shot("live003_requirements_desktop.png");
  const reqs3 = s3.analysis.requirements || [];
  const findings3 = (s3.analysis.findings || []).map((f) => ({ id: f.id, type: f.type, dimension: f.dimension, issue: f.issue || f.title, severity: f.severity, quote: f.trigger_text || (f.evidence || [])[0]?.quote || "", evidence: f.evidence || [] }));
  const conflictFindings3 = findings3.filter((f) => f.type === "conflict" || /conflict/i.test(f.dimension || "") || /conflict/i.test(f.type || ""));
  const loginReqs = reqs3.filter((r) => /login|log in/i.test(r.statement + " " + (r.quote || ""))).map((r) => ({ status: r.status, statement: r.statement, quote: r.quote, conflict_flag: r.conflict_flag, reason: r.reason }));
  const deadlineReqs = reqs3.filter((r) => /20 days|45 days|deadline|launch|delivery/i.test(r.statement + " " + (r.quote || ""))).map((r) => ({ status: r.status, statement: r.statement, quote: r.quote, conflict_flag: r.conflict_flag, reason: r.reason }));
  const exclusionReqs = reqs3.filter((r) => /facial|gps|tracking/i.test(r.statement + " " + (r.quote || ""))).map((r) => ({ status: r.status, statement: r.statement, quote: r.quote, reason: r.reason }));
  const confirmedExclusions = exclusionReqs.filter((r) => r.status === "confirmed");
  const qTexts3 = (s3.analysis.questions || []).map((q) => q.text);
  await page.getByRole("tab", { name: "Questions", exact: true }).click();
  await page.locator('[data-testid^="question-"]').first().waitFor();
  await shot("live003_questions_desktop.png");
  results.scenarios["LIVE-003"] = {
    title: "Student Attendance Website Conflict", input: LIVE_003, request_id: s3.id,
    input_value_matches: s3.input_value_matches, original_preserved: s3.original_text === LIVE_003,
    summary: s3.analysis.summary, engine: s3.analysis.engine,
    login_requirements: loginReqs, deadline_requirements: deadlineReqs, exclusion_requirements: exclusionReqs,
    confirmed_exclusion_count: confirmedExclusions.length,
    conflict_findings: conflictFindings3, all_findings: findings3,
    evidence: checkEvidence(LIVE_003, reqs3), questions: qTexts3,
    forbidden_questions: qTexts3.filter((t) => /payment|currency|shipping|supplier|refund|music|ecommerce|logistics|cart/i.test(t)),
    dom: s3.dom,
  };
  save();

  // ---------------- LIVE-014 multilingual
  const s14 = await submitPrompt("LIVE-014", "Multilingual College Assessment", "Synthetic Bilingual Client", LIVE_014);
  await shot("live014_requirements_desktop.png");
  const reqs14 = s14.analysis.requirements || [];
  results.scenarios["LIVE-014"] = {
    title: "Multilingual College Assessment", input: LIVE_014, request_id: s14.id,
    input_value_matches: s14.input_value_matches, original_preserved: s14.original_text === LIVE_014,
    language: s14.analysis.language, summary: s14.analysis.summary,
    evidence: checkEvidence(LIVE_014, reqs14),
    questions: (s14.analysis.questions || []).map((q) => ({ text: q.text, language: q.language, translated: q.translated, translation_note: q.translation_note })),
    dom: s14.dom,
  };
  save();

  // ---------------- LIVE-004/005/006 branching (live classes + offline)
  phase = "branch-flow";
  const sb = await submitPrompt("branch-flow", "Online Learning Live Classes", "Synthetic Learning Client", LIVE_BRANCH);
  await shot("live_branch_initial.png");
  const qb = (sb.analysis.questions || []).map((q) => ({ id: q.id, text: q.text, rule_id: q.rule_id, status: q.status }));
  const liveQ = qb.find((q) => /live class/i.test(q.text));
  const offlineQ = qb.find((q) => /offline/i.test(q.text));
  results.branch_flow = { request_id: sb.id, input: LIVE_BRANCH, questions: qb, live_question: liveQ || null, offline_question: offlineQ || null };

  async function answerQuestion(questionId, answer) {
    await page.getByTestId("tab-requirements").click();
    await page.getByRole("tab", { name: "Questions", exact: true }).click();
    const card = page.getByTestId(`question-${questionId}`);
    await card.waitFor({ timeout: 15000 });
    await card.scrollIntoViewIfNeeded();
    const input = card.locator('input[placeholder="Type an answer..."], textarea').first();
    await input.fill(answer);
    const saveResp = page.waitForResponse((r) => r.request().method() === "PATCH" && /\/api\/requests\/[^/]+\/questions\/[^/]+$/.test(new URL(r.url()).pathname));
    await card.getByLabel("Save answer").click();
    const r = await saveResp;
    await page.waitForLoadState("networkidle");
    return r.status();
  }
  if (liveQ && offlineQ) {
    const statusYes = await answerQuestion(liveQ.id, "Yes, include live classes in the first release.");
    await shot("live_branch_live_yes.png");
    const a1 = (await apiGet(`/api/requests/${sb.id}/analysis`)).body.questions;
    const afterYes = a1.filter((q) => q.parent_question_id === liveQ.id || q.id === liveQ.id).map((q) => ({ id: q.id, text: q.text, status: q.status, parent: q.parent_question_id, answer_branch: q.answer_branch, follow_up_state: q.follow_up_state }));
    const statusNo = await answerQuestion(offlineQ.id, "No, streaming only. No offline downloads.");
    await shot("live_branch_offline_no.png");
    const a2 = (await apiGet(`/api/requests/${sb.id}/analysis`)).body.questions;
    const offlineAfter = a2.find((q) => q.id === offlineQ.id);
    const liveAfterRe = await answerQuestion(liveQ.id, "No, recorded lessons only. No live classes.");
    await shot("live_branch_live_no.png");
    const a3 = (await apiGet(`/api/requests/${sb.id}/analysis`)).body.questions;
    const liveFinal = a3.find((q) => q.id === liveQ.id);
    const liveChildrenFinal = a3.filter((q) => q.parent_question_id === liveQ.id).map((q) => ({ id: q.id, text: q.text, status: q.status, follow_up_state: q.follow_up_state, retired_reason: q.retired_reason }));
    results.branch_flow.results = {
      live_yes_http: statusYes, after_yes: afterYes,
      offline_no_http: statusNo, offline_after_no: { status: offlineAfter?.status, resolved: offlineAfter?.resolved, follow_up_state: offlineAfter?.follow_up_state, retired_reason: offlineAfter?.retired_reason, answer_branch: offlineAfter?.answer_branch, answer_history_len: (offlineAfter?.answer_history || []).length },
      live_reanswer_no_http: liveAfterRe, live_final: { status: liveFinal?.status, resolved: liveFinal?.resolved, follow_up_state: liveFinal?.follow_up_state, retired_reason: liveFinal?.retired_reason, answer_branch: liveFinal?.answer_branch, answer_history_len: (liveFinal?.answer_history || []).length },
      live_children_final: liveChildrenFinal,
    };
  }
  save();
  results.finished_at = new Date().toISOString();
  save();
  console.log(JSON.stringify({ ok: true, scenarios: Object.keys(results.scenarios), branch: Object.keys(results.branch_flow.results || {}), runtime: { console_errors: results.runtime.console_errors.length, page_errors: results.runtime.page_errors.length, failed_requests: results.runtime.failed_requests.length } }, null, 2));
} catch (err) {
  results.fatal_error = String(err?.stack || err);
  try { await shot(`manual_failure_${phase}.png`); } catch {}
  save();
  console.error("MANUAL SCENARIO RUN FAILED at", phase, ":", err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
