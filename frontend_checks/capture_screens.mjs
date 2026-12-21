import { chromium } from "playwright";
import fs from "fs";

const API = "http://127.0.0.1:8000/api";
const OUT = process.argv[2] || "C:/Users/darak/Downloads/wecodecoders/artifacts/screenshots/before";
const FRESH = process.argv.includes("--fresh");
const createdIds = [];

async function apiCall(pathname, options = {}) {
  const res = await fetch(`${API}${pathname}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (res.status === 204) return null;
  return res.json();
}

async function seed() {
  const existing = await apiCall("/requests");
  if (existing.length > 0) {
    for (const r of existing) createdIds.push(r.id);
    return;
  }
  const seedData = [
    {
      title: "Bakery e-commerce website",
      client_name: "Sweet Crumb Bakery",
      text:
        "We need a responsive e-commerce website for our bakery. Customers should be able to browse products, add items to a shopping cart and pay online with Stripe. Admin staff must be able to upload product photos and update prices. We need the site launched within 6 weeks. The design should be modern and easy to use. We also need email notifications when an order is placed. The client will provide all product descriptions and images.",
      approve: false,
    },
    {
      title: "Mobile food delivery app",
      client_name: "QuickBite",
      text:
        "Create an Android and iOS food delivery application with customer login, restaurant listings, order tracking and push notifications. The design must be modern and fast.",
      approve: false,
    },
    {
      title: "Conflicting deadline brief",
      client_name: "Northwind Studio",
      text:
        "Build a booking website. Delivery in 15 days. Later we agreed delivery in 30 days. It must be easy and fast.",
      approve: true,
    },
  ];
  for (const item of seedData) {
    const created = await apiCall("/requests", {
      method: "POST",
      body: JSON.stringify({ title: item.title, client_name: item.client_name, text: item.text }),
    });
    await apiCall(`/requests/${created.id}/analyze`, { method: "POST" });
    if (item.approve) await apiCall(`/requests/${created.id}/approve`, { method: "POST" });
    createdIds.push(created.id);
  }
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/desktop/${name}.png`, fullPage: false });
};
const sidebar = () => page.locator("aside").filter({ hasText: "Folders" });
const wait = (ms) => page.waitForTimeout(ms);

// Empty state first (only when database starts empty)
if (FRESH) {
  const existing = await apiCall("/requests");
  for (const r of existing) await apiCall(`/requests/${r.id}`, { method: "DELETE" });
}
const initial = await apiCall("/requests");
if (initial.length === 0) {
  await page.goto("http://127.0.0.1:3000", { waitUntil: "networkidle" });
  await wait(700);
  await shot("01-home-empty");
}

await seed();
await page.goto("http://127.0.0.1:3000", { waitUntil: "networkidle" });
await wait(900);
await shot("02-home-populated");

await page.getByRole("button", { name: "Requests", exact: true }).first().click();
await wait(500);
await shot("03-requests-all");

await sidebar().getByRole("button", { name: /^Needs Review\s+\d+$/ }).click();
await wait(500);
await shot("04-requests-needs-review");

await sidebar().getByRole("button", { name: /^Approved\s+\d+$/ }).click();
await wait(500);
await shot("05-requests-approved");

await page.getByRole("button", { name: /^New$/ }).click();
await wait(400);
await shot("06-new-request-empty");
await page.getByPlaceholder("e.g. Bakery e-commerce website").fill("Sample draft title");
await page.getByLabel("Client brief").fill("Build a modern booking website quickly with online payment.");
await wait(300);
await shot("07-new-request-filled");

// Open Bakery request
await sidebar().getByRole("button", { name: /Bakery e-commerce website/ }).first().click();
await wait(1400);
await shot("08-workspace-source");
await page.getByRole("button", { name: "Requirements" }).click();
await wait(500);
await shot("09-workspace-requirements");
await page.locator("main .thin-scroll").first().evaluate((el) => { el.scrollTop = el.scrollHeight; });
await wait(400);
await shot("10-workspace-requirements-bottom");

await page.getByRole("button", { name: "Scope Brief" }).click();
await wait(800);
await shot("11-workspace-brief");
await page.locator("main .thin-scroll").first().evaluate((el) => { el.scrollTop = el.scrollHeight; });
await wait(400);
await shot("12-workspace-brief-bottom");

// Findings tabs on Bakery
await page.getByRole("button", { name: /Risk Radar/ }).click();
await wait(300);
await shot("13-findings-radar");
await page.getByRole("button", { name: /dependencies/i }).click();
await wait(300);
await shot("14-findings-dependencies");
await page.getByRole("button", { name: /^questions$/i }).click();
await wait(300);
await shot("15-findings-questions");
await page.getByRole("button", { name: /^comments$/i }).click();
await wait(300);
await shot("16-findings-comments");

// Conflicts on the conflicting request
await sidebar().getByRole("button", { name: /Conflicting deadline brief/ }).first().click();
await wait(1300);
await page.getByRole("button", { name: /^conflicts$/i }).click();
await wait(400);
await shot("17-findings-conflicts");

// Search states
const search = page.locator('header input[aria-label="Search requests"]');
await search.fill("Bakery");
await wait(800);
await shot("18-search-results");
await search.fill("zzzz-no-such");
await wait(800);
await shot("19-search-empty");
await page.getByRole("button", { name: "Clear search" }).click();
await wait(300);

// Toolbar menu + delete dialog
await page.getByRole("button", { name: "Request actions" }).click();
await wait(300);
await shot("20-toolbar-menu");
await page.getByRole("button", { name: /Delete request/ }).click();
await wait(300);
await shot("21-delete-dialog");
await page.getByRole("button", { name: "Cancel" }).click();
await wait(300);

// Sidebar row menu + rename dialog
await sidebar().getByRole("button", { name: /Actions for Mobile food delivery app/ }).click();
await wait(300);
await shot("22-sidebar-row-menu");
await sidebar().getByRole("button", { name: "Rename", exact: true }).click();
await wait(300);
await shot("23-rename-dialog");
await page.getByRole("button", { name: "Cancel" }).click();
await wait(300);

// Help + settings
await page.getByRole("button", { name: "Help" }).click();
await wait(300);
await shot("24-help-dialog");
await page.keyboard.press("Escape");
await wait(300);
await page.getByRole("button", { name: "Settings" }).click();
await wait(400);
await shot("25-settings-dialog");
await page.keyboard.press("Escape");
await wait(300);

// Responsive screenshots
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
  await page.setViewportSize({ width, height });
  await page.goto("http://127.0.0.1:3000", { waitUntil: "networkidle" });
  await wait(800);
  await page.screenshot({ path: `${OUT}/responsive/home-${label}.png`, fullPage: false });

  // Open the first request through visible navigation
  if (width < 768) {
    const mobileRequests = page.locator('div.md\\:hidden button', { hasText: "Requests" });
    if (await mobileRequests.count()) {
      await mobileRequests.first().click();
    }
  } else {
    await page.getByRole("button", { name: "Requests", exact: true }).first().click();
  }
  await wait(500);
  const firstRow = page.locator("main .divide-y > button").first();
  if (await firstRow.count()) {
    await firstRow.click();
    await wait(1400);
    await page.screenshot({ path: `${OUT}/responsive/workspace-${label}.png`, fullPage: false });
    if (width <= 430) {
      await page.getByRole("button", { name: "Toggle findings panel" }).click();
      await wait(400);
      await page.screenshot({ path: `${OUT}/responsive/findings-${label}.png`, fullPage: false });
      await page.getByRole("button", { name: "Close findings panel" }).click();
      await wait(200);
    }
  }
}

const overflow = {};
for (const [label, width, height] of viewports) {
  await page.setViewportSize({ width, height });
  await page.goto("http://127.0.0.1:3000", { waitUntil: "networkidle" });
  await wait(500);
  overflow[label] = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

fs.writeFileSync(
  `${OUT}/capture_meta.json`,
  JSON.stringify({ captured_at: new Date().toISOString(), consoleErrors: errors, horizontalOverflow: overflow, seededIds: createdIds }, null, 2)
);
console.log("screenshots captured to", OUT);
console.log("console errors:", errors.length, errors.slice(0, 3));
console.log("horizontal overflow:", overflow);
await browser.close();
