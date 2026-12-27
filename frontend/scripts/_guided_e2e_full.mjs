// Guided redesign verification — fresh end-to-end journey from Home -> Step 1 -> Step 8 -> re-check.
// Uses a brand-new synthetic project on the local demo build. No sign-out, so the saved session stays valid.
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const PARENT = process.env.GUIDED_OUT || path.join(os.tmpdir(), "opencode", "guided_verify");
const OUT = path.join(PARENT, "full");
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.GUIDED_BASE || "http://localhost:3100";

const BRIEF = [
  'I want to build a community garden plot booking app called "Riverbend Garden Plots".',
  "Members can browse available plots by size and reserve a plot for a growing season.",
  "Each member has a name, email and phone number, and each plot has a number, size, sun exposure and availability status.",
  "Garden coordinators can add plots, record a watering duty and mark a plot as under repair.",
  "Only coordinators can approve reservations, and members should get an email reminder two days before their booking starts.",
  "Members must never see other members' phone numbers.",
  "Payment is not needed because plot booking is free. The app should show a simple summary of upcoming watering duties.",
  "Do not include a chat or forum.",
].join(" ");

const browser = await chromium.launch({ headless: true, executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: path.join(PARENT, "storage.json") });
const page = await context.newPage();

const consoleErrors = [];
const pageErrors = [];
const badResponses = [];
page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 300)); });
page.on("pageerror", (err) => pageErrors.push(String(err).slice(0, 400)));
page.on("response", (res) => { if (res.status() >= 400) badResponses.push(`${res.status()} ${res.request().method()} ${res.url().replace(BASE, "")}`); });

const results = {};
const log = (...a) => console.log(...a);
const stepOf = () => new URL(page.url()).searchParams.get("step");
const projectOf = () => new URL(page.url()).searchParams.get("project");
const mainText = async () => (await page.locator("main").innerText()).replace(/\s+/g, " ").trim();
const short = (s, n = 420) => String(s || "").slice(0, n);
const waitStep = (n, timeout = 25000) => page.waitForFunction((step) => new URL(location.href).searchParams.get("step") === String(step), n, { timeout });
const shot = async (name, fullPage = false) => { await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage }); log(`shot ${name}`); };
const dialogs = () => page.getByRole("dialog").count().catch(() => 0);
const record = (name, value) => {
  results[name] = value;
  log(`RESULT ${name}: ${JSON.stringify(value)}`);
};

// Answer remaining open questions on Step 3 until the app reaches Step 4 (same approach as phase 2).
async function finishQuestions() {
  let actions = 0;
  for (let i = 0; i < 40; i++) {
    if (stepOf() === "4") break;
    for (let w = 0; w < 50; w++) {
      const loading = await page.getByText("Loading the open questions.").count();
      const len = (await page.locator("main").innerText()).length;
      if (!loading && len > 50) break;
      await page.waitForTimeout(300);
    }
    await page.waitForTimeout(350);
    if (stepOf() === "4") break;
    const primary = page.getByRole("button", { name: /^(Review scope|Continue to confirm scope|Next question|Save changes)$/ }).first();
    if ((await primary.count()) === 0) {
      const t = await mainText();
      if (/All open questions are addressed/i.test(t)) {
        const cont = page.getByRole("button", { name: /Continue to confirm scope/i }).first();
        if (await cont.count()) { await cont.click(); await waitStep(4); break; }
      }
      throw new Error(`No primary question button found at step ${stepOf()}. Body: ${short(t, 500)}`);
    }
    const label = (await primary.innerText()).replace(/\s+/g, " ").trim();
    if (label === "Continue to confirm scope") { await primary.click(); await waitStep(4); break; }
    const fieldset = page.locator("main fieldset").first();
    if ((await fieldset.count()) > 0) {
      const disabledFs = await fieldset.isDisabled().catch(() => false);
      const checked = await fieldset.locator("input:checked").count();
      if (!disabledFs && checked === 0) {
        const labels = fieldset.locator("label");
        const n = await labels.count();
        let chosen = false;
        for (let k = 0; k < n; k++) {
          const txt = ((await labels.nth(k).innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
          if (/^other\b/i.test(txt)) continue;
          const input = labels.nth(k).locator("input").first();
          const type = await input.getAttribute("type");
          if (await input.isDisabled().catch(() => true)) continue;
          await labels.nth(k).click();
          chosen = true;
          if (type === "radio") break;
          if ((await fieldset.locator("input:checked").count()) >= 2) break;
        }
        if (chosen) await page.waitForTimeout(150);
      }
    }
    const other = page.locator("main textarea[id^='other-']");
    if ((await other.count()) > 0 && (await other.first().isVisible().catch(() => false))) {
      if (!(await other.first().inputValue()).trim()) await other.first().fill("Use the simplest option that works for the whole team.");
    }
    if (await primary.isDisabled().catch(() => true)) {
      const skip = page.getByRole("button", { name: /Skip for now/i }).first();
      if ((await skip.count()) > 0 && !(await skip.isDisabled().catch(() => true))) {
        await skip.click(); actions++; await page.waitForTimeout(700); continue;
      }
      throw new Error(`Primary disabled at step 3 without skip. Reason: ${await page.locator("#next-reason").innerText().catch(() => "")}`);
    }
    await primary.click();
    actions++;
    await page.waitForTimeout(1000);
  }
  if (stepOf() !== "4") throw new Error(`Did not reach step 4 (now ${stepOf()})`);
  return actions;
}

let projectId = "";
let fatalError = "";

try {
  // ------------------------------------------------------------------ Home
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  if (await page.getByRole("heading", { name: "Sign in to BriefReady" }).count()) {
    await page.getByTestId("demo-owner").click();
  }
  await page.getByRole("heading", { name: /Welcome back, Demo/i }).waitFor({ timeout: 30000 });
  await page.getByTestId("new-project").first().waitFor({ timeout: 15000 });
  record("home", { heading: await page.locator("h1").first().innerText(), stepShown: (await page.locator("main nav.nav").innerText().catch(() => "")).replace(/\s+/g, " ") });

  // ------------------------------------------------------------------ Step 1
  await page.getByTestId("new-project").first().click();
  await page.waitForURL(/view=new/, { timeout: 10000 });
  await page.getByRole("heading", { name: "What would you like to build?" }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(800);
  await shot("s1-describe");
  record("step1", {
    step: stepOf(), view: new URL(page.url()).searchParams.get("view"),
    dialogs: await dialogs(),
    stepLabel: (await mainText()).match(/STEP 1 OF 8[^A-Z]*[A-Z ,'-]{0,40}/i)?.[0] || "",
    briefChars: BRIEF.length,
  });
  await page.locator("main textarea").first().fill(BRIEF);
  await page.getByRole("button", { name: /analyze my idea/i }).click();
  await page.waitForURL(/project=[^&]+&step=2/, { timeout: 90000 });
  projectId = projectOf();
  record("projectId", projectId);

  // ------------------------------------------------------------------ Step 2
  await page.getByRole("heading", { name: /Here is what we understood/i }).waitFor({ timeout: 60000 });
  await page.waitForTimeout(1200);
  const step2Body = await mainText();
  record("step2", {
    step: stepOf(), dialogs: await dialogs(),
    counts: step2Body.match(/\d+\s+(?:confirmed|unclear|questions?)/gi)?.slice(0, 6) || [],
    excerpt: short(step2Body, 520),
  });
  await shot("s2-review", true);
  await page.getByRole("button", { name: /Continue to questions/i }).click();
  await waitStep(3);

  // ------------------------------------------------------------------ Step 3
  await page.waitForTimeout(1800);
  const qTexts = [];
  for (let w = 0; w < 40; w++) {
    if (await page.getByText("Loading the open questions.").count() === 0 && (await mainText()).length > 80) break;
    await page.waitForTimeout(300);
  }
  const firstQ = await mainText();
  qTexts.push(short(firstQ, 360));
  await shot("s3-question");
  const qActions = await finishQuestions();
  await page.getByRole("heading", { level: 1 }).first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(2000);
  record("step3", { actions: qActions, firstQuestionExcerpt: qTexts[0], finalStep: stepOf() });

  // ------------------------------------------------------------------ Step 4
  await page.getByRole("heading", { name: /Review your project scope/i }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(1800);
  const step4Before = await mainText();
  record("step4Before", {
    step: stepOf(), dialogsOnLoad: await dialogs(),
    hasApprove: (await page.getByRole("button", { name: /^Approve this project scope$/ }).count()) > 0,
    excerpt: short(step4Before, 460),
  });
  await shot("s4-scope", true);

  // Reload persistence at Step 4.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: /Review your project scope/i }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(1800);
  const step4ReloadBody = await mainText();
  record("step4AfterReload", {
    projectSame: projectOf() === projectId, step: stepOf(), dialogs: await dialogs(),
    stillHasApprove: (await page.getByRole("button", { name: /^Approve this project scope$/ }).count()) > 0,
    stillHasProjectTitle: /Riverbend Garden Plots/i.test(step4ReloadBody),
  });

  // Back to Step 3: answers must be kept, then forward again to Step 4.
  const backToQ = page.getByRole("button", { name: /^Back to questions$/ }).first();
  if ((await backToQ.count()) === 0) throw new Error("Back to questions button not found on Step 4");
  await backToQ.scrollIntoViewIfNeeded();
  await backToQ.click();
  await waitStep(3);
  await page.waitForTimeout(2000);
  const step3BackBody = await mainText();
  const step3Back = {
    step: stepOf(),
    showsAnsweredState: /All open questions are addressed|Continue to confirm scope|answered/i.test(step3BackBody),
    excerpt: short(step3BackBody, 400),
  };
  await shot("s4-back-to-questions");
  await finishQuestions();
  await page.getByRole("heading", { name: /Review your project scope/i }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(1800);
  record("backNavigation", { step3AfterBack: step3Back, returnedStep: stepOf(), dialogs: await dialogs() });

  // Approve scope.
  await page.getByRole("button", { name: /^Approve this project scope$/ }).click();
  await page.getByText("Approve this project scope?").first().waitFor({ timeout: 5000 });
  const scopeConfirm = page.getByRole("button", { name: /Approve and freeze baseline/i });
  await scopeConfirm.waitFor({ timeout: 5000 });
  await scopeConfirm.click();
  await page.getByText(/Scope approved/i).first().waitFor({ timeout: 90000 });
  await page.waitForTimeout(1500);
  await shot("s4-scope-approved");
  const step4AfterApprove = await mainText();
  record("step4Approved", {
    approvedShown: /Scope approved/i.test(step4AfterApprove),
    headerExcerpt: short(step4AfterApprove, 360),
    dialogs: await dialogs(),
  });
  const contSrs = page.getByRole("button", { name: /Continue to SRS document/i });
  await contSrs.scrollIntoViewIfNeeded();
  if (await contSrs.isDisabled().catch(() => true)) throw new Error("Continue to SRS document is disabled after approval");
  await contSrs.click();
  await waitStep(5);

  // ------------------------------------------------------------------ Step 5
  await page.getByRole("heading", { name: /Your software specification/i }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(1800);
  record("step5Before", { step: stepOf(), dialogs: await dialogs(), excerpt: short(await mainText(), 380) });
  await shot("s5-srs-before");
  await page.getByRole("button", { name: /Create my SRS document/i }).click();
  await page.getByText(/Software Requirements Specification/i).first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  const s5Draft = await mainText();
  record("step5Draft", {
    dialogs: await dialogs(),
    sectionInfo: s5Draft.match(/29[^.]{0,80}/)?.[0] || "",
    excerpt: short(s5Draft, 520),
  });
  await shot("s5-srs-draft", true);

  const validateBtn = page.getByRole("button", { name: /Validate SRS/i }).first();
  if (await validateBtn.count()) {
    await validateBtn.scrollIntoViewIfNeeded().catch(() => {});
    await validateBtn.click();
    await page.waitForTimeout(2600);
  }
  const s5Validated = await mainText();
  record("step5Validation", {
    validateButtonPresent: (await validateBtn.count()) > 0,
    validationExcerpt: s5Validated.match(/Validation[^]{0,260}/i)?.[0] || s5Validated.slice(-300),
  });
  await shot("s5-srs-validated");

  const approveSrs = page.getByRole("button", { name: /^Approve SRS$/ }).first();
  if ((await approveSrs.count()) === 0) throw new Error("Approve SRS button not found");
  await approveSrs.scrollIntoViewIfNeeded().catch(() => {});
  if (await approveSrs.isDisabled().catch(() => true)) throw new Error("Approve SRS button is disabled");
  await approveSrs.click();
  await page.getByText(/Approve SRS v\d+\?/i).first().waitFor({ timeout: 5000 });
  const confirmSrs = page.getByRole("button", { name: /^Approve SRS v\d+$/i });
  await confirmSrs.click();
  await page.getByText(/Approved SRS v1/i).first().waitFor({ timeout: 45000 });
  await page.waitForTimeout(1600);
  await shot("s5-srs-approved", true);
  const s5Approved = await mainText();
  record("step5Approved", { approvedShown: /Approved SRS v1/i.test(s5Approved), excerpt: short(s5Approved, 420) });

  const contPlan = page.getByRole("button", { name: /Continue to development plan/i }).first();
  await contPlan.scrollIntoViewIfNeeded().catch(() => {});
  if (await contPlan.isDisabled().catch(() => true)) throw new Error("Continue to development plan is disabled after approval");
  await contPlan.click();
  await waitStep(6);

  // ------------------------------------------------------------------ Step 6
  await page.getByRole("heading", { name: /Your development plan/i }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(2200);
  record("step6Before", { step: stepOf(), dialogs: await dialogs(), excerpt: short(await mainText(), 380) });
  await shot("s6-plan-before");
  const genPrompts = page.getByRole("button", { name: /^Generate seven developer instructions$/i });
  if (await genPrompts.count()) {
    await genPrompts.first().click();
    await page.getByText(/Seven developer instructions generated/i).first().waitFor({ timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(2000);
  }
  const s6Generated = await mainText();
  record("step6Generated", {
    sevenInstructionsShown: /seven developer instructions/i.test(s6Generated),
    groupNumberingShown: /(?:^|\s)1\.\s/.test(s6Generated) && /7\.\s/.test(s6Generated),
    excerpt: short(s6Generated, 520),
  });
  await shot("s6-plan-generated", true);

  const approvePlan = page.getByRole("button", { name: /^Approve development plan$/i });
  await approvePlan.scrollIntoViewIfNeeded().catch(() => {});
  if (await approvePlan.isDisabled().catch(() => true)) throw new Error("Approve development plan is disabled");
  await approvePlan.click();
  await page.getByText("Approve the development plan?").first().waitFor({ timeout: 5000 });
  const confirmPlan = page.getByRole("button", { name: /^Approve plan & \d+ group/i });
  await confirmPlan.click();
  await page.getByText("Development plan approved").first().waitFor({ timeout: 90000 });
  await page.waitForTimeout(1600);
  await shot("s6-plan-approved", true);
  const s6Approved = await mainText();
  record("step6Approved", { approvedShown: /Development plan approved/i.test(s6Approved), excerpt: short(s6Approved, 400) });

  // Back to SRS after approval, then forward again: approvals must persist and the plan must not look stale.
  const backToSrs = page.getByRole("button", { name: /^Back to SRS$/ }).first();
  if ((await backToSrs.count()) === 0) throw new Error("Back to SRS button not found");
  await backToSrs.scrollIntoViewIfNeeded().catch(() => {});
  await backToSrs.click();
  await waitStep(5);
  await page.waitForTimeout(2200);
  const s5OnReturn = await mainText();
  const contAgain = page.getByRole("button", { name: /Continue to development plan/i }).first();
  await contAgain.scrollIntoViewIfNeeded().catch(() => {});
  const contAgainDisabled = await contAgain.isDisabled().catch(() => true);
  if (contAgainDisabled) throw new Error("Continue to development plan disabled when returning to Step 5 after approval");
  await contAgain.click();
  await waitStep(6);
  await page.waitForTimeout(2400);
  const s6OnReturn = await mainText();
  const contBuild = page.getByRole("button", { name: /Continue to build application/i }).first();
  await contBuild.scrollIntoViewIfNeeded().catch(() => {});
  const contBuildDisabled = await contBuild.isDisabled().catch(() => true);
  const contBuildReason = await page.locator("#next-reason").innerText().catch(() => "");
  record("step6Return", {
    srsStillApproved: /Approved SRS v1/i.test(s5OnReturn),
    planStillApproved: /Development plan approved/i.test(s6OnReturn),
    staleWarningVisible: /changed after this plan was generated/i.test(s6OnReturn),
    continueToBuildEnabled: !contBuildDisabled,
    contBuildReason: short(contBuildReason, 200),
  });
  if (contBuildDisabled) throw new Error(`Continue to build application disabled after returning: ${contBuildReason}`);
  await contBuild.click();
  await waitStep(7);

  // ------------------------------------------------------------------ Step 7
  await page.getByRole("heading", { name: /Build your application/i }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(2500);
  record("step7Before", { step: stepOf(), dialogs: await dialogs(), excerpt: short(await mainText(), 420) });
  await shot("s7-build-before");
  const createPlan = page.getByRole("button", { name: /^Create build plan$/i });
  if (await createPlan.count()) {
    await createPlan.first().scrollIntoViewIfNeeded().catch(() => {});
    await createPlan.first().click();
    await page.getByRole("button", { name: /^Approve build and generate files$/i }).waitFor({ timeout: 30000 });
    await page.waitForTimeout(1500);
  }
  await shot("s7-build-plan", true);
  const approveBuild = page.getByRole("button", { name: /^Approve build and generate files$/i }).first();
  if ((await approveBuild.count()) === 0) throw new Error("Approve build button not found");
  if (await approveBuild.isDisabled().catch(() => true)) throw new Error("Approve build button disabled");
  await approveBuild.scrollIntoViewIfNeeded().catch(() => {});
  await approveBuild.click();
  await page.getByText("Approve the build plan and generate files?").first().waitFor({ timeout: 5000 });
  await shot("s7-build-approve-modal");
  await page.getByRole("button", { name: /^Approve plan & generate files$/i }).click();
  const startedAt = Date.now();
  let ready = false;
  while (Date.now() - startedAt < 120000) {
    await page.waitForTimeout(1200);
    const badge = await page.locator("main").getByText("READY", { exact: true }).count();
    const disabled = await page.getByRole("button", { name: /Continue to preview & test/i }).first().isDisabled().catch(() => true);
    if (badge > 0 && !disabled) { ready = true; break; }
    if (await page.getByText(/The build did not finish|The build was not started/i).count()) break;
  }
  const readyMs = Date.now() - startedAt;
  await page.waitForTimeout(1000);
  await shot("s7-build-ready", true);
  const s7Ready = await mainText();
  record("step7Ready", {
    ready, readyMs, dialogs: await dialogs(),
    excerpt: short(s7Ready, 520).replace(/APPROVE & BUILD[\s\S]{0,260}/, "APPROVE & BUILD [details] "),
  });
  if (!ready) throw new Error("Build did not reach READY");
  const contPreview = page.getByRole("button", { name: /Continue to preview & test/i }).first();
  await contPreview.scrollIntoViewIfNeeded().catch(() => {});
  await contPreview.click();
  await waitStep(8);

  // ------------------------------------------------------------------ Step 8
  await page.getByRole("heading", { name: /Your application is ready to review/i }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(2600);
  const s8Overview = await mainText();
  record("step8Overview", {
    step: stepOf(), dialogs: await dialogs(),
    title: await page.locator("h1").first().innerText(),
    stepLabel: s8Overview.match(/STEP 8 OF 8[^A-Z]*[A-Z ,&'-]{0,40}/i)?.[0] || "",
    fileInfo: s8Overview.match(/\d+ files? in the project snapshot/)?.[0] || "",
    historyInfo: s8Overview.match(/\d+ builds? in history[^.]*\./)?.[0] || "",
    excerpt: short(s8Overview, 520),
  });
  await shot("s8-overview", true);

  // Reload persistence at Step 8.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: /Your application is ready to review/i }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(2600);
  const s8Reload = await mainText();
  record("step8AfterReload", {
    projectSame: projectOf() === projectId, step: stepOf(), dialogs: await dialogs(),
    filesStill: s8Reload.match(/\d+ files? in the project snapshot/)?.[0] || "",
    readyStill: /READY build/i.test(s8Reload),
    excerpt: short(s8Reload, 360),
  });

  // Preview.
  await page.getByTestId("preview-open").scrollIntoViewIfNeeded();
  await page.getByTestId("preview-open").click();
  await page.getByTestId("preview-iframe").waitFor({ timeout: 45000 });
  const loadedMsg = await page.getByText(/Embedded preview loaded/i).first().waitFor({ timeout: 45000 }).then(() => true).catch(() => false);
  const frame = page.frameLocator('[data-testid="preview-iframe"]');
  const frameTitle = await frame.locator("h1, title").first().innerText().catch(() => "");
  const frameBody = (await frame.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ");
  const s8Preview = await mainText();
  record("step8Preview", {
    iframeLoadedMessage: loadedMsg, frameTitle, frameExcerpt: short(frameBody, 180),
    runningText: /Preview running/i.test(s8Preview),
    claimsInternetDeployment: /(^|[^t] )(?:published|deployed) to the internet|live deployment is/i.test(s8Preview.replace(/not (?:published|deployed) to the internet/gi, "x").replace(/not an internet deployment/gi, "x")),
  });
  await shot("s8-preview-running");

  // Requirement tests.
  await page.getByTestId("run-tests").scrollIntoViewIfNeeded();
  await page.getByTestId("run-tests").click();
  await page.getByText(/Test results \(\d+\)/).first().waitFor({ timeout: 90000 });
  await page.waitForTimeout(1800);
  const s8Tests = await mainText();
  record("step8Tests", {
    summaryLine: s8Tests.match(/Persisted totals:[^.]*\./)?.[0] || "",
    rowCount: await page.locator('[data-testid^="test-row-"]').count(),
    manualRowsMentioned: /manual \/ not automated/i.test(s8Tests),
    honestManualNotice: /Manual verification required/i.test(s8Tests),
    excerpt: short(s8Tests.match(/Persisted totals:[^]{0,360}/)?.[0] || "", 380),
  });
  await page.locator("#test-results").scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(300);
  await shot("s8-tests", true);

  // ZIP export verification.
  await page.getByTestId("export-zip").scrollIntoViewIfNeeded();
  await page.getByTestId("export-zip").click();
  let zipStatus = null;
  for (let i = 0; i < 80; i++) {
    const txt = await page.getByTestId("export-zip").locator("xpath=ancestor::div[contains(@class,'flex-col')][1]").innerText().catch(() => "");
    const m = txt.match(/([\w.-]+\.zip)[\s\S]{0,80}?(\d[\d.,]*\s?(?:B|KB|MB))[\s\S]{0,40}?(Valid[^\n]*)/i);
    if (m) { zipStatus = { filename: m[1], size: m[2], detail: m[3].trim() }; break; }
    await page.waitForTimeout(400);
  }
  record("step8ExportZip", zipStatus || { error: "No verified ZIP status appeared" });
  await page.locator("#exports").scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(400);
  await shot("s8-exports");

  // Stop preview so leftover processes do not linger.
  const stop = page.getByTestId("preview-stop");
  if (await stop.count()) {
    await stop.scrollIntoViewIfNeeded().catch(() => {});
    await stop.click().catch(() => {});
    await page.getByText("Preview is stopped").first().waitFor({ timeout: 15000 }).catch(() => {});
  }
  record("step8PreviewStopped", { stopped: (await page.getByText("Preview is stopped").count()) > 0 });

  // Persisted backend state for the new project.
  const api = await page.evaluate(async (pid) => {
    const j = async (u) => { try { const r = await fetch(u); return { status: r.status, body: await r.json().catch(() => null) }; } catch (e) { return { status: 0, error: String(e) }; } };
    const [project, srs, sessions, builds, tests, analysis] = await Promise.all([
      j(`/api/projects/${pid}`),
      j(`/api/projects/${pid}/srs`),
      j(`/api/projects/${pid}/planning-sessions`),
      j(`/api/projects/${pid}/builds`),
      j(`/api/projects/${pid}/tests`),
      j(`/api/requests/${pid}/analysis`),
    ]);
    const srsList = Array.isArray(srs.body) ? srs.body : (srs.body?.items || srs.body?.srs || []);
    const sessList = Array.isArray(sessions.body) ? sessions.body : (sessions.body?.sessions || []);
    const buildList = Array.isArray(builds.body) ? builds.body : (builds.body?.builds || builds.body?.items || []);
    const testList = Array.isArray(tests.body) ? tests.body : (tests.body?.tests || tests.body?.results || []);
    const a = analysis.body || {};
    const qs = a.questions || a.analysis?.questions || [];
    return {
      http: { project: project.status, srs: srs.status, sessions: sessions.status, builds: builds.status, tests: tests.status, analysis: analysis.status },
      baselineVersion: project.body?.baseline?.version ?? null,
      srs: srsList.map((s) => ({ version: s.version, status: s.status, sections: Array.isArray(s.sections) ? s.sections.length : (s.section_count ?? Object.keys(s.content || {}).length) })),
      sessions: sessList.map((s) => ({ status: s.status, planVersion: s.plan_version ?? s.plan?.version ?? null })),
      builds: buildList.map((b) => ({ status: b.status, buildNumber: b.build_number ?? b.number ?? null })),
      tests: { count: testList.length, statuses: [...new Set(testList.map((t) => t.status || t.result || "unknown"))] },
      questions: { total: qs.length, answered: qs.filter((q) => q.status === "answered" || q.answered_at).length },
      rawKeys: { srs: Array.isArray(srs.body) ? "array" : Object.keys(srs.body || {}).slice(0, 6), sessions: Array.isArray(sessions.body) ? "array" : Object.keys(sessions.body || {}).slice(0, 6), builds: Array.isArray(builds.body) ? "array" : Object.keys(builds.body || {}).slice(0, 6), tests: Array.isArray(tests.body) ? "array" : Object.keys(tests.body || {}).slice(0, 6) },
    };
  }, projectId);
  record("api", api);

  fs.writeFileSync(path.join(OUT, "full-state.json"), JSON.stringify({ projectId, base: BASE, out: OUT, brief: BRIEF, stepReached: Number(stepOf() || 0) }, null, 2));
  await context.storageState({ path: path.join(OUT, "storage.json") });
} catch (err) {
  fatalError = String(err && err.stack || err).slice(0, 1200);
  log("FATAL:", fatalError);
  try { await shot("err-full", true); } catch {}
  try { log("BODY AT ERROR:", short(await mainText(), 1200)); } catch {}
  if (projectId) fs.writeFileSync(path.join(OUT, "full-state.json"), JSON.stringify({ projectId, base: BASE, out: OUT, brief: BRIEF, stepReached: Number(stepOf() || 0) || null }, null, 2));
} finally {
  log("\n--- consoleErrors ---", JSON.stringify(consoleErrors, null, 1));
  log("--- pageErrors ---", JSON.stringify(pageErrors, null, 1));
  log("--- badResponses ---", JSON.stringify(badResponses, null, 1));
  fs.writeFileSync(path.join(OUT, "full-results.json"), JSON.stringify({ ok: !fatalError, fatalError, projectId, finalUrl: page.url().replace(BASE, ""), results, consoleErrors, pageErrors, badResponses }, null, 2));
  await browser.close();
}
if (fatalError) process.exitCode = 1;
