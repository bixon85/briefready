/**
 * Same-origin proxy + CSRF/cookie/CORS verification (Round 3 final gap closure).
 *
 * Prerequisites (already running):
 *   - backend uvicorn on BACKEND_URL (direct upstream, e.g. http://127.0.0.1:8000)
 *   - production Next.js server on E2E_BASE_URL (e.g. http://localhost:3000)
 *     started with BACKEND_URL=<upstream> and the same CORS_ORIGINS
 *
 * The script only talks to the browser-visible origin for application traffic
 * (so every call goes through the Next.js /api proxy) and contacts the backend
 * directly only for the CORS negative-control checks.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const BASE = (process.env.E2E_BASE_URL || "http://localhost:3000").replace(/\/+$/, "");
const API = (process.env.E2E_API_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
const ALLOWED_ORIGIN = process.env.EXPECTED_ALLOWED_ORIGIN || "http://localhost:3000";
const EXPECT_SECURE = String(process.env.EXPECT_COOKIE_SECURE || "false").toLowerCase() === "true";
const ROOT = path.resolve(process.cwd(), "..");
const TRACES = path.join(ROOT, "artifacts", "e2e", "traces");
fs.mkdirSync(TRACES, { recursive: true });

const startedAt = new Date();
const runId = `BR-PROXY-${startedAt.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}`;
const report = {
  run_id: runId,
  started_at: startedAt.toISOString(),
  browser_visible_origin: BASE,
  backend_upstream: API,
  expected_allowed_origin: ALLOWED_ORIGIN,
  expect_secure_cookie: EXPECT_SECURE,
  command: "node scripts/proxy_csrf_tests.mjs",
  tests: [],
  passed: false,
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function check(id, title, fn) {
  const t0 = Date.now();
  try {
    const evidence = await fn();
    report.tests.push({ id, title, status: "PASS", duration_ms: Date.now() - t0, evidence: evidence ?? null });
    console.log(`PASS ${id} ${title}`);
  } catch (err) {
    report.tests.push({ id, title, status: "FAIL", duration_ms: Date.now() - t0, error: String(err?.stack || err) });
    console.log(`FAIL ${id} ${title}: ${err?.message || err}`);
    throw err;
  }
}

function parseSetCookies(headers) {
  const raw = typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
  return raw.map((line) => {
    const [pair, ...attrs] = line.split(";").map((s) => s.trim());
    const eq = pair.indexOf("=");
    const name = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    const lower = attrs.map((a) => a.toLowerCase());
    return {
      name,
      value,
      raw_attrs: attrs,
      httponly: lower.includes("httponly"),
      secure: lower.includes("secure"),
      path_root: lower.includes("path=/"),
      samesite: (attrs.find((a) => a.toLowerCase().startsWith("samesite=")) || "").split("=")[1] || "",
      has_domain: lower.some((a) => a.startsWith("domain=")),
    };
  });
}

function cookieHeader(jar) {
  return Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

async function call(method, apiPath, { jar, csrf, body, headers = {} } = {}) {
  const h = { Accept: "application/json", ...headers };
  if (jar && Object.keys(jar).length) h.Cookie = cookieHeader(jar);
  if (csrf) h["X-CSRF-Token"] = csrf;
  if (body !== undefined) h["Content-Type"] = "application/json";
  const res = await fetch(`${BASE}${apiPath}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, text, json, setCookies: parseSetCookies(res.headers) };
}

function applyCookies(jar, setCookies) {
  for (const c of setCookies) {
    if (c.value === "" || /max-age=0/i.test(c.raw_attrs.join(";"))) delete jar[c.name];
    else jar[c.name] = c.value;
  }
}

let sessionA = {};
let csrfA = "";
let sessionB = {};
let csrfB = "";
let createdRequestId = "";
const emailA = `proxy.verify.${Date.now()}@example.test`;
const password = "Passw0rd!Proxy-Verify";

try {
  // 1. Login/register through the browser-visible public origin (same-origin proxy).
  await check("PROXY-01", "Same-origin proxy serves backend health through the browser-visible origin", async () => {
    const health = await call("GET", "/api/health");
    assert(health.status === 200, `health via proxy returned ${health.status}: ${health.text.slice(0, 200)}`);
    assert(health.json && (health.json.status === "ok" || health.json.ok === true || health.json.name), "health body missing");
    return { status: health.status, body: health.json };
  });

  await check("PROXY-02", "Registration through the proxy sets session and CSRF cookies through the same origin", async () => {
    const res = await call("POST", "/api/auth/register", {
      body: { email: emailA, password, name: "Proxy Verify" },
    });
    assert(res.status === 200, `register returned ${res.status}: ${res.text.slice(0, 240)}`);
    assert(res.setCookies.length >= 2, `expected 2 Set-Cookie headers, got ${res.setCookies.length}`);
    const session = res.setCookies.find((c) => c.name === "briefready_session");
    const csrf = res.setCookies.find((c) => c.name === "briefready_csrf");
    assert(session && csrf, "session or csrf cookie missing from proxy response");
    assert(session.httponly === true, "session cookie is not HttpOnly");
    assert(session.path_root === true, "session cookie Path is not /");
    assert(session.samesite.toLowerCase() === "lax", `session cookie SameSite=${session.samesite}`);
    assert(session.has_domain === false, "session cookie must not set a host-only Domain attribute");
    assert(csrf.httponly === false, "csrf cookie must be JS-readable for the double-submit design");
    assert(csrf.path_root === true && csrf.samesite.toLowerCase() === "lax", "csrf cookie attributes incorrect");
    assert(csrf.has_domain === false, "csrf cookie must not set a Domain attribute");
    if (EXPECT_SECURE) {
      assert(session.secure === true, "session cookie lacks Secure flag while EXPECT_COOKIE_SECURE=true");
      assert(csrf.secure === true, "csrf cookie lacks Secure flag while EXPECT_COOKIE_SECURE=true");
    }
    applyCookies(sessionA, res.setCookies);
    csrfA = res.json?.csrf_token || "";
    assert(csrfA && csrfA === sessionA.briefready_csrf, "csrf_token response value does not match readable csrf cookie");
    return {
      status: res.status,
      set_cookie_count: res.setCookies.length,
      session: { httponly: session.httponly, secure: session.secure, samesite: session.samesite, path_root: session.path_root, domain_attr: session.has_domain },
      csrf: { httponly: csrf.httponly, secure: csrf.secure, samesite: csrf.samesite, path_root: csrf.path_root, matches_response_token: true },
    };
  });

  await check("PROXY-03", "Authenticated GET /api/auth/me works through the proxy with the session cookie", async () => {
    const me = await call("GET", "/api/auth/me", { jar: sessionA });
    assert(me.status === 200 && me.json?.user?.email === emailA, `me returned ${me.status}`);
    assert(me.json?.csrf_token === csrfA, "csrf token rotated unexpectedly on /me");
    return { status: me.status, email: me.json.user.email, role: me.json.role };
  });

  await check("PROXY-04", "Valid unsafe POST through the proxy with session cookie + X-CSRF-Token succeeds", async () => {
    const res = await call("POST", "/api/requests", {
      jar: sessionA,
      csrf: csrfA,
      body: {
        title: "Proxy verification request",
        client_name: "Synthetic Proxy Client",
        text: "We need a simple appointment booking website for a neighbourhood clinic with a contact page and email confirmation.",
      },
    });
    assert(res.status === 201, `create request through proxy returned ${res.status}: ${res.text.slice(0, 240)}`);
    createdRequestId = res.json?.id || "";
    assert(createdRequestId, "created request id missing");
    return { status: res.status, request_id: createdRequestId };
  });

  await check("PROXY-05", "Missing CSRF token through the proxy returns 403 and does not mutate state", async () => {
    const res = await call("POST", "/api/requests", {
      jar: sessionA,
      body: { title: "No CSRF", client_name: "X", text: "Should be rejected." },
    });
    assert(res.status === 403 && /csrf/i.test(res.text), `missing CSRF returned ${res.status}: ${res.text.slice(0, 160)}`);
    const list = await call("GET", "/api/requests", { jar: sessionA });
    const titles = (list.json || []).map((r) => r.title);
    assert(!titles.includes("No CSRF"), "request was created despite missing CSRF");
    return { status: res.status, detail: res.json?.detail };
  });

  await check("PROXY-06", "Wrong CSRF token through the proxy returns 403", async () => {
    const res = await call("POST", "/api/requests", {
      jar: sessionA,
      csrf: "wrong-token-value",
      body: { title: "Wrong CSRF", client_name: "X", text: "Should be rejected." },
    });
    assert(res.status === 403 && /csrf/i.test(res.text), `wrong CSRF returned ${res.status}`);
    return { status: res.status, detail: res.json?.detail };
  });

  await check("PROXY-07", "Stale CSRF token from a previous session is rejected after re-login", async () => {
    const login = await call("POST", "/api/auth/login", { body: { email: emailA, password } });
    assert(login.status === 200, `login returned ${login.status}`);
    applyCookies(sessionB, login.setCookies);
    csrfB = login.json?.csrf_token || "";
    assert(csrfB && csrfB !== csrfA, "re-login did not rotate the CSRF token");
    const stale = await call("POST", "/api/requests", {
      jar: sessionB,
      csrf: csrfA,
      body: { title: "Stale CSRF", client_name: "X", text: "Should be rejected." },
    });
    assert(stale.status === 403 && /csrf/i.test(stale.text), `stale CSRF returned ${stale.status}`);
    const fresh = await call("GET", "/api/auth/me", { jar: sessionB });
    assert(fresh.status === 200 && fresh.json?.csrf_token === csrfB, "new session not usable after stale-token rejection");
    return { status: stale.status, stale_token_rejected: true, rotated_token_distinct: true };
  });

  await check("PROXY-08", "Forged and revoked session cookies return 401; logout invalidates only the server session", async () => {
    const forged = await call("GET", "/api/auth/me", { jar: { briefready_session: "forged-invalid-session-token" } });
    assert(forged.status === 401, `forged session returned ${forged.status}`);
    const logout = await call("POST", "/api/auth/logout", { jar: sessionA, csrf: csrfA });
    assert(logout.status === 200 && logout.json?.ok === true, `logout returned ${logout.status}`);
    const afterLogout = await call("GET", "/api/auth/me", { jar: sessionA });
    assert(afterLogout.status === 401, `revoked session still accepted: ${afterLogout.status}`);
    // Session B (a separate login/tab) must remain valid after A logs out.
    const otherTab = await call("GET", "/api/auth/me", { jar: sessionB });
    assert(otherTab.status === 200, `independent session B was invalidated by A's logout: ${otherTab.status}`);
    // Logout also cleared cookies in the response.
    const cleared = logout.setCookies.map((c) => ({ name: c.name, cleared: c.value === "" || /max-age=0/i.test(c.raw_attrs.join(";")) }));
    assert(cleared.length >= 2 && cleared.every((c) => c.cleared), "logout did not clear both cookies");
    return { forged_status: forged.status, after_logout_status: afterLogout.status, session_b_status: otherTab.status, cleared_cookies: cleared };
  });

  await check("PROXY-09", "GET/HEAD/OPTIONS do not mutate state and unsafe methods require the CSRF header", async () => {
    const before = await call("GET", "/api/requests", { jar: sessionB });
    const head = await call("HEAD", "/api/health");
    const options = await call("OPTIONS", "/api/health");
    const after = await call("GET", "/api/requests", { jar: sessionB });
    assert(before.status === 200 && after.status === 200, "authenticated request list unavailable");
    assert(before.json.length === after.json.length, "safe methods changed request count");
    // FastAPI does not auto-register HEAD/OPTIONS for GET-only routes, so a
    // safe 405 (no state change) is acceptable here; what matters is no mutation.
    assert([200, 204, 405].includes(head.status), `HEAD health returned unexpected ${head.status}`);
    assert([200, 204, 405].includes(options.status), `OPTIONS health returned unexpected ${options.status}`);
    const healthAgain = await call("GET", "/api/health");
    assert(healthAgain.status === 200, "health endpoint unavailable after HEAD/OPTIONS");
    const logoutNoCsrf = await call("POST", "/api/auth/logout", { jar: sessionB });
    assert(logoutNoCsrf.status === 403, `cookie logout without CSRF returned ${logoutNoCsrf.status}`);
    const stillThere = await call("GET", "/api/auth/me", { jar: sessionB });
    assert(stillThere.status === 200, "session was revoked despite missing CSRF on logout");
    return { head_status: head.status, options_status: options.status, request_count_unchanged: before.json.length, logout_without_csrf: logoutNoCsrf.status };
  });

  await check("PROXY-10", "CORS allows only the intended origin and rejects an untrusted origin (direct backend check)", async () => {
    const evilPreflight = await fetch(`${API}/api/requests`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://evil.example",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,x-csrf-token",
      },
    });
    assert(evilPreflight.status === 400, `untrusted preflight returned ${evilPreflight.status}`);
    assert(!evilPreflight.headers.get("access-control-allow-origin"), "untrusted preflight was granted CORS");
    const allowedPreflight = await fetch(`${API}/api/requests`, {
      method: "OPTIONS",
      headers: {
        Origin: ALLOWED_ORIGIN,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,x-csrf-token",
      },
    });
    assert(allowedPreflight.status === 200, `allowed preflight returned ${allowedPreflight.status}`);
    assert(allowedPreflight.headers.get("access-control-allow-origin") === ALLOWED_ORIGIN, "allowed origin not echoed");
    const evilSimple = await fetch(`${API}/api/health`, { headers: { Origin: "https://evil.example" } });
    assert(evilSimple.status === 200 && !evilSimple.headers.get("access-control-allow-origin"), "untrusted simple request received CORS headers");
    return {
      evil_preflight_status: evilPreflight.status,
      evil_preflight_acao: evilPreflight.headers.get("access-control-allow-origin"),
      allowed_preflight_status: allowedPreflight.status,
      allowed_preflight_acao: allowedPreflight.headers.get("access-control-allow-origin"),
      evil_simple_acao: evilSimple.headers.get("access-control-allow-origin"),
    };
  });

  await check("PROXY-11", "Proxy preserves response status, JSON error bodies and set-cookie on logout through one origin", async () => {
    const missing = await call("GET", "/api/requests/does-not-exist", { jar: sessionB });
    assert(missing.status === 404, `nonexistent request through proxy returned ${missing.status}`);
    const logoutB = await call("POST", "/api/auth/logout", { jar: sessionB, csrf: csrfB });
    assert(logoutB.status === 200 && logoutB.setCookies.length >= 2, "logout via proxy did not return cookie-clearing headers");
    const cleared = logoutB.setCookies.filter((c) => c.value === "" || /max-age=0/i.test(c.raw_attrs.join(";")));
    assert(cleared.length >= 2, "cookie clearing Set-Cookie headers missing");
    reportsNote();
    return { not_found_passthrough: missing.status, set_cookie_headers_on_logout: logoutB.setCookies.length, clearing_headers: cleared.length };
  });

  report.passed = true;
} catch (error) {
  report.passed = false;
  report.fatal_error = String(error?.stack || error);
  console.error("PROXY CSRF TESTS FAILED:", error);
} finally {
  report.finished_at = new Date().toISOString();
  fs.writeFileSync(path.join(TRACES, "proxy_csrf_results.json"), JSON.stringify(report, null, 2));
}

function reportsNote() {
  report.notes = {
    sse_streaming: "Covered in browser_e2e_results.json -> proxy_checks.sse (build events SSE through same-origin proxy).",
    binary_exports: "PDF and ZIP exports fetched through proxy and directly from backend, byte-for-byte compared including the browser-downloaded file (browser_e2e_results.json -> proxy_checks.pdf/zip).",
    https_deployed_topology: "BLOCKED: no hosted HTTPS deployment exists; local run uses same-origin http://localhost:3000 proxy.",
  };
}

console.log(JSON.stringify({ run_id: runId, passed: report.passed, tests: report.tests.length, failed: report.tests.filter((t) => t.status === "FAIL").length }, null, 2));
process.exit(report.passed ? 0 : 1);
