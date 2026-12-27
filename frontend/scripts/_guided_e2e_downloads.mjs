// Capture real export downloads from Step 8 and save them for byte/content inspection.
import { chromium } from "playwright";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const OUT = path.join(os.tmpdir(), "opencode", "guided_verify");
const DL = path.join(OUT, "downloads"); fs.mkdirSync(DL, { recursive: true });
const state = JSON.parse(fs.readFileSync(path.join(OUT, "state.json"), "utf8"));
const BASE = state.base || "http://localhost:3100"; const pid = state.projectId;
const browser = await chromium.launch({ headless: true, executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: path.join(OUT, "storage.json"), acceptDownloads: true });
await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE }).catch(() => {});
const page = await context.newPage();
const errors = []; const bad = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
page.on("response", (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url().replace(BASE, "")}`); });
await page.goto(`${BASE}/?project=${pid}&step=8`, { waitUntil: "domcontentloaded" });
await page.getByRole("heading", { name: /Your application is ready to review/i }).waitFor({ timeout: 30000 });
await page.waitForTimeout(2500);
const saved = {};
for (const [key, testid] of [["zip", "export-zip"], ["pdf", "export-srs-pdf"], ["report", "export-test-report"]]) {
  const btn = page.getByTestId(testid);
  await btn.scrollIntoViewIfNeeded();
  if (await btn.isDisabled().catch(() => true)) { saved[key] = { error: "button disabled" }; continue; }
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 45000 }), btn.click()]);
  const name = download.suggestedFilename();
  const target = path.join(DL, name);
  await download.saveAs(target);
  saved[key] = { filename: name, bytes: fs.statSync(target).size, path: target };
  await page.waitForTimeout(800);
}
// copy brief again (clipboard)
await page.getByTestId("copy-brief").scrollIntoViewIfNeeded();
await page.getByTestId("copy-brief").click();
await page.getByText(/Copied .* characters of project brief Markdown/i).first().waitFor({ timeout: 10000 }).catch(() => {});
const clip = await page.evaluate(async () => { try { const t = await navigator.clipboard.readText(); return { length: t.length, head: t.slice(0, 200), hasTitle: /Harbor Tool Share/.test(t), hasVersion: /Brief version 4/.test(t) }; } catch (e) { return { error: String(e) }; } });
console.log(JSON.stringify({ saved, clip, errors, bad }, null, 2));
fs.writeFileSync(path.join(OUT, "downloads-results.json"), JSON.stringify({ saved, clip, errors, bad }, null, 2));
await browser.close();
