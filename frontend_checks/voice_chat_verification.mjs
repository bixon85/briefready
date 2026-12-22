import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const ROOT = "C:/Users/darak/Downloads/wecodecoders";
const APP_URL = "http://127.0.0.1:3000";
const API = "http://127.0.0.1:8000/api";
const SHOTS = path.join(ROOT, "artifacts", "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const results = [];
const consoleErrors = [];
const createdRequestIds = new Set();

function record(id, name, ok, detail = "") {
  results.push({ id, name, status: ok ? "PASS" : "FAIL", detail });
  console.log(`${id.padEnd(6)} ${name.padEnd(58)} ${ok ? "PASS" : "FAIL"} ${detail}`);
}

function speechStub() {
  class FakeSpeechRecognition {
    constructor() {
      this.continuous = false;
      this.interimResults = false;
      this.lang = "";
      this.onstart = null;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      window.__speechInstances = window.__speechInstances || [];
      window.__speechInstances.push(this);
    }
    start() {
      window.__speech = this;
      this.started = true;
      window.setTimeout(() => {
        if (this.onstart) this.onstart();
      }, 5);
    }
    stop() {
      this.stopped = true;
      window.setTimeout(() => {
        if (this.onend) this.onend();
      }, 5);
    }
    abort() {
      this.aborted = true;
    }
  }
  window.SpeechRecognition = FakeSpeechRecognition;
  window.webkitSpeechRecognition = FakeSpeechRecognition;
  window.__emitSpeech = (transcript, isFinal) => {
    const rec = window.__speech;
    if (!rec || !rec.onresult) return;
    const result = Object.assign([{ transcript, confidence: 0.94 }], { isFinal });
    rec.onresult({ resultIndex: 0, results: [result] });
  };
  window.__emitSpeechError = (error) => {
    const rec = window.__speech;
    if (rec && rec.onerror) rec.onerror({ error });
  };
  window.__mediaRecorderCalls = 0;
  window.MediaRecorder = class {
    constructor() {
      window.__mediaRecorderCalls += 1;
    }
  };
}

async function apiJson(pathname, options = {}) {
  const res = await fetch(`${API}${pathname}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!res.ok) throw new Error(`${res.status} ${pathname}`);
  if (res.status === 204) return null;
  return res.json();
}

function attachDiagnostics(page, label) {
  page.on("console", (message) => {
    if (message.type() === "error") {
      const text = message.text();
      if (!text.includes("Failed to load resource")) consoleErrors.push(`${label}: ${text}`);
    }
  });
  page.on("response", async (response) => {
    try {
      if (response.request().method() === "POST" && /\/api\/requests$/.test(new URL(response.url()).pathname)) {
        if (response.status() === 201) {
          const body = await response.json();
          if (body?.id) createdRequestIds.add(body.id);
        }
      }
    } catch {
      // Response body may not be available.
    }
  });
}

async function openNewRequest(page) {
  await page.goto(APP_URL, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /New request/i }).first().click();
  await page.getByRole("heading", { name: "New request" }).waitFor({ timeout: 15000 });
  await page.getByTestId("voice-chat").waitFor({ timeout: 10000 });
}

async function waitForAssistant(page, count = 1, timeout = 240000) {
  await page.waitForFunction(
    (expected) => document.querySelectorAll('[data-testid="chat-assistant-message"]').length >= expected,
    count,
    { timeout }
  );
}

function assistantCards(page) {
  return page.locator('[data-testid="chat-assistant-message"]');
}

async function waitPressed(page, testId) {
  await page.waitForFunction(
    (id) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute("aria-pressed") === "true",
    testId,
    { timeout: 30000 }
  );
}

async function sendTyped(page, text) {
  const input = page.getByTestId("chat-input");
  await input.fill(text);
  await page.getByTestId("send-button").click();
}

async function newStubContext(browser, options = {}) {
  const context = await browser.newContext({
    viewport: options.viewport || { width: 1440, height: 900 },
  });
  await context.addInitScript(speechStub);
  return context;
}

const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  // ---------------------------------------------------------------- Page 1: voice flow
  {
    const context = await newStubContext(browser);
    const page = await context.newPage();
    attachDiagnostics(page, "voice-flow");
    let createPosts = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && /\/api\/requests$/.test(new URL(request.url()).pathname)) {
        createPosts += 1;
      }
    });

    await openNewRequest(page);
    const input = page.getByTestId("chat-input");
    const mic = page.getByTestId("mic-button");
    const status = page.getByTestId("voice-status");

    // 1. Idle
    await page.getByTestId("voice-status").filter({ hasText: "Speak your project request" }).waitFor({ timeout: 5000 });
    const idleText = await status.innerText();
    record("V01", "Idle state shows prompt and enabled microphone", idleText.includes("Speak your project request") && (await mic.isEnabled()), idleText.trim());
    const privacyText = await page.getByTestId("voice-chat").innerText();
    record("V02", "Composer includes privacy note and no audio storage", privacyText.includes("does not record or store raw audio") && (await page.locator("audio").count()) === 0, "privacy note + audio elements=0");
    record("V03", "Send is disabled while composer is empty", await page.getByTestId("send-button").isDisabled(), "");

    // 2. Permission denied
    await mic.click();
    await status.filter({ hasText: "Listening... Speak your project requirements." }).waitFor({ timeout: 5000 });
    await page.evaluate(() => window.__emitSpeechError("not-allowed"));
    await page.getByTestId("voice-error").waitFor({ timeout: 5000 });
    const deniedText = await page.getByTestId("voice-error").innerText();
    record("V04", "Permission denial shows actionable error and recovers", /permission/i.test(deniedText) && /denied/i.test(deniedText) && (await mic.isEnabled()), deniedText);
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_permission_denied.png") });

    // 3. Start listening
    await mic.click();
    await status.filter({ hasText: "Listening... Speak your project requirements." }).waitFor({ timeout: 5000 });
    const listeningText = await status.innerText();
    const pulse = await status.locator(".animate-ping").count();
    const timerBefore = await page.getByTestId("voice-timer").innerText();
    await page.waitForTimeout(1200);
    const timerAfter = await page.getByTestId("voice-timer").innerText();
    record(
      "V05",
      "Listening state shows pulsing indicator, timer and prompt",
      /Listening\.\.\. Speak your project requirements\./.test(listeningText) && pulse === 1 && /^0:0\d$/.test(timerBefore) && timerAfter !== timerBefore,
      `pulse=${pulse} timer ${timerBefore}->${timerAfter}`
    );
    record("V06", "Microphone button switches to Stop voice input", (await mic.getAttribute("aria-label")) === "Stop voice input", await mic.getAttribute("aria-label"));
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_listening.png") });

    // 4. Interim transcription
    await page.evaluate(() => window.__emitSpeech("Build a portfolio", false));
    await page.waitForTimeout(80);
    const interimValue = await input.inputValue();
    record("V07", "Interim transcript appears live in composer input", interimValue.includes("Build a portfolio") && (await input.isEditable()) === false, `value="${interimValue}"`);

    // 5. Final transcription
    const portfolioText =
      "Build a portfolio website with a home page, about page, project gallery and contact form. Launch on 15 March 2027.";
    await page.evaluate((text) => window.__emitSpeech(text, true), portfolioText);
    await page.waitForTimeout(80);
    const finalValue = await input.inputValue();
    record("V08", "Final transcript replaces interim text in composer", finalValue.includes("Launch on 15 March 2027") && !finalValue.includes("Build a portfolioBuild"), `value="${finalValue.slice(0, 80)}..."`);

    // 6. Stop midway and edit
    await mic.click();
    await status.filter({ hasText: "Transcript stopped" }).waitFor({ timeout: 5000 });
    const editableAfterStop = await input.isEditable();
    record("V09", "Stopping recognition keeps final transcript editable", editableAfterStop && (await mic.getAttribute("aria-label")) === "Start voice input", await status.innerText());

    await input.fill(`${portfolioText} It must support desktop and mobile devices.`);
    const editedValue = await input.inputValue();
    record("V10", "Edited transcript is accepted by composer", editedValue.endsWith("It must support desktop and mobile devices."), `length=${editedValue.length}`);

    // Stop midway during a second interim utterance keeps partial words
    await mic.click();
    await status.filter({ hasText: "Listening... Speak your project requirements." }).waitFor({ timeout: 5000 });
    await page.evaluate(() => window.__emitSpeech(" Additional notes", false));
    await page.waitForTimeout(60);
    await mic.click();
    await status.filter({ hasText: "Transcript stopped" }).waitFor({ timeout: 5000 });
    const partialKept = await input.inputValue();
    record("V11", "Stopping mid-utterance preserves partial transcript", partialKept.includes("Additional notes"), `value ends "${partialKept.slice(-40)}"`);
    await input.fill(`${portfolioText} It must support desktop and mobile devices.`);

    // 7-9. Send, loading, real analysis, assistant response
    const beforePosts = createPosts;
    await page.getByTestId("send-button").click();
    await page.getByTestId("chat-loading").waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
    const loadingVisible = await page.getByTestId("chat-loading").isVisible().catch(() => false);
    const userMessageText = await page.getByTestId("chat-user-message").first().innerText();
    record("V12", "Send shows visible user message and loading state", userMessageText.includes("Build a portfolio website") && loadingVisible, `loading=${loadingVisible}`);

    // Duplicate-send guard while analysis is in flight
    await page.evaluate(() => {
      const button = document.querySelector('[data-testid="send-button"]');
      if (button) {
        button.click();
        button.click();
      }
      const inputEl = document.querySelector('[data-testid="chat-input"]');
      if (inputEl) {
        inputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      }
    });

    await waitForAssistant(page, 1, 240000);
    const savedPortfolio = (await apiJson("/requests")).find((item) => item.original_text.includes("Launch on 15 March 2027"));
    const savedPortfolioAnalysis = savedPortfolio ? await apiJson(`/requests/${savedPortfolio.id}/analysis`) : null;
    const firstAssistant = (await assistantCards(page)).first();
    const assistantText = await firstAssistant.innerText();
    const duplicateGuardOk = createPosts === beforePosts + 1 && (await page.getByTestId("chat-user-message").count()) === 1;
    record("V13", "Duplicate send is prevented during analysis", duplicateGuardOk, `POST /api/requests delta=${createPosts - beforePosts}, user messages=${await page.getByTestId("chat-user-message").count()}`);
    record("V14", "Loading state clears after real analysis completes", !(await page.getByTestId("chat-loading").isVisible().catch(() => false)), "");

    const savedCountsMatch = Boolean(savedPortfolioAnalysis) &&
      assistantText.includes(String(savedPortfolioAnalysis.summary.requirement_count)) &&
      assistantText.includes(String(savedPortfolioAnalysis.summary.finding_count)) &&
      assistantText.includes(String(savedPortfolioAnalysis.summary.question_count)) &&
      assistantText.includes(savedPortfolioAnalysis.id.slice(0, 8));
    record(
      "V15",
      "Assistant reply is built from the real saved analysis",
      savedCountsMatch,
      savedPortfolioAnalysis
        ? `request=${savedPortfolio.id} analysis=${savedPortfolioAnalysis.id.slice(0, 8)} req=${savedPortfolioAnalysis.summary.requirement_count} findings=${savedPortfolioAnalysis.summary.finding_count} questions=${savedPortfolioAnalysis.summary.question_count} engine=${savedPortfolioAnalysis.engine}`
        : "no saved analysis"
    );
    record("V16", "Assistant response exposes all five action links", (await firstAssistant.locator('[data-testid^="chat-action-"]').count()) === 5, `actions=${await firstAssistant.locator('[data-testid^="chat-action-"]').count()}`);
    record("V17", "No raw audio recorded and composer resets after send", (await page.evaluate(() => window.__mediaRecorderCalls)) === 0 && (await input.inputValue()) === "", `MediaRecorder calls=${await page.evaluate(() => window.__mediaRecorderCalls)}`);
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_assistant_response.png") });

    // 10. Action: View requirements
    await firstAssistant.getByTestId("chat-action-requirements").click();
    await page.getByTestId("tab-requirements").waitFor({ timeout: 30000 });
    await waitPressed(page, "tab-requirements");
    const requirementsActive = (await page.getByTestId("tab-requirements").getAttribute("aria-pressed")) === "true";
    const mainText = await page.locator("main").innerText();
    record("V18", "View requirements opens the saved request requirements tab", requirementsActive && mainText.includes("Portfolio website") && mainText.includes("Launch on 15 March 2027"), `aria-pressed=${requirementsActive}`);
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_action_requirements.png") });
    await context.close();
  }

  // ---------------------------------------------------------------- Page 2: typed input + conversation history + evidence action
  {
    const context = await newStubContext(browser);
    const page = await context.newPage();
    attachDiagnostics(page, "history");
    await openNewRequest(page);
    await sendTyped(page, "Build a website with login and product listings.");
    await waitForAssistant(page, 1, 240000);
    await sendTyped(page, "Create a portfolio website with a contact form.");
    await waitForAssistant(page, 2, 240000);
    const userCount = await page.getByTestId("chat-user-message").count();
    const assistantCount = await assistantCards(page).count();
    const historyText = await page.getByTestId("chat-messages").innerText();
    record(
      "V19",
      "Typed input works and conversation history keeps both turns",
      userCount === 2 && assistantCount === 2 && historyText.includes("Build a website with login and product listings.") && historyText.includes("Create a portfolio website with a contact form."),
      `user=${userCount} assistant=${assistantCount}`
    );
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_history.png") });

    const lastAssistant = (await assistantCards(page)).last();
    await lastAssistant.getByTestId("chat-action-evidence").click();
    await page.getByTestId("tab-source").waitFor({ timeout: 30000 });
    await page.waitForFunction(
      () => document.querySelector("main")?.innerText.includes("Create a portfolio website with a contact form."),
      null,
      { timeout: 30000 }
    );
    const sourceActive = (await page.getByTestId("tab-source").getAttribute("aria-pressed")) === "true";
    const sourceText = await page.locator("main").innerText();
    record("V20", "View evidence opens the source tab with saved evidence", sourceActive && sourceText.includes("Create a portfolio website with a contact form."), `aria-pressed=${sourceActive}`);
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_action_evidence.png") });
    await context.close();
  }

  // ---------------------------------------------------------------- Page 3: risks action
  {
    const context = await newStubContext(browser);
    const page = await context.newPage();
    attachDiagnostics(page, "risks");
    await openNewRequest(page);
    await sendTyped(page, "Build a modern e-commerce website quickly, with product listings and online payment.");
    await waitForAssistant(page, 1, 240000);
    await (await assistantCards(page)).first().getByTestId("chat-action-risks").click();
    await page.locator("aside").filter({ hasText: "Findings" }).waitFor({ timeout: 30000 });
    await page.waitForFunction(
      () => {
        const aside = [...document.querySelectorAll("aside")].find((el) => el.innerText.includes("Findings"));
        const main = document.querySelector("main");
        return Boolean(
          aside &&
            aside.innerText.includes("Scope confidence") &&
            aside.innerText.includes("Vague term") &&
            main &&
            !main.innerText.includes("Loading request")
        );
      },
      null,
      { timeout: 30000 }
    );
    const radarPressed = (await page.locator('aside button[aria-label="Risk Radar"]').getAttribute("aria-pressed")) === "true";
    const asideText = await page.locator("aside").filter({ hasText: "Findings" }).innerText();
    record("V21", "View risks opens Findings panel on Risk Radar", radarPressed && asideText.includes("Scope confidence") && asideText.includes("Vague term"), `aria-pressed=${radarPressed}`);
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_action_risks.png") });
    await context.close();
  }

  // ---------------------------------------------------------------- Page 4: questions action
  {
    const context = await newStubContext(browser);
    const page = await context.newPage();
    attachDiagnostics(page, "questions");
    await openNewRequest(page);
    await sendTyped(page, "Build an online shopping website where users can browse and purchase products.");
    await waitForAssistant(page, 1, 240000);
    await (await assistantCards(page)).first().getByTestId("chat-action-questions").click();
    await page.locator("aside").filter({ hasText: "Findings" }).waitFor({ timeout: 30000 });
    await page.waitForFunction(
      () => {
        const aside = [...document.querySelectorAll("aside")].find((el) => el.innerText.includes("Findings"));
        const main = document.querySelector("main");
        return Boolean(
          aside &&
            aside.querySelector('button[aria-label="Questions"][aria-pressed="true"]') &&
            aside.innerText.toLowerCase().includes("blocking") &&
            main &&
            !main.innerText.includes("Loading request")
        );
      },
      null,
      { timeout: 30000 }
    );
    const questionsPressed = (await page.locator('aside button[aria-label="Questions"]').getAttribute("aria-pressed")) === "true";
    const asideText = await page.locator("aside").filter({ hasText: "Findings" }).innerText();
    const answerInputs = await page.locator('aside input[placeholder="Type an answer..."]').count();
    record("V22", "Review clarification questions opens Questions tab", questionsPressed && /blocking/i.test(asideText) && answerInputs > 0, `aria-pressed=${questionsPressed} answerInputs=${answerInputs}`);
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_action_questions.png") });
    await context.close();
  }

  // ---------------------------------------------------------------- Page 5: voice/typing switch + brief action
  {
    const context = await newStubContext(browser);
    const page = await context.newPage();
    attachDiagnostics(page, "brief");
    await openNewRequest(page);
    const input = page.getByTestId("chat-input");
    const mic = page.getByTestId("mic-button");
    await mic.click();
    await page.getByTestId("voice-status").filter({ hasText: "Listening... Speak your project requirements." }).waitFor({ timeout: 5000 });
    await page.evaluate(() => window.__emitSpeech("Develop a learning platform", false));
    await page.waitForTimeout(60);
    await mic.click();
    await page.getByTestId("voice-status").filter({ hasText: "Transcript stopped" }).waitFor({ timeout: 5000 });
    const afterVoice = await input.inputValue();
    await input.fill(`${afterVoice} for students and teachers with login.`);
    const switched = await input.inputValue();
    record("V23", "User can switch from voice to typing before sending", switched.includes("Develop a learning platform") && switched.includes("for students and teachers with login."), `value="${switched}"`);
    await page.getByTestId("send-button").click();
    await waitForAssistant(page, 1, 240000);
    await (await assistantCards(page)).first().getByTestId("chat-action-brief").click();
    await page.getByTestId("tab-brief").waitFor({ timeout: 30000 });
    await waitPressed(page, "tab-brief");
    const briefActive = (await page.getByTestId("tab-brief").getAttribute("aria-pressed")) === "true";
    const mainText = await page.locator("main").innerText();
    record("V24", "Open project brief opens the Scope Brief tab", briefActive && mainText.includes("Scope Brief") && /Draft|Approved/.test(mainText), `aria-pressed=${briefActive}`);
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_action_brief.png") });
    await context.close();
  }

  // ---------------------------------------------------------------- Page 6: API failure + retry
  {
    const context = await newStubContext(browser);
    const page = await context.newPage();
    attachDiagnostics(page, "retry");
    await openNewRequest(page);
    let failOnce = true;
    await page.route("**/api/requests/*/analyze", async (route) => {
      if (failOnce) {
        failOnce = false;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ detail: "Simulated analysis outage" }),
        });
      } else {
        await route.continue();
      }
    });
    await sendTyped(page, "Build a website.");
    await page.getByTestId("chat-error-message").waitFor({ timeout: 30000 });
    const errorText = await page.getByTestId("chat-error-message").innerText();
    const retryVisible = await page.getByTestId("chat-retry-button").isVisible();
    record("V25", "Analysis failure shows error state with Retry", errorText.includes("Simulated analysis outage") && retryVisible, errorText.replace(/\n/g, " | "));
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_error_retry.png") });

    await page.getByTestId("chat-retry-button").click();
    await waitForAssistant(page, 1, 240000);
    const userCount = await page.getByTestId("chat-user-message").count();
    const errorGone = (await page.getByTestId("chat-error-message").count()) === 0;
    const retryAssistantCount = await assistantCards(page).count();
    record("V26", "Retry succeeds without duplicating the user message", userCount === 1 && errorGone && retryAssistantCount === 1, `user=${userCount} errors=${await page.getByTestId("chat-error-message").count()} assistant=${retryAssistantCount}`);
    await page.unroute("**/api/requests/*/analyze");
    await context.close();
  }

  // ---------------------------------------------------------------- Page 7: speech network error, generic error, long request
  {
    const context = await newStubContext(browser);
    const page = await context.newPage();
    attachDiagnostics(page, "speech-errors");
    await openNewRequest(page);
    const mic = page.getByTestId("mic-button");
    const input = page.getByTestId("chat-input");

    await mic.click();
    await page.getByTestId("voice-status").filter({ hasText: "Listening... Speak your project requirements." }).waitFor({ timeout: 5000 });
    await page.evaluate(() => window.__emitSpeech("Build a modern", false));
    await page.waitForTimeout(50);
    await page.evaluate(() => window.__emitSpeechError("network"));
    await page.getByTestId("voice-error").waitFor({ timeout: 5000 });
    const networkText = await page.getByTestId("voice-error").innerText();
    record("V27", "Speech network interruption shows error and preserves partial transcript", /network connection/i.test(networkText) && (await input.inputValue()).includes("Build a modern"), networkText);

    await mic.click();
    await page.getByTestId("voice-status").filter({ hasText: "Listening... Speak your project requirements." }).waitFor({ timeout: 5000 });
    await page.evaluate(() => window.__emitSpeechError("unknown"));
    await page.getByTestId("voice-error").waitFor({ timeout: 5000 });
    const genericText = await page.getByTestId("voice-error").innerText();
    record("V28", "Generic recognition error is handled gracefully", /Speech recognition hit an error/i.test(genericText) && (await mic.isEnabled()), genericText);

    await input.fill("");
    await mic.click();
    await page.getByTestId("voice-status").filter({ hasText: "Listening... Speak your project requirements." }).waitFor({ timeout: 5000 });
    const longText = "Build a comprehensive platform for students, teachers and administrators. ".repeat(18).trim();
    await page.evaluate((text) => window.__emitSpeech(text, true), longText);
    await page.waitForTimeout(80);
    const longValue = await input.inputValue();
    const counterText = await page.getByTestId("voice-chat").innerText();
    record("V29", "Long voice transcript is accepted within the 8000 character limit", longValue.length > 900 && longValue.length <= 8000 && counterText.includes(`${longValue.length} / 8000`) && (await page.getByTestId("send-button").isEnabled()), `length=${longValue.length}`);
    await mic.click();
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_long_request.png") });
    await context.close();
  }

  // ---------------------------------------------------------------- Unsupported browser context
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    await context.addInitScript(() => {
      window.SpeechRecognition = undefined;
      window.webkitSpeechRecognition = undefined;
    });
    const page = await context.newPage();
    attachDiagnostics(page, "unsupported");
    await openNewRequest(page);
    const mic = page.getByTestId("mic-button");
    await page.getByTestId("voice-status").filter({ hasText: "isn't supported in this browser" }).waitFor({ timeout: 5000 });
    const statusText = await page.getByTestId("voice-status").innerText();
    record("V30", "Unsupported browser disables microphone with fallback guidance", (await mic.isDisabled()) && /isn't supported in this browser/i.test(statusText), statusText.trim());
    await sendTyped(page, "Build a website with login and product listings.");
    await waitForAssistant(page, 1, 240000);
    const unsupportedAssistantCount = await assistantCards(page).count();
    record("V31", "Typed request still works when voice is unsupported", unsupportedAssistantCount === 1, `assistant=${unsupportedAssistantCount}`);
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_unsupported_browser.png") });
    await context.close();
  }

  // ---------------------------------------------------------------- Mobile context
  {
    const context = await newStubContext(browser, { viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    attachDiagnostics(page, "mobile");
    await openNewRequest(page);
    const overflowIdle = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    const mic = page.getByTestId("mic-button");
    const input = page.getByTestId("chat-input");
    const send = page.getByTestId("send-button");
    const inputBox = await input.boundingBox();
    const micBox = await mic.boundingBox();
    const sendBox = await send.boundingBox();
    const inViewport = [inputBox, micBox, sendBox].every((box) => box && box.x >= 0 && box.x + box.width <= 391);
    record("V32", "Mobile layout fits composer, microphone and send in viewport", overflowIdle && inViewport, `overflowFree=${overflowIdle} boxes=${JSON.stringify({ inputBox, micBox, sendBox })}`);
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_mobile_idle.png") });

    await mic.click();
    await page.getByTestId("voice-status").filter({ hasText: "Listening... Speak your project requirements." }).waitFor({ timeout: 5000 });
    await page.evaluate(() => window.__emitSpeech("Build a website", false));
    await page.waitForTimeout(60);
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_mobile_listening.png") });
    await page.evaluate(() => window.__emitSpeech("Build a website with login and product listings.", true));
    await page.waitForTimeout(60);
    await mic.click();
    await page.getByTestId("voice-status").filter({ hasText: "Transcript stopped" }).waitFor({ timeout: 5000 });
    await send.click();
    await waitForAssistant(page, 1, 240000);
    const overflowAfter = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    const assistant = (await assistantCards(page)).first();
    const actionsVisible = (await assistant.locator('[data-testid^="chat-action-"]').count()) === 5;
    record("V33", "Mobile voice send produces assistant reply without overflow", overflowAfter && actionsVisible && (await assistant.innerText()).includes("Analysis saved for"), `overflowFree=${overflowAfter} actions=${await assistant.locator('[data-testid^="chat-action-"]').count()}`);
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_mobile_assistant.png") });

    await assistant.getByTestId("chat-action-brief").click();
    await page.getByTestId("tab-brief").waitFor({ timeout: 30000 });
    await waitPressed(page, "tab-brief");
    const overflowBrief = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    record("V34", "Mobile action navigation to project brief works", (await page.getByTestId("tab-brief").getAttribute("aria-pressed")) === "true" && overflowBrief, `overflowFree=${overflowBrief}`);
    await page.screenshot({ path: path.join(SHOTS, "voice_chat_mobile_brief.png") });
    await context.close();
  }
} finally {
  await browser.close();
}

record("B01", "No unexpected browser console errors", consoleErrors.length === 0, consoleErrors.slice(0, 5).join(" || "));

const passed = results.filter((item) => item.status === "PASS").length;
const failed = results.length - passed;
const payload = {
  timestamp: new Date().toISOString(),
  url: APP_URL,
  total: results.length,
  passed,
  failed,
  real_microphone: false,
  speech_recognition: "Web Speech API stubbed in Playwright for deterministic interim/final/error events; backend pipeline is real",
  created_request_ids: [...createdRequestIds],
  results,
  console_errors: consoleErrors,
};
const outFile = path.join(ROOT, "artifacts", `voice_chat_verification_${stamp}.json`);
fs.writeFileSync(outFile, JSON.stringify(payload, null, 2));
console.log(`\nRESULT ${passed}/${results.length} passed, ${failed} failed`);
console.log(`JSON ${outFile}`);
console.log(`CREATED_IDS ${[...createdRequestIds].join(",")}`);
if (failed > 0) process.exitCode = 1;

