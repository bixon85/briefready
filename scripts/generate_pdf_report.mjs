/**
 * Render the final QA Markdown report as a real PDF using Chrome print.
 * Run from frontend/: node ../scripts/generate_pdf_report.mjs
 */
import { chromium } from "playwright";
import fs from "fs";

const ROOT = "C:/Users/darak/Downloads/wecodecoders";
const SOURCE = `${ROOT}/artifacts/BRIEFREADY_COMPLETE_FEATURE_VERIFICATION.md`;
const OUTPUT = `${ROOT}/artifacts/BriefReady_Complete_Feature_Verification.pdf`;
const markdown = fs.readFileSync(SOURCE, "utf8");

function inline(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

function isTableSeparator(line) {
  return /^\|(?:\s*:?-+:?\s*\|)+$/.test(line.trim());
}

function renderTable(lines, start) {
  const rows = [];
  let i = start;
  while (i < lines.length && lines[i].trim().startsWith("|")) {
    rows.push(lines[i].trim());
    i++;
  }
  const cells = (row) => row.slice(1, -1).split("|").map((c) => c.trim());
  const header = cells(rows[0]);
  const body = rows.slice(2).map(cells);
  const isMatrix = header.includes("Status") && header.includes("API/DB");
  const html = [
    `<table${isMatrix ? ' class="matrix"' : ""}><thead><tr>`,
    ...header.map((h) => `<th>${inline(h)}</th>`),
    "</tr></thead><tbody>",
    ...body.map((row) => `<tr>${row.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`),
    "</tbody></table>",
  ].join("");
  return { html, next: i };
}

const lines = markdown.split(/\r?\n/);
const out = [];
let paragraph = [];
let inList = false;

function flushParagraph() {
  if (paragraph.length) {
    out.push(`<p>${inline(paragraph.join(" "))}</p>`);
    paragraph = [];
  }
}
function closeList() {
  if (inList) {
    out.push("</ul>");
    inList = false;
  }
}

for (let i = 0; i < lines.length; i++) {
  const line = lines[i].trim();
  if (!line) {
    flushParagraph();
    closeList();
    continue;
  }
  if (line.startsWith("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
    flushParagraph();
    closeList();
    const table = renderTable(lines, i);
    out.push(table.html);
    i = table.next - 1;
    continue;
  }
  if (/^###\s/.test(line)) {
    flushParagraph(); closeList();
    out.push(`<h3>${inline(line.slice(4))}</h3>`);
  } else if (/^##\s/.test(line)) {
    flushParagraph(); closeList();
    out.push(`<h2>${inline(line.slice(3))}</h2>`);
  } else if (/^#\s/.test(line)) {
    flushParagraph(); closeList();
    out.push(`<h1>${inline(line.slice(2))}</h1>`);
  } else if (/^---$/.test(line)) {
    flushParagraph(); closeList();
    out.push("<hr/>");
  } else if (/^-\s/.test(line)) {
    flushParagraph();
    if (!inList) { out.push("<ul>"); inList = true; }
    out.push(`<li>${inline(line.slice(2))}</li>`);
  } else {
    paragraph.push(line);
  }
}
flushParagraph();
closeList();

const html = `<!doctype html><html><head><meta charset="utf-8"/><style>
@page { size: A4; }
* { box-sizing: border-box; }
body { font-family: "Segoe UI", Arial, sans-serif; color: #1e293b; font-size: 9.6pt; line-height: 1.45; margin: 0; }
h1 { font-size: 19pt; color: #4338ca; margin: 0 0 10px; }
h2 { font-size: 13pt; color: #3730a3; border-bottom: 2px solid #e0e7ff; padding-bottom: 4px; margin: 16px 0 8px; page-break-after: avoid; }
h3 { font-size: 11pt; color: #334155; margin: 12px 0 5px; page-break-after: avoid; }
p { margin: 5px 0 8px; }
ul { margin: 4px 0 8px; padding-left: 18px; }
li { margin: 2px 0; }
table { width: 100%; border-collapse: collapse; margin: 8px 0 12px; font-size: 7.6pt; page-break-inside: auto; }
th { background: #eef2ff; color: #312e81; text-align: left; padding: 4px 5px; border: 1px solid #c7d2fe; }
td { padding: 3px 5px; border: 1px solid #e2e8f0; vertical-align: top; word-break: break-word; }
table.matrix td:nth-last-child(-n+3), table.matrix th:nth-last-child(-n+3) { white-space: nowrap; }
tr { page-break-inside: avoid; }
code { background: #f1f5f9; padding: 1px 3px; border-radius: 3px; font-size: 8.5pt; }
strong { color: #0f172a; }
hr { border: 0; border-top: 1px solid #e2e8f0; margin: 12px 0; }
</style></head><body>${out.join("")}</body></html>`;

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage();
await page.setContent(html, { waitUntil: "load" });
await page.pdf({
  path: OUTPUT,
  format: "A4",
  printBackground: true,
  margin: { top: "16mm", bottom: "16mm", left: "13mm", right: "13mm" },
  displayHeaderFooter: true,
  headerTemplate: '<div style="font-size:8px;color:#64748b;width:100%;padding:0 13mm;">BriefReady — Complete Feature Verification</div>',
  footerTemplate: '<div style="font-size:8px;color:#64748b;width:100%;text-align:right;padding:0 13mm;">Page <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
});
await browser.close();
console.log(`PDF: ${OUTPUT}`);
console.log(`bytes: ${fs.statSync(OUTPUT).size}`);
