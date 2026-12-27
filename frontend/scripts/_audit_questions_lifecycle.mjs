import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE_URL || "http://localhost:3000";
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const RUN_DIR = process.env.MBA_RUN_DIR;
if (!RUN_DIR) throw new Error("MBA_RUN_DIR required");
const SHOTS = path.join(RUN_DIR, "screenshots");
const TRACES = path.join(RUN_DIR, "traces");
const OUTPUT = process.env.AUDIT_OUTPUT || "lead_questions_lifecycle.json";
const PREFIX = process.env.AUDIT_SHOT_PREFIX || "";
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(TRACES, { recursive: true });

const MELODY = "Build a music learning application for beginners who want to learn guitar and keyboard. Students should be able to browse lessons, watch or listen to lesson media, save their favourite lessons, track their daily practice sessions and see their learning progress. Teachers should be able to upload lessons and organize them by instrument and difficulty level. The application should work well on mobile devices.";
const TITLE_YES = "LEAD LIVE-004-006 MelodyLearn Conditional";
const TITLE_NO = "LEAD LIVE-005 MelodyLearn NO Retirement";
const report = { started_at: new Date().toISOString(), prompts: { MELODY }, checks: {}, requests: {}, console_errors: [], page_errors: [], failed_requests: [] };

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ["clipboard-read", "clipboard-write"] });
const page = await context.newPage();
page.setDefaultTimeout(30000);
page.on("console", (m) => { if (m.type() === "error") report.console_errors.push(m.text()); });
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
async function shot(name) { await page.screenshot({ path: path.join(SHOTS, `${PREFIX}${name}`) }); }
async function openProject(title) {
  await page.goto(BASE, { waitUntil: "networkidle" });
  const homeVisible = await page.getByText("Turn your idea into a complete, working application.").isVisible().catch(() => false);
  if (!homeVisible) {
    const login = await page.getByRole("heading", { name: "Sign in to BriefReady" }).isVisible().catch(() => false);
    if (login) await page.getByTestId("demo-owner").click();
  }
  await page.getByText("Turn your idea into a complete, working application.").waitFor();
  await page.locator("aside button").filter({ hasText: title }).first().click();
  await page.getByRole("heading", { name: title }).waitFor();
  await page.getByTestId("tab-requirements").click();
  await page.getByRole("tab", { name: "Questions", exact: true }).click();
  await page.locator('input[placeholder="Type an answer..."]').first().waitFor();
}
async function createProject(title, prompt) {
  await page.getByRole("button", { name: "New", exact: true }).first().click();
  await page.getByRole("heading", { name: "New request" }).waitFor();
  await page.getByPlaceholder("e.g. Bakery e-commerce website").fill(title);
  await page.getByPlaceholder("Optional client or team name").fill("Synthetic Learner (example.test)");
  await page.getByLabel("Client brief").fill(prompt);
  const created = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/requests");
  await page.getByRole("button", { name: "Analyze request" }).click();
  const cr = await created;
  const cj = await cr.json();
  await page.getByRole("heading", { name: title }).waitFor({ timeout: 60000 });
  await page.getByTestId("requirement-card-confirmed").first().waitFor({ timeout: 60000 });
  await page.waitForLoadState("networkidle");
  return cj.id;
}
async function openQuestionsTab() {
  await page.getByTestId("tab-requirements").click();
  await page.getByRole("tab", { name: "Questions", exact: true }).click();
  await page.locator('div[data-testid^="question-"]').first().waitFor();
}
function cardForText(text) {
  return page.locator('div[data-testid^="question-"]').filter({ hasText: text }).first();
}
async function answerCard(card, answer) {
  const input = card.locator('input[placeholder="Type an answer..."]');
  await input.fill(answer);
  const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && /\/api\/requests\/[^/]+\/questions\/[^/]+$/.test(new URL(r.url()).pathname));
  await card.getByLabel("Save answer").click();
  const resp = await saved;
  const body = await resp.json();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(400);
  return { status: resp.status(), body };
}
async function questionsState(requestId) {
  const questions = await api(`/api/requests/${requestId}/questions`);
  const brief = await api(`/api/requests/${requestId}/brief`);
  const audit = await api(`/api/requests/${requestId}/audit`);
  return {
    questions: questions.body || [],
    brief_open_questions: brief.body?.content?.open_questions || "",
    brief_version: brief.body?.version,
    audit_actions: (audit.body || []).map((e) => e.action),
  };
}

try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByTestId("demo-owner").click();
  await page.getByText("Turn your idea into a complete, working application.").waitFor();

  // ---------------- LIVE-004 YES branch ----------------
  const yesId = await createProject(TITLE_YES, MELODY);
  report.requests.yes_id = yesId;
  await openQuestionsTab();
  await shot("lead_live004_01_questions_before_yes.png");
  const parent = cardForText("live classes");
  const parentTestId = await parent.getAttribute("data-testid");
  const parentId = parentTestId.replace(/^question-/, "");
  report.requests.parent_id = parentId;
  const before = await questionsState(yesId);
  report.checks.live004_target_question_visible = await parent.isVisible();
  const yesResult = await answerCard(parent, "Yes");
  report.checks.live004_yes_patch_200 = yesResult.status === 200;
  report.checks.live004_yes_response_classification = yesResult.body.classification || yesResult.body.question?.classification || null;
  const afterYes = await questionsState(yesId);
  const childrenYes = afterYes.questions.filter((q) => q.parent_question_id === parentId);
  report.requests.follow_up_ids = childrenYes.map((q) => q.id);
  report.checks.live004_followups_created = childrenYes.length >= 1;
  report.checks.live004_followups_open = childrenYes.length > 0 && childrenYes.every((q) => q.status === "open");
  await page.waitForTimeout(800);
  const followUpCards = page.locator('div[data-testid^="question-"]').filter({ hasText: "Follow-up to:" });
  report.checks.live004_followups_visible_ui = (await followUpCards.count()) === childrenYes.length;
  const parentTextAfterYes = await parent.innerText();
  report.checks.live004_parent_ui_resolved = /Resolved/i.test(parentTextAfterYes) && /follow-up/i.test(parentTextAfterYes);
  report.checks.live004_parent_ui_text = parentTextAfterYes.replace(/\s+/g, " ").slice(0, 400);
  report.checks.live004_brief_open_questions_removed_parent = !afterYes.brief_open_questions
    .toLowerCase()
    .includes("will the first release support recorded lessons only, or also live classes?");
  await shot("lead_live004_02_after_yes_followups.png");

  // Reload persistence
  await openProject(TITLE_YES);
  const followUpCardsReload = page.locator('div[data-testid^="question-"]').filter({ hasText: "Follow-up to:" });
  report.checks.live004_followups_persist_after_reload = (await followUpCardsReload.count()) === childrenYes.length;
  await shot("lead_live004_03_followups_after_reload.png");

  // ---------------- LIVE-006 re-answer YES -> NO on the same project ----------------
  const parentAfterReload = page.getByTestId(`question-${parentId}`);
  const reanswer = await answerCard(parentAfterReload, "No live classes");
  report.checks.live006_reanswer_patch_200 = reanswer.status === 200;
  report.checks.live006_reanswer_response_status = reanswer.body.status || reanswer.body.question?.status || null;
  await page.waitForTimeout(800);
  const afterReanswer = await questionsState(yesId);
  const childrenAfterNo = afterReanswer.questions.filter((q) => q.parent_question_id === parentId);
  report.checks.live006_followups_retired_after_no = childrenAfterNo.length === childrenYes.length && childrenAfterNo.every((q) => q.status === "retired");
  const parentCardAfterNo = page.getByTestId(`question-${parentId}`);
  const parentNoText = await parentCardAfterNo.innerText();
  report.checks.live006_parent_retired_ui = /Retired/i.test(parentNoText) && /Why retired/i.test(parentNoText) && /No answer is needed/i.test(parentNoText);
  report.checks.live006_parent_ui_after_no = parentNoText.replace(/\s+/g, " ").slice(0, 500);
  report.checks.live006_brief_open_excludes_retired_branch =
    !afterReanswer.brief_open_questions.toLowerCase().includes("live class") &&
    !afterReanswer.brief_open_questions.toLowerCase().includes("schedul");
  // A retired question must still be re-answerable in the UI (for example when
  // an accidental NO must be reopened as YES); the backend supports it.
  const retiredInputs = await parentCardAfterNo.locator('input[placeholder="Type an answer..."]').count();
  report.checks.live006_retired_question_has_reanswer_control = retiredInputs > 0;
  report.checks.live006_audit_has_answer_events = afterReanswer.audit_actions.some((a) => /answer|question/i.test(a));
  await shot("lead_live006_04_after_reanswer_no.png");
  if (retiredInputs > 0) {
    const reopen = await answerCard(parentCardAfterNo, "Yes");
    report.checks.live006_retired_reanswer_yes_patch_200 = reopen.status === 200;
    await page.waitForTimeout(800);
    const afterReopen = await questionsState(yesId);
    const parentReopened = afterReopen.questions.find((q) => q.id === parentId);
    const childrenReopened = afterReopen.questions.filter((q) => q.parent_question_id === parentId);
    report.checks.live006_retired_reanswer_parent_answered =
      parentReopened?.status === "answered" && parentReopened?.resolved === true && (parentReopened?.retired_reason || "") === "";
    report.checks.live006_retired_reanswer_revision = (parentReopened?.answer_history || []).length >= 3;
    report.checks.live006_retired_reanswer_followups_reopened =
      childrenReopened.length === childrenYes.length && childrenReopened.every((q) => q.status === "open");
    report.checks.live006_retired_reanswer_brief_recomposed =
      afterReopen.brief_open_questions.toLowerCase().includes("follow-up") ||
      afterReopen.brief_open_questions.toLowerCase().includes("schedul") ||
      childrenReopened.some((c) => afterReopen.brief_open_questions.toLowerCase().includes(c.text.toLowerCase().slice(0, 30)));
    await shot("lead_live006_06_after_reopen_yes.png");
  } else {
    report.checks.live006_retired_reanswer_yes_patch_200 = false;
    report.checks.live006_retired_reanswer_parent_answered = false;
    report.checks.live006_retired_reanswer_revision = false;
    report.checks.live006_retired_reanswer_followups_reopened = false;
    report.checks.live006_retired_reanswer_brief_recomposed = false;
  }
  await page.getByTestId("tab-brief").click();
  await page.waitForTimeout(500);
  await shot("lead_live006_05_brief_after_reanswer.png");
  report.checks.live006_brief_ui_excludes_retired = !/live classes/i.test(await page.locator(".brief-editor").innerText());

  // ---------------- LIVE-005 NO retirement on fresh project ----------------
  await page.goto(BASE, { waitUntil: "networkidle" });
  const noId = await createProject(TITLE_NO, MELODY);
  report.requests.no_id = noId;
  await openQuestionsTab();
  const noParent = cardForText("live classes");
  const noParentId = (await noParent.getAttribute("data-testid")).replace(/^question-/, "");
  report.requests.no_parent_id = noParentId;
  const noResult = await answerCard(noParent, "No");
  report.checks.live005_no_patch_200 = noResult.status === 200;
  report.checks.live005_no_response_status = noResult.body.status || noResult.body.question?.status || null;
  await page.waitForTimeout(800);
  const afterNo = await questionsState(noId);
  const noQuestion = afterNo.questions.find((q) => q.id === noParentId);
  report.checks.live005_no_retired_api = Boolean(noQuestion && noQuestion.status === "retired" && noQuestion.resolved === true && /no/i.test(noQuestion.retired_reason || "") && /retired/i.test(noQuestion.retired_reason || ""));
  report.checks.live005_no_followups_created = !afterNo.questions.some((q) => q.parent_question_id === noParentId);
  report.checks.live005_retired_reason = noQuestion?.retired_reason || null;
  const noParentCard = cardForText("live classes");
  const noParentText = await noParentCard.innerText();
  report.checks.live005_parent_retired_ui = /Retired/i.test(noParentText) && /Why retired/i.test(noParentText) && /No answer is needed/i.test(noParentText);
  report.checks.live005_retired_ui_reanswer_available = (await noParentCard.locator('input[placeholder="Type an answer..."]').count()) === 1;
  report.checks.live005_brief_open_excludes_retired = !afterNo.brief_open_questions.toLowerCase().includes("live class");
  await shot("lead_live005_01_no_retired.png");
  // Copy all questions should exclude retired question.
  await page.getByRole("button", { name: /Copy all questions/i }).click();
  await page.waitForTimeout(300);
  let clipboard = "";
  try { clipboard = await page.evaluate(() => navigator.clipboard.readText()); } catch (err) { clipboard = `CLIPBOARD_ERROR: ${err}`; }
  report.checks.live005_clipboard_excludes_retired = clipboard.length > 0 && !/live classes/i.test(clipboard);
  report.clipboard_excerpt = clipboard.slice(0, 600);
  // Reload persistence
  await openProject(TITLE_NO);
  const noParentReload = page.getByTestId(`question-${noParentId}`);
  report.checks.live005_retired_persists_after_reload = /Retired/i.test(await noParentReload.innerText());
  await shot("lead_live005_02_retired_after_reload.png");

  report.passed_core =
    report.checks.live004_followups_created && report.checks.live004_followups_open &&
    report.checks.live004_followups_visible_ui && report.checks.live004_parent_ui_resolved &&
    report.checks.live004_followups_persist_after_reload &&
    report.checks.live005_no_retired_api && report.checks.live005_no_followups_created &&
    report.checks.live005_parent_retired_ui && report.checks.live005_clipboard_excludes_retired &&
    report.checks.live005_retired_persists_after_reload &&
    report.checks.live006_followups_retired_after_no && report.checks.live006_parent_retired_ui &&
    report.checks.live006_brief_open_excludes_retired_branch &&
    report.checks.live006_retired_reanswer_yes_patch_200 &&
    report.checks.live006_retired_reanswer_parent_answered &&
    report.checks.live006_retired_reanswer_followups_reopened &&
    report.checks.live006_retired_reanswer_brief_recomposed;
} catch (err) {
  report.fatal_error = String(err?.stack || err);
  try { await shot("lead_lifecycle_error.png"); } catch {}
} finally {
  report.finished_at = new Date().toISOString();
  fs.writeFileSync(path.join(TRACES, OUTPUT), JSON.stringify(report, null, 2));
  await browser.close();
}
console.log(JSON.stringify({ ok: !report.fatal_error && report.passed_core, error: report.fatal_error || null, checks: report.checks, requests: report.requests, audit_actions: undefined }, null, 2));
process.exit(!report.fatal_error && report.passed_core ? 0 : 1);
