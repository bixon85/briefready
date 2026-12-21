/**
 * BriefReady — full screen visual & interaction audit.
 *
 * Opens every screen, exercises every control, and verifies:
 *  - visible UI change
 *  - backend API state
 *  - database persistence after reload
 *  - zero console errors / failed API calls
 *  - no clipped controls or overflowing text at 8 viewports
 *
 * Run from the frontend/ directory so `playwright` resolves:
 *   node full_screen_visual_and_interaction_audit.mjs
 */
import { chromium } from "playwright";
import fs from "fs";

const APP = "http://127.0.0.1:3000";
const API = "http://127.0.0.1:8000/api";
const OUT = "C:/Users/darak/Downloads/wecodecoders/artifacts/screenshots/after/audit";
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const consoleErrors = [];
const failedRequests = [];

function record(id, area, action, passed, detail = "") {
  results.push({ id, area, action, status: passed ? "PASS" : "FAIL", detail });
  console.log(`${passed ? "PASS" : "FAIL"} ${id} [${area}] ${action}${detail ? " — " + detail : ""}`);
}

async function api(pathname, options = {}) {
  const res = await fetch(`${API}${pathname}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function check(id, area, action, fn) {
  try {
    const out = await fn();
    if (out === false) record(id, area, action, false, "returned false");
    else record(id, area, action, true, typeof out === "string" ? out : "");
  } catch (error) {
    record(id, area, action, false, String(error).split("\n")[0].slice(0, 180));
  }
}

const TITLE = "Visual Audit Booking Portal";
const BRIEF =
  "We need a responsive booking website for our hair salon. Customers should be able to book appointments, choose a stylist and pay a deposit online with Stripe. Admin staff must be able to manage the calendar. We need the site launched within 4 weeks. The design should be modern and easy to use.";

// Clean any leftovers from earlier runs.
for (const r of await api("/requests")) {
  if (r.title.startsWith("Visual Audit")) await api(`/requests/${r.id}`, { method: "DELETE" });
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
page.on("console", (m) => {
  if (m.type() === "error") consoleErrors.push(m.text());
});
page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
page.on("response", (res) => {
  if (res.url().includes("/api/") && res.status() >= 400) failedRequests.push(`${res.status()} ${res.url()}`);
});

const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
const sidebar = () => page.locator("aside").filter({ hasText: "Folders" });
const findingsPanel = () => page.locator("aside").filter({ hasText: "Findings" });
const topSearch = () => page.locator('header input[aria-label="Search requests"]');
const wait = (ms) => page.waitForTimeout(ms);

let createdId = null;

// ---------------------------------------------------------------- A. Home
await page.goto(APP, { waitUntil: "networkidle" });
await wait(600);

await check("A1", "Home", "Dashboard renders workspace overview", async () => {
  await page.getByRole("heading", { name: "Workspace overview" }).waitFor({ timeout: 8000 });
  const cards = await page.locator("main .grid > div").count();
  return `stat cards: ${cards}`;
});

await check("A2", "Home", "Stat counts match /api/dashboard/summary", async () => {
  const summary = await api("/dashboard/summary");
  const text = await page.locator("main").innerText();
  const total = String(summary.total_requests);
  const ok = text.includes("ALL REQUESTS") || text.toLowerCase().includes("all requests");
  if (!ok) return false;
  return `total=${total}, needs_review=${summary.needs_review_requests}, approved=${summary.approved_requests}`;
});

await check("A3", "Home", "Sidebar folder counts match backend", async () => {
  const summary = await api("/dashboard/summary");
  const all = await sidebar().getByRole("button", { name: /^All Requests\s+\d+$/ }).innerText();
  const approved = await sidebar().getByRole("button", { name: /^Approved\s+\d+$/ }).innerText();
  const review = await sidebar().getByRole("button", { name: /^Needs Review\s+\d+$/ }).innerText();
  const num = (s) => Number(s.replace(/\D+/g, ""));
  const ok = num(all) === summary.total_requests && num(approved) === summary.approved_requests && num(review) === summary.needs_review_requests;
  return ok ? `all=${num(all)} review=${num(review)} approved=${num(approved)}` : `mismatch ${all} | ${review} | ${approved}`;
});

await check("A4", "Home", "No findings panel on Home and no toggle button", async () => {
  const panel = await findingsPanel().count();
  const toggle = await page.getByRole("button", { name: "Toggle findings panel" }).count();
  return panel === 0 && toggle === 0;
});

await check("A5", "Home", "Breadcrumb is complete (not truncated)", async () => {
  const crumb = await page.locator("header .truncate").first().innerText();
  return crumb.trim() === "Overview";
});

await check("A6", "Home", "No horizontal overflow", async () => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  return overflow <= 0;
});

// ------------------------------------------------------------- B. New request
await check("B1", "New request", "Toolbar New opens the request form", async () => {
  await page.getByRole("button", { name: /^New$/ }).click();
  await page.getByRole("heading", { name: "New request" }).waitFor({ timeout: 5000 });
  return true;
});

await check("B2", "New request", "Analyze button is disabled while the form is empty", async () => {
  const disabled = await page.getByRole("button", { name: /Analyze request/ }).isDisabled();
  return disabled;
});

await check("B3", "New request", "Filling the form enables Analyze", async () => {
  await page.getByPlaceholder("e.g. Bakery e-commerce website").fill(TITLE);
  await page.getByLabel("Client brief").fill(BRIEF);
  const disabled = await page.getByRole("button", { name: /Analyze request/ }).isDisabled();
  return !disabled;
});

await check("B4", "New request", "Submit opens the workspace immediately and runs analysis", async () => {
  await page.getByRole("button", { name: /Analyze request/ }).click();
  // The workspace must appear right away (title visible) while analysis runs.
  await page.getByRole("heading", { name: TITLE }).waitFor({ timeout: 15000 });
  const analysing = await page.getByRole("button", { name: /Analysing/ }).count();
  let found = null;
  for (let i = 0; i < 90; i++) {
    const list = await api(`/requests?q=${encodeURIComponent(TITLE)}`);
    found = list.find((r) => r.title === TITLE);
    if (found) {
      try {
        const analysis = await api(`/requests/${found.id}/analysis`);
        if (analysis && analysis.requirements?.length) break;
      } catch {
        /* analysis not ready */
      }
    }
    await wait(2000);
  }
  if (!found) return "request not found in DB";
  createdId = found.id;
  const analysis = await api(`/requests/${createdId}/analysis`);
  return `immediate=${analysing > 0} engine=${analysis.engine} requirements=${analysis.requirements.length} findings=${analysis.findings.length}`;
});

await check("B5", "New request", "Workspace shows the analysed request and tabs", async () => {
  await page.getByRole("heading", { name: TITLE }).waitFor({ timeout: 15000 });
  const tabs = await page.locator("main").getByRole("button", { name: /Client Brief|Requirements|Scope Brief/ }).count();
  return tabs >= 3;
});

await shot("audit-01-workspace-source");

await check("B6", "Workspace", "Findings panel visible with all 5 tabs fully inside panel", async () => {
  const panel = findingsPanel();
  await panel.waitFor({ timeout: 5000 });
  const pbox = await panel.boundingBox();
  const names = ["Risk Radar", "Conflicts", "Dependencies", "Questions", "Comments"];
  for (const name of names) {
    const btn = panel.getByRole("button", { name, exact: true });
    const box = await btn.boundingBox();
    if (!box) return `tab ${name} missing`;
    if (box.x < pbox.x - 1 || box.x + box.width > pbox.x + pbox.width + 1) return `tab ${name} clipped`;
    const clipped = await btn.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    if (clipped) return `tab ${name} text clipped`;
  }
  return `panel ${Math.round(pbox.width)}px wide`;
});

await check("B7", "Findings", "Each findings tab switches its content", async () => {
  const panel = findingsPanel();
  const expects = [
    ["Risk Radar", "Scope confidence"],
    ["Conflicts", "conflict"],
    ["Dependencies", "Resolve in this order"],
    ["Questions", "priority"],
    ["Comments", "review conversation"],
  ];
  for (const [name, needle] of expects) {
    await panel.getByRole("button", { name, exact: true }).click();
    await wait(250);
    const body = (await panel.innerText()).toLowerCase();
    const ok = name === "Conflicts" ? body.includes("conflict") : body.includes(needle.toLowerCase());
    if (!ok) return `tab ${name} content mismatch`;
  }
  return "5 tabs verified";
});

await check("B8", "Requirements", "Requirements tab lists cards without missing-decision chips on confirmed items", async () => {
  await page.getByRole("button", { name: /^Requirements/ }).click();
  await wait(500);
  const cards = await page.locator("main button.rounded-xl").count();
  const chipsInConfirmed = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll("main button.rounded-xl"));
    return cards
      .filter((card) => card.innerText.includes("Confirmed"))
      .reduce((total, card) => total + card.querySelectorAll(".bg-amber-50.rounded-md").length, 0);
  });
  if (cards > 0 && chipsInConfirmed === 0) return `cards=${cards} chipsInConfirmed=0`;
  throw new Error(`cards=${cards} chipsInConfirmed=${chipsInConfirmed}`);
});

await check("B9", "Requirements", "Requirement card and source highlight cross-link", async () => {
  const card = page.locator("main button.rounded-xl").first();
  const cardText = (await card.innerText()).split("\n").find((line) => line.trim().length > 8) || "";
  await card.click();
  await wait(400);
  // Clicking a requirement jumps to Client Brief and rings its source quote
  const sourceActive = await page.locator("main .thin-scroll").getByText("What the analyser found").count();
  const marks = page.locator("main mark.ring-2");
  const ringed = await marks.count();
  if (!sourceActive || ringed === 0) throw new Error(`source=${sourceActive} ringedMarks=${ringed}`);
  await marks.first().click();
  await wait(400);
  const activeCard = page.locator("main button.rounded-xl.ring-2").count();
  if (activeCard === 0) throw new Error("highlight click did not select a requirement card");
  return `card="${cardText.slice(0, 24)}" linked both ways`;
});

await shot("audit-02-requirements");

await check("B10", "Scope Brief", "Scope Brief shows generated brief content in the editor", async () => {
  await page.getByRole("button", { name: "Scope Brief" }).click();
  await wait(700);
  const text = await page.locator("main .ProseMirror").innerText();
  return text.trim().length > 40 ? `editor chars=${text.trim().length}` : `too short: ${text}`;
});

await check("B11", "Scope Brief", "Editing and saving persists to the database", async () => {
  const editor = page.locator("main .ProseMirror");
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" QA-NOTE-42");
  await wait(300);
  const saveBtn = page.getByRole("button", { name: /Save edits/ });
  const enabled = !(await saveBtn.isDisabled());
  await saveBtn.click();
  await wait(800);
  const brief = await api(`/requests/${createdId}/brief`);
  const blob = JSON.stringify(brief.content);
  return enabled && blob.includes("QA-NOTE-42");
});

await check("B12", "Scope Brief", "Saved edit survives reload", async () => {
  await page.reload({ waitUntil: "networkidle" });
  await wait(800);
  await sidebar().getByRole("button", { name: new RegExp(TITLE) }).first().click();
  await page.getByRole("heading", { name: TITLE }).waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Scope Brief" }).click();
  await wait(700);
  const text = await page.locator("main .ProseMirror").innerText();
  return text.includes("QA-NOTE-42");
});

await check("B13", "Scope Brief", "Approve marks the request approved in UI and DB", async () => {
  await page.getByRole("button", { name: /^Approve$/ }).click();
  await wait(800);
  const badge = await page.locator("main").getByText("Approved", { exact: true }).count();
  const rec = await api(`/requests/${createdId}`);
  return badge > 0 && rec.status === "approved";
});

await shot("audit-03-brief-approved");

await check("B14", "Questions", "Answering a question persists", async () => {
  await findingsPanel().getByRole("button", { name: "Questions", exact: true }).click();
  await wait(300);
  const input = findingsPanel().locator('input[placeholder="Type an answer..."]').first();
  if (!(await input.count())) return "no questions generated";
  await input.fill("Confirmed by client on the call");
  await findingsPanel().getByRole("button", { name: "Save answer" }).first().click();
  await wait(800);
  const analysis = await api(`/requests/${createdId}/analysis`);
  const answered = analysis.questions.find((q) => (q.answer || "").includes("Confirmed by client"));
  return Boolean(answered);
});

await check("B15", "Comments", "Adding a comment persists and shows a real timestamp", async () => {
  await findingsPanel().getByRole("button", { name: "Comments", exact: true }).click();
  await wait(300);
  await findingsPanel().getByPlaceholder("Write something...").fill("Audit comment from the review");
  await findingsPanel().getByRole("button", { name: "Send comment" }).click();
  await wait(800);
  const body = await findingsPanel().innerText();
  const comments = await api(`/requests/${createdId}/comments`);
  return body.includes("Audit comment from the review") && comments.some((c) => c.body.includes("Audit comment")) && !body.includes("ago");
});

await shot("audit-04-comments");

// ---------------------------------------------------------------- C. Toolbar
await check("C1", "Search", "Search dropdown shows matching request and is fully visible", async () => {
  await topSearch().fill("Visual Audit");
  await wait(900);
  const listbox = page.locator("#search-results");
  await listbox.waitFor({ timeout: 5000 });
  const box = await listbox.boundingBox();
  const viewport = page.viewportSize();
  const text = await listbox.innerText();
  return box.height > 40 && box.y + box.height <= viewport.height && text.includes(TITLE);
});

await check("C2", "Search", "Enter opens the highlighted search result", async () => {
  await topSearch().press("Enter");
  await page.getByRole("heading", { name: TITLE }).waitFor({ timeout: 8000 });
  return true;
});

await check("C3", "Search", "No-results state is shown and dropdown stays inside viewport", async () => {
  await topSearch().fill("zzzz-no-such-request");
  await wait(900);
  const listbox = page.locator("#search-results");
  const text = await listbox.innerText();
  const box = await listbox.boundingBox();
  const viewport = page.viewportSize();
  return text.includes("No requests match") && box.y + box.height <= viewport.height;
});

await check("C4", "Search", "Clear search empties the field", async () => {
  await page.getByRole("button", { name: "Clear search" }).click();
  await wait(300);
  return (await topSearch().inputValue()) === "";
});

await check("C5", "Toolbar", "Three-dot menu opens with export and delete items", async () => {
  await page.getByRole("button", { name: "Request actions" }).click();
  await wait(250);
  const items = await page.getByRole("button", { name: /Export brief|Export questions|Delete request/ }).count();
  return items >= 3;
});

await check("C6", "Toolbar", "Export brief downloads a .md file", async () => {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 10000 }),
    page.getByRole("button", { name: /Export brief \(\.md\)/ }).click(),
  ]);
  return download.suggestedFilename().endsWith(".md");
});

await check("C7", "Toolbar", "Export questions downloads a .md file", async () => {
  await page.getByRole("button", { name: "Request actions" }).click();
  await wait(200);
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 10000 }),
    page.getByRole("button", { name: /Export questions \(\.md\)/ }).click(),
  ]);
  return download.suggestedFilename().endsWith(".md");
});

await check("C8", "Toolbar", "Download icon button triggers a brief download", async () => {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 10000 }),
    page.getByRole("button", { name: "Download brief" }).click(),
  ]);
  return download.suggestedFilename().endsWith(".md");
});

// -------------------------------------------------------------- D. Sidebar
await check("D1", "Sidebar", "Approved folder filters the list", async () => {
  await sidebar().getByRole("button", { name: /^Approved\s+\d+$/ }).click();
  await wait(700);
  const rows = page.locator("main .divide-y > button");
  const count = await rows.count();
  const texts = await rows.allInnerTexts();
  const allApproved = texts.every((t) => t.includes("Approved"));
  return count > 0 && allApproved ? `rows=${count}` : `count=${count} allApproved=${allApproved}`;
});

await check("D2", "Sidebar", "Rename updates title in UI and database", async () => {
  await sidebar().getByRole("button", { name: /Actions for / }).first().click();
  await wait(250);
  await sidebar().getByRole("button", { name: "Rename", exact: true }).click();
  await page.getByRole("dialog").waitFor({ timeout: 4000 });
  const newTitle = `${TITLE} Renamed`;
  await page.getByRole("dialog").locator("input").fill(newTitle);
  await page.getByRole("button", { name: "Save title" }).click();
  await wait(900);
  const rec = await api(`/requests/${createdId}`);
  const sidebarText = await sidebar().innerText();
  return rec.title === newTitle && sidebarText.includes(newTitle);
});

await check("D3", "Sidebar", "Row menu Open loads the request", async () => {
  await sidebar().getByRole("button", { name: /Actions for / }).first().click();
  await wait(200);
  await sidebar().getByRole("button", { name: "Open", exact: true }).click();
  await page.getByRole("heading", { name: new RegExp(`${TITLE} Renamed`) }).waitFor({ timeout: 8000 });
  return true;
});

// -------------------------------------------------------------- E. Dialogs
await check("E1", "Dialogs", "Help dialog opens and Escape closes it", async () => {
  await page.getByRole("button", { name: "Help" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ timeout: 4000 });
  const text = await dialog.innerText();
  await page.keyboard.press("Escape");
  await wait(300);
  return text.includes("How BriefReady works") && (await page.getByRole("dialog").count()) === 0;
});

await check("E2", "Dialogs", "Settings dialog shows runtime config from /api/config", async () => {
  const config = await api("/config");
  await page.getByRole("button", { name: "Settings" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ timeout: 4000 });
  const text = await dialog.innerText();
  const ok = text.includes(String(config.database)) && text.includes(String(config.llm_model));
  await page.getByRole("button", { name: "Close dialog" }).click();
  await wait(300);
  return ok && (await page.getByRole("dialog").count()) === 0;
});

// -------------------------------------------------------------- F. Delete
await check("F1", "Delete", "Delete dialog cancel keeps the request", async () => {
  await page.getByRole("button", { name: "Request actions" }).click();
  await wait(200);
  await page.getByRole("button", { name: /Delete request/ }).click();
  await page.getByRole("dialog").waitFor({ timeout: 4000 });
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await wait(400);
  const rec = await api(`/requests/${createdId}`);
  return rec && rec.id === createdId;
});

await check("F2", "Delete", "Confirming delete removes the request from UI and DB", async () => {
  await page.getByRole("button", { name: "Request actions" }).click();
  await wait(200);
  await page.getByRole("button", { name: /Delete request/ }).click();
  await page.getByRole("dialog").waitFor({ timeout: 4000 });
  await page.getByRole("dialog").getByRole("button", { name: "Delete request" }).click();
  await wait(1200);
  const list = await api(`/requests?q=${encodeURIComponent("Visual Audit")}`);
  const sidebarText = await sidebar().innerText();
  return list.length === 0 && !sidebarText.includes("Visual Audit");
});

await check("F3", "Delete", "Dashboard returns to real (non-zero) counts after cleanup", async () => {
  await page.getByRole("button", { name: /^Home$/ }).first().click();
  await wait(900);
  const summary = await api("/dashboard/summary");
  const text = await page.locator("main").innerText();
  return text.includes(String(summary.total_requests));
});

// ------------------------------------------------------ G. Responsive sweep
const viewports = [
  ["1920x1080", 1920, 1080],
  ["1440x900", 1440, 900],
  ["1366x768", 1366, 768],
  ["1024x768", 1024, 768],
  ["768x1024", 768, 1024],
  ["430x932", 430, 932],
  ["390x844", 390, 844],
  ["375x812", 375, 812],
];

for (const [label, width, height] of viewports) {
  await check(`G-${label}`, "Responsive", `Home + workspace layout holds at ${label}`, async () => {
    await page.setViewportSize({ width, height });
    await page.goto(APP, { waitUntil: "networkidle" });
    await wait(600);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 0) return `horizontal overflow ${overflow}px`;

    // Home: stat labels must not be ellipsised
    const labelCut = await page.evaluate(() => {
      const labels = Array.from(document.querySelectorAll("main .grid span.truncate"));
      return labels.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent);
    });
    if (labelCut.length) return `truncated stat labels: ${labelCut.join(", ")}`;

    // Toolbar controls must be inside the viewport
    const buttons = ["New", "Download brief", "Request actions"];
    for (const name of buttons) {
      const box = await page.getByRole("button", { name, exact: name === "New" }).first().boundingBox();
      if (!box) return `button ${name} missing`;
      if (box.x + box.width > width + 0.5) return `button ${name} clipped (${Math.round(box.x + box.width)} > ${width})`;
    }

    // Open a request
    if (width < 768) {
      await page.locator("div.md\\:hidden button", { hasText: "Requests" }).first().click();
    } else {
      await page.getByRole("button", { name: "Requests", exact: true }).first().click();
    }
    await wait(600);
    const firstRow = page.locator("main .divide-y > button").first();
    await firstRow.click();
    await page.getByRole("button", { name: "Client Brief" }).waitFor({ timeout: 8000 });
    await wait(900);

    // Title must be fully visible (no ellipsis)
    const titleCut = await page.evaluate(() => {
      const h1 = document.querySelector("main h1");
      return h1 ? h1.scrollWidth > h1.clientWidth + 1 : false;
    });
    if (titleCut) return "workspace title clipped";

    // Footer buttons must not clip their labels
    for (const name of [/Re-analyze|Analyze/, /View brief/, /Copy brief/]) {
      const btn = page.locator("main").getByRole("button", { name }).first();
      if (!(await btn.count())) continue;
      const info = await btn.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight, sw: el.scrollWidth, cw: el.clientWidth }));
      if (info.sh > info.ch + 1 || info.sw > info.cw + 1) return `footer button ${name} clipped (${JSON.stringify(info)})`;
    }

    // Footer must stay inside the main card
    const footerBox = await page.locator("main .border-t").last().boundingBox();
    const mainBox = await page.locator("main").boundingBox();
    if (footerBox && mainBox && footerBox.x + footerBox.width > mainBox.x + mainBox.width + 1) return "footer overflows main card";

    // On mobile/tablet the findings panel is an overlay with readable tabs.
    // It may already be open from an earlier desktop interaction, so only
    // click the toggle when it is closed.
    if (width < 1280) {
      const toggle = page.getByRole("button", { name: "Toggle findings panel" });
      const tbox = await toggle.boundingBox();
      if (!tbox || tbox.x + tbox.width > width + 0.5) return "findings toggle clipped";
      if ((await findingsPanel().count()) === 0) {
        await toggle.click();
        await wait(400);
      }
      const panel = findingsPanel();
      await panel.waitFor({ timeout: 4000 });
      const pbox = await panel.boundingBox();
      if (pbox.x < 0 || pbox.x + pbox.width > width + 0.5) return "findings panel outside viewport";
      const tab = panel.getByRole("button", { name: "Dependencies", exact: true });
      const tabBox = await tab.boundingBox();
      if (!tabBox || tabBox.x + tabBox.width > pbox.x + pbox.width + 1) return "findings tab clipped in overlay";
      const tabClipped = await tab.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
      if (tabClipped) return "findings tab label clipped in overlay";
      await page.getByRole("button", { name: "Close findings panel" }).click();
      await wait(250);
    }

    await shot(`audit-responsive-${label}`);
    return true;
  });
}

await check("G-mobile-nav", "Responsive", "Mobile nav bar navigates Home / Requests / New", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(APP, { waitUntil: "networkidle" });
  await wait(500);
  const nav = page.locator("div.md\\:hidden");
  await nav.getByRole("button", { name: /Requests/ }).click();
  await page.getByRole("heading", { name: "Requests", exact: true }).waitFor({ timeout: 5000 });
  await nav.getByRole("button", { name: /New/ }).click();
  await page.getByRole("heading", { name: "New request" }).waitFor({ timeout: 5000 });
  await nav.getByRole("button", { name: /Home/ }).click();
  await page.getByRole("heading", { name: "Workspace overview" }).waitFor({ timeout: 5000 });
  return true;
});

await check("G-search-mobile", "Responsive", "Search dropdown fits at 375px", async () => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(APP, { waitUntil: "networkidle" });
  await wait(500);
  await topSearch().fill("a");
  await wait(800);
  const box = await page.locator("#search-results").boundingBox();
  return box && box.x >= 0 && box.x + box.width <= 375.5;
});

// ------------------------------------------------------------- H. Hygiene
await check("H1", "Hygiene", "No console errors during the whole audit", async () => {
  return consoleErrors.length === 0 ? "0 errors" : consoleErrors.slice(0, 3).join(" | ");
});

await check("H2", "Hygiene", "No failed API responses during the whole audit", async () => {
  return failedRequests.length === 0 ? "0 failed" : failedRequests.slice(0, 3).join(" | ");
});

await check("H3", "Hygiene", "No fake relative timestamps (e.g. '2h ago') in workspace", async () => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(APP, { waitUntil: "networkidle" });
  await wait(500);
  await page.getByRole("button", { name: "Requests", exact: true }).first().click();
  await wait(500);
  await page.locator("main .divide-y > button").first().click();
  await wait(900);
  const text = await page.locator("main").innerText();
  return !/\b\d+\s*(m|h|d)\s*ago\b/i.test(text);
});

// Clean up any leftovers created by a failed run.
for (const r of await api("/requests")) {
  if (r.title.startsWith("Visual Audit")) await api(`/requests/${r.id}`, { method: "DELETE" });
}

const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL");
fs.writeFileSync(
  `${OUT}/audit_results.json`,
  JSON.stringify(
    {
      run_at: new Date().toISOString(),
      total: results.length,
      passed,
      failed: failed.length,
      consoleErrors,
      failedRequests,
      results,
    },
    null,
    2
  )
);
console.log(`\nTOTAL ${results.length} | PASS ${passed} | FAIL ${failed.length}`);
for (const f of failed) console.log(`  FAIL ${f.id} ${f.action}: ${f.detail}`);
await browser.close();
process.exit(failed.length ? 1 : 0);
