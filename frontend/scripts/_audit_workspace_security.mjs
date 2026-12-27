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
const OUTPUT = process.env.AUDIT_OUTPUT || "lead_workspace_security_live.json";
const PREFIX = process.env.AUDIT_SHOT_PREFIX || "lead_live015";
const PASSWORD = "Synthetic#Audit2026!x";
const uid = Date.now().toString(36) + Math.floor(Math.random() * 1000);
const ownerEmail = `owner-${uid}@example.test`;
const viewerEmail = `viewer-${uid}@example.test`;
const revokedEmail = `revoked-${uid}@example.test`;
const otherOwnerEmail = `other-owner-${uid}@example.test`;
const PROJECT_TITLE = `LEAD LIVE-015 Workspace Isolation ${uid}`;
const PROMPT = "We need a college event management website for our department. Students should be able to browse events, register for events and view schedules. Coordinators should be able to create events and update venue details. The admin should manage users and venues. Launch in 30 days.";

const report = {
  started_at: new Date().toISOString(),
  base_url: BASE,
  accounts: { owner: ownerEmail, viewer: viewerEmail, revoked: revokedEmail, other_owner: otherOwnerEmail },
  prompts: { project: PROMPT },
  checks: {},
  evidence: {},
  console_errors: [],
  page_errors: [],
  failed_requests: [],
};

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const contexts = [];
async function makeContext(label) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on("console", (m) => { if (m.type() === "error") report.console_errors.push({ context: label, text: m.text() }); });
  page.on("pageerror", (e) => report.page_errors.push({ context: label, text: String(e) }));
  page.on("requestfailed", (r) => {
    const url = r.url();
    report.failed_requests.push({ context: label, url: url.includes("invite=") ? url.replace(/invite=[^&]+/, "invite=<redacted>") : url, failure: r.failure()?.errorText });
  });
  contexts.push({ label, context, page });
  return { context, page };
}
async function apiOn(page, p) {
  return await page.evaluate(async (p) => {
    const r = await fetch(p, { credentials: "include" });
    let body = null;
    try { body = await r.json(); } catch {}
    return { status: r.status, body };
  }, p);
}
async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOTS, `${PREFIX}_${name}.png`), fullPage: false });
}
async function registerFreshOwner(page, email, name) {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Sign in to BriefReady" }).waitFor();
  await page.getByTestId("auth-switch-register").click();
  await page.getByPlaceholder("e.g. Asha Patil").fill(name);
  await page.getByTestId("auth-email").fill(email);
  await page.getByTestId("auth-password").fill(PASSWORD);
  const respPromise = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/auth/register");
  await page.getByTestId("auth-submit").click();
  const resp = await respPromise;
  const body = await resp.json();
  if (!resp.ok()) throw new Error(`register failed: ${resp.status()} ${JSON.stringify(body)}`);
  await page.getByText("Turn your idea into a complete, working application.").waitFor({ timeout: 30000 });
  return body;
}
async function openProjectFromList(page, title) {
  await page.getByRole("button", { name: "Requests", exact: true }).click();
  await page.getByRole("button", { name: "All requests", exact: true }).click();
  const item = page.locator("main").getByRole("button", { name: new RegExp(title) }).first();
  await item.waitFor({ timeout: 20000 });
  await item.click();
  await page.getByRole("heading", { name: title }).waitFor({ timeout: 30000 });
  await page.waitForFunction(() => !document.body.innerText.includes("Loading request..."));
  await page.waitForLoadState("networkidle");
}
async function projectVisibleInList(page, title) {
  await page.getByRole("button", { name: "Requests", exact: true }).click();
  await page.getByRole("button", { name: "All requests", exact: true }).click();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);
  return (await page.locator("main").getByText(title, { exact: true }).count()) > 0;
}

try {
  // --------------------------------------------------------------- OWNER
  const { context: ownerContext, page: owner } = await makeContext("owner");
  const ownerMe = await registerFreshOwner(owner, ownerEmail, "Synthetic Owner");
  const workspaceId = ownerMe.workspace.id;
  report.evidence.owner_registered = {
    workspace_name: ownerMe.workspace.name,
    role: ownerMe.role,
    permissions_count: (ownerMe.permissions || []).length,
  };
  const cookies = await ownerContext.cookies();
  const sessionCookie = cookies.find((c) => c.name === "briefready_session");
  const csrfCookie = cookies.find((c) => c.name === "briefready_csrf");
  report.evidence.cookies = {
    names: cookies.map((c) => c.name),
    session: sessionCookie ? { httpOnly: sessionCookie.httpOnly, secure: sessionCookie.secure, sameSite: sessionCookie.sameSite } : null,
    csrf: csrfCookie ? { httpOnly: csrfCookie.httpOnly, secure: csrfCookie.secure, sameSite: csrfCookie.sameSite } : null,
  };
  report.checks.session_cookie_httponly = Boolean(sessionCookie?.httpOnly);
  report.checks.csrf_cookie_present_for_double_submit = Boolean(csrfCookie);

  // Create + analyze project through UI
  await owner.getByRole("button", { name: "New", exact: true }).first().click();
  await owner.getByRole("heading", { name: "New request" }).waitFor();
  await owner.getByPlaceholder("e.g. Bakery e-commerce website").fill(PROJECT_TITLE);
  await owner.getByPlaceholder("Optional client or team name").fill("Synthetic Dept (example.test)");
  await owner.getByLabel("Client brief").fill(PROMPT);
  const createdPromise = owner.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/requests");
  await owner.getByRole("button", { name: "Analyze request" }).click();
  const createdResp = await createdPromise;
  const created = await createdResp.json();
  const projectId = created.id;
  await owner.getByRole("heading", { name: PROJECT_TITLE }).waitFor({ timeout: 60000 });
  await owner.getByTestId("requirement-card-confirmed").first().waitFor({ timeout: 60000 });
  await owner.waitForLoadState("networkidle");
  report.evidence.project = { id: projectId, title: PROJECT_TITLE, create_status: createdResp.status(), created_by_owner: true };

  // Owner invitations + revoke test (do not screenshot raw token box)
  await owner.getByTestId("open-team").click();
  await owner.getByRole("dialog").waitFor();
  await owner.getByTestId("team-tab-invitations").click();
  await owner.getByTestId("invite-email").waitFor();
  await owner.getByTestId("invite-email").fill(viewerEmail);
  await owner.getByTestId("invite-role").selectOption("viewer");
  const invRespPromise = owner.waitForResponse((r) => r.request().method() === "POST" && /\/api\/workspaces\/[^/]+\/invitations$/.test(new URL(r.url()).pathname));
  await owner.getByTestId("invite-submit").click();
  const invResp = await invRespPromise;
  const inv = await invResp.json();
  if (!invResp.ok()) throw new Error(`invite view failed ${invResp.status()}`);
  const viewerInviteUrl = `${BASE}${inv.invite_path}`;
  report.evidence.viewer_invite = { status: invResp.status(), role: inv.invitation.role, invite_path_redacted: "/?invite=<redacted>" };
  const viewerLinkBox = await owner.getByTestId("invite-link-box").innerText();
  report.checks.invite_link_shown_once_in_ui = viewerLinkBox.includes("/?invite=");

  // Revoked invite
  await owner.getByTestId("invite-email").fill(revokedEmail);
  await owner.getByTestId("invite-role").selectOption("editor");
  const inv2Promise = owner.waitForResponse((r) => r.request().method() === "POST" && /\/api\/workspaces\/[^/]+\/invitations$/.test(new URL(r.url()).pathname));
  await owner.getByTestId("invite-submit").click();
  const inv2Resp = await inv2Promise;
  const inv2 = await inv2Resp.json();
  const revokedInviteUrl = `${BASE}${inv2.invite_path}`;
  await owner.getByTestId(`invitation-row-${revokedEmail}`).waitFor();
  const revokePromise = owner.waitForResponse((r) => r.request().method() === "POST" && /\/invitations\/[^/]+\/revoke$/.test(new URL(r.url()).pathname));
  await owner.getByTestId(`revoke-${revokedEmail}`).click();
  const revokeResp = await revokePromise;
  await owner.getByTestId(`invitation-row-${revokedEmail}`).getByText("revoked", { exact: true }).waitFor();
  report.evidence.revoked_invite = { revoke_status: revokeResp.status(), row_status: "revoked" };
  report.checks.invitation_revoke_visible = revokeResp.ok();
  await owner.getByLabel("Close team panel").click();
  await owner.getByRole("dialog").waitFor({ state: "hidden" });

  // Revoked link is unusable in a fresh context
  {
    const { page: revokedPage } = await makeContext("revoked-invite");
    await revokedPage.goto(revokedInviteUrl, { waitUntil: "networkidle" });
    const banner = revokedPage.getByTestId("invite-banner");
    await banner.waitFor({ timeout: 20000 });
    const text = (await banner.innerText()).replace(/\s+/g, " ");
    report.evidence.revoked_invite_preview = text;
    report.checks.revoked_invite_link_rejected = /revoked/i.test(text) && /cannot be used/i.test(text);
    await shot(revokedPage, "00_revoked_invite_rejected");
  }

  // --------------------------------------------------------------- VIEWER
  const { context: viewerContext, page: viewer } = await makeContext("viewer");
  await viewer.goto(viewerInviteUrl, { waitUntil: "networkidle" });
  const inviteBanner = viewer.getByTestId("invite-banner");
  await inviteBanner.waitFor({ timeout: 20000 });
  const inviteBannerText = (await inviteBanner.innerText()).replace(/\s+/g, " ");
  report.evidence.viewer_invite_preview_text = inviteBannerText;
  report.checks.invite_banner_shows_workspace_email_role = inviteBannerText.includes("Invitation to") && inviteBannerText.includes(viewerEmail) && /viewer/i.test(inviteBannerText);
  await viewer.getByPlaceholder("e.g. Asha Patil").fill("Synthetic Viewer");
  const prefilledEmail = await viewer.getByTestId("auth-email").inputValue();
  report.checks.invite_prefills_invited_email = prefilledEmail === viewerEmail;
  await viewer.getByTestId("auth-password").fill(PASSWORD);
  const registerViewerPromise = viewer.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/auth/register");
  await viewer.getByTestId("auth-submit").click();
  const registerViewerResp = await registerViewerPromise;
  const viewerMe = await registerViewerResp.json();
  await viewer.getByText("Turn your idea into a complete, working application.").waitFor({ timeout: 30000 });
  const viewerRoleText = (await viewer.getByTestId("role-badge").innerText()).trim();
  report.evidence.viewer_joined = {
    register_status: registerViewerResp.status(),
    role: viewerMe.role,
    workspace_id_matches_owner: viewerMe.workspace.id === workspaceId,
    permissions: viewerMe.permissions,
    role_badge: viewerRoleText,
  };
  report.checks.viewer_joined_shared_workspace = viewerMe.workspace.id === workspaceId && viewerMe.role === "viewer";
  report.checks.viewer_role_badge_visible = /viewer/i.test(viewerRoleText);

  // Viewer can read the project
  await openProjectFromList(viewer, PROJECT_TITLE);
  await viewer.getByTestId("tab-requirements").click();
  await viewer.getByTestId("requirement-card-confirmed").first().waitFor();
  const viewerCanRead = (await viewer.getByTestId("requirement-card-confirmed").count()) > 0;
  const newButtonDisabled = await viewer.getByTestId("new-request").isDisabled();
  await viewer.getByTestId("tab-brief").click();
  await viewer.waitForTimeout(400);
  const approveCount = await viewer.getByTestId("approve-brief").count();
  const approveDisabled = approveCount > 0 ? await viewer.getByTestId("approve-brief").isDisabled() : true;
  const editableCount = await viewer.locator('.brief-editor [contenteditable="true"]').count();
  const saveEditsCount = await viewer.getByRole("button", { name: "Save edits" }).count();
  const saveEditsDisabled = saveEditsCount > 0 ? await viewer.getByRole("button", { name: "Save edits" }).isDisabled() : true;
  await shot(viewer, "01_viewer_readonly_project");
  report.evidence.viewer_readonly_ui = {
    can_read_project: viewerCanRead,
    new_button_disabled: newButtonDisabled,
    approve_button_present: approveCount > 0,
    approve_disabled: approveDisabled,
    editable_brief_editors: editableCount,
    save_edits_button_present: saveEditsCount > 0,
    save_edits_disabled: saveEditsDisabled,
  };
  report.checks.viewer_can_view_project = viewerCanRead;
  report.checks.viewer_cannot_create_new_request = newButtonDisabled;
  report.checks.viewer_cannot_approve_brief = approveDisabled;
  report.checks.viewer_cannot_edit_brief = editableCount === 0 && saveEditsDisabled;

  // Viewer team panel permissions: no invitation management controls, access read-only
  await viewer.getByTestId("open-team").click();
  await viewer.getByRole("dialog").waitFor();
  const viewerTeamTabs = await viewer.locator('[data-testid^="team-tab-"]').evaluateAll((els) => els.map((el) => el.textContent.trim()));
  report.evidence.viewer_team_tabs = viewerTeamTabs;
  report.checks.viewer_has_no_invitation_tab = !viewerTeamTabs.some((t) => /Invitations/i.test(t));
  await viewer.getByTestId("team-tab-access").click();
  await viewer.getByTestId("team-access").waitFor();
  await viewer.waitForFunction(() => !document.body.innerText.includes("Loading project access"));
  const viewerAccessText = (await viewer.getByTestId("team-access").innerText()).replace(/\s+/g, " ");
  const viewerAccessSaveCount = await viewer.locator('[data-testid^="access-save-"]').count();
  report.evidence.viewer_access_panel = { text_excerpt: viewerAccessText.slice(0, 900), save_controls: viewerAccessSaveCount };
  report.checks.viewer_access_panel_is_readonly = viewerAccessSaveCount === 0;
  await viewer.getByLabel("Close team panel").click();
  await viewer.getByRole("dialog").waitFor({ state: "hidden" });

  // Accepted invitation cannot be reused (fresh context)
  {
    const { page: reusePage } = await makeContext("reused-invite");
    await reusePage.goto(viewerInviteUrl, { waitUntil: "networkidle" });
    await reusePage.getByTestId("invite-banner").waitFor({ timeout: 20000 });
    const text = (await reusePage.getByTestId("invite-banner").innerText()).replace(/\s+/g, " ");
    report.evidence.reused_invite_preview = text;
    report.checks.accepted_invite_link_rejected_on_reuse = /accepted/i.test(text) && /cannot be used/i.test(text);
  }

  // ------------------------------------------------- OWNER DENY / RESTORE ACCESS
  await owner.reload({ waitUntil: "networkidle" });
  await owner.getByText("Turn your idea into a complete, working application.").waitFor({ timeout: 30000 });
  await openProjectFromList(owner, PROJECT_TITLE);
  await owner.getByTestId("open-team").click();
  await owner.getByRole("dialog").waitFor();
  await owner.getByTestId("team-tab-access").click();
  await owner.getByTestId("team-access").waitFor();
  await owner.getByTestId(`access-row-${viewerEmail}`).waitFor();
  const accessRowBefore = (await owner.getByTestId(`access-row-${viewerEmail}`).innerText()).replace(/\s+/g, " ");
  const denyCheckbox = owner.getByTestId(`access-denied-${viewerEmail}`);
  if (!(await denyCheckbox.isChecked())) await denyCheckbox.check();
  const saveAccessPromise = owner.waitForResponse((r) => r.request().method() === "PUT" && /\/api\/projects\/[^/]+\/access\/[^/]+$/.test(new URL(r.url()).pathname));
  await owner.getByTestId(`access-save-${viewerEmail}`).click();
  const saveAccessResp = await saveAccessPromise;
  await owner.getByTestId(`access-row-${viewerEmail}`).getByText("Access denied", { exact: true }).waitFor();
  report.evidence.access_override = {
    before_excerpt: accessRowBefore.slice(0, 300),
    put_status: saveAccessResp.status(),
    after_excerpt: (await owner.getByTestId(`access-row-${viewerEmail}`).innerText()).replace(/\s+/g, " ").slice(0, 500),
  };
  report.checks.owner_deny_override_saved_in_ui = saveAccessResp.ok();
  await shot(owner, "02_owner_denied_viewer_project_access");
  await owner.getByLabel("Close team panel").click();
  await owner.getByRole("dialog").waitFor({ state: "hidden" });

  // Viewer is now blocked from project (UI after a fresh load + read-only API verification).
  // A project-level deny takes effect on the next authenticated API call; an already-open
  // SPA tab is refreshed with a normal browser reload, just like a returning user.
  const deniedRequestApi = await apiOn(viewer, `/api/requests/${projectId}`);
  const deniedAnalysisApi = await apiOn(viewer, `/api/requests/${projectId}/analysis`);
  const viewerListDenied = await apiOn(viewer, "/api/requests");
  await viewer.reload({ waitUntil: "networkidle" });
  await viewer.getByText("Turn your idea into a complete, working application.").waitFor({ timeout: 30000 });
  const visibleAfterDeny = await projectVisibleInList(viewer, PROJECT_TITLE);
  const staleTitleVisibleAfterDenyReload = (await viewer.getByRole("heading", { name: PROJECT_TITLE }).count()) > 0 || (await viewer.getByText(PROJECT_TITLE, { exact: true }).count()) > 0;
  await shot(viewer, "03_viewer_denied_project");
  const deniedListIds = Array.isArray(viewerListDenied.body) ? viewerListDenied.body.map((r) => r.id) : null;
  report.evidence.viewer_after_deny = {
    get_request_status: deniedRequestApi.status,
    get_analysis_status: deniedAnalysisApi.status,
    list_status: viewerListDenied.status,
    api_list_contains_project: deniedListIds ? deniedListIds.includes(projectId) : null,
    project_in_visible_list: visibleAfterDeny,
    stale_heading_visible_after_reload: staleTitleVisibleAfterDenyReload,
    forbidden_detail_request: deniedRequestApi.body?.detail || null,
  };
  report.checks.denied_viewer_gets_403_or_404 = [401, 403, 404].includes(deniedRequestApi.status) && [401, 403, 404].includes(deniedAnalysisApi.status);
  report.checks.denied_project_hidden_from_viewer_list = !visibleAfterDeny && deniedListIds !== null && !deniedListIds.includes(projectId);
  report.checks.denied_project_content_not_shown_after_reload = !staleTitleVisibleAfterDenyReload;

  // Owner clears override through UI
  await owner.getByTestId("open-team").click();
  await owner.getByRole("dialog").waitFor();
  await owner.getByTestId("team-tab-access").click();
  await owner.getByTestId(`access-clear-${viewerEmail}`).waitFor();
  const clearPromise = owner.waitForResponse((r) => r.request().method() === "DELETE" && /\/api\/projects\/[^/]+\/access\/[^/]+$/.test(new URL(r.url()).pathname));
  await owner.getByTestId(`access-clear-${viewerEmail}`).click();
  const clearResp = await clearPromise;
  await owner.getByTestId(`access-row-${viewerEmail}`).waitFor();
  await owner.waitForFunction((email) => {
    const row = document.querySelector(`[data-testid="access-row-${email}"]`);
    return row && /Effective:\s*viewer/i.test(row.textContent || "");
  }, viewerEmail);
  report.checks.owner_clear_override_restores_inherited_viewer = clearResp.ok();
  await owner.getByLabel("Close team panel").click();
  await owner.getByRole("dialog").waitFor({ state: "hidden" });

  // Viewer can see project again after a fresh load (permission change is server-side;
  // the already-open viewer tab is refreshed with a normal browser reload).
  await viewer.reload({ waitUntil: "networkidle" });
  await viewer.getByText("Turn your idea into a complete, working application.").waitFor({ timeout: 30000 });
  const viewerRestoredList = await projectVisibleInList(viewer, PROJECT_TITLE);
  let viewerRestoredProject = false;
  try {
    await openProjectFromList(viewer, PROJECT_TITLE);
    await viewer.getByTestId("tab-requirements").click();
    await viewer.getByTestId("requirement-card-confirmed").first().waitFor({ timeout: 20000 });
    viewerRestoredProject = (await viewer.getByTestId("requirement-card-confirmed").count()) > 0;
    await shot(viewer, "03b_viewer_access_restored");
  } catch {
    viewerRestoredProject = false;
  }
  const restoredApi = await apiOn(viewer, `/api/requests/${projectId}`);
  report.evidence.viewer_after_restore = {
    list_status: restoredApi.status,
    listed_in_ui: viewerRestoredList,
    project_reopened_in_ui: viewerRestoredProject,
  };
  report.checks.viewer_access_restored_after_override_clear = viewerRestoredList && viewerRestoredProject && restoredApi.status === 200;

  // Explicit sign-out + sign-in through the UI so the audit trail records a real login event.
  await owner.getByTestId("logout").click();
  await owner.getByRole("heading", { name: "Sign in to BriefReady" }).waitFor({ timeout: 30000 });
  await owner.getByTestId("auth-email").fill(ownerEmail);
  await owner.getByTestId("auth-password").fill(PASSWORD);
  const loginPromise = owner.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/auth/login");
  await owner.getByTestId("auth-submit").click();
  const loginResp = await loginPromise;
  await owner.getByText("Turn your idea into a complete, working application.").waitFor({ timeout: 30000 });
  const loginCookies = await ownerContext.cookies();
  const reloginSession = loginCookies.find((c) => c.name === "briefready_session");
  report.evidence.owner_relogin = {
    status: loginResp.status(),
    session_http_only: Boolean(reloginSession?.httpOnly),
    session_present: Boolean(reloginSession),
  };
  report.checks.owner_relogin_ui_and_session_cookie_flags = loginResp.ok() && Boolean(reloginSession?.httpOnly);
  await openProjectFromList(owner, PROJECT_TITLE);

  // ------------------------------------------------ AUDIT TRAIL + HASH CHAIN
  await owner.getByTestId("open-team").click();
  await owner.getByRole("dialog").waitFor();
  await owner.getByTestId("team-tab-audit").click();
  await owner.getByTestId("team-audit").waitFor();
  await owner.getByTestId("audit-chain-status").waitFor({ timeout: 15000 });
  const chainText = (await owner.getByTestId("audit-chain-status").innerText()).replace(/\s+/g, " ");
  const auditText = (await owner.getByTestId("team-audit").innerText()).replace(/\s+/g, " ");
  const auditApi = await apiOn(owner, `/api/workspaces/${workspaceId}/audit?limit=200`);
  const events = auditApi.body?.events || [];
  const actions = events.map((e) => e.action);
  const requiredActions = ["login", "request_created", "analysis_run", "invitation_created", "invitation_accepted", "invitation_revoked", "project_access_updated", "project_access_removed"];
  const missingActions = requiredActions.filter((a) => !actions.includes(a));
  report.evidence.audit = {
    chain_status_text: chainText,
    verification: auditApi.body?.verification || null,
    event_count: events.length,
    required_actions: requiredActions,
    missing_actions: missingActions,
    distinct_actions: Array.from(new Set(actions)),
  };
  report.checks.audit_hash_chain_verified = /Hash chain verified/i.test(chainText) && auditApi.body?.verification?.valid === true;
  report.checks.audit_required_actions_present = missingActions.length === 0;
  report.checks.audit_required_actions_visible_ui = requiredActions.every((a) => auditText.includes(a));
  await shot(owner, "04_owner_audit_chain_verified");
  await owner.getByLabel("Close team panel").click();
  await owner.getByRole("dialog").waitFor({ state: "hidden" });

  // --------------------------------------------------- CROSS-WORKSPACE ISOLATION
  const { page: other } = await makeContext("other-owner");
  const otherMe = await registerFreshOwner(other, otherOwnerEmail, "Synthetic Other Owner");
  const isolationRequestApi = await apiOn(other, `/api/requests/${projectId}`);
  const isolationAnalysisApi = await apiOn(other, `/api/requests/${projectId}/analysis`);
  const isolationAuditApi = await apiOn(other, `/api/workspaces/${workspaceId}/audit`);
  const isolationBriefApi = await apiOn(other, `/api/requests/${projectId}/brief`);
  await other.goto(`${BASE}/studio?project=${projectId}`, { waitUntil: "networkidle" });
  await other.getByRole("tab", { name: "Plan Mode", exact: true }).waitFor({ timeout: 30000 });
  await other.waitForLoadState("networkidle");
  const otherProjectListApi = await apiOn(other, "/api/requests");
  const otherStudioText = (await other.locator("main").innerText()).replace(/\s+/g, " ");
  const leaked = (otherProjectListApi.body || []).some((r) => r.id === projectId) || otherStudioText.includes(PROJECT_TITLE);
  report.evidence.cross_workspace = {
    other_workspace_id_differs: otherMe.workspace.id !== workspaceId,
    get_request_status: isolationRequestApi.status,
    get_analysis_status: isolationAnalysisApi.status,
    get_brief_status: isolationBriefApi.status,
    get_foreign_audit_status: isolationAuditApi.status,
    other_request_list_contains_project: (otherProjectListApi.body || []).some((r) => r.id === projectId),
    other_studio_shows_title: otherStudioText.includes(PROJECT_TITLE),
  };
  report.checks.cross_workspace_api_denied = [403, 404].includes(isolationRequestApi.status) && [403, 404].includes(isolationAnalysisApi.status) && [403, 404].includes(isolationBriefApi.status) && [403, 404].includes(isolationAuditApi.status);
  report.checks.cross_workspace_studio_no_leak = !leaked;
  await shot(other, "05_other_workspace_no_access_to_project");

  report.failed_checks = Object.entries(report.checks).filter(([, v]) => !v).map(([k]) => k);
  report.passed = report.failed_checks.length === 0;
} catch (err) {
  report.fatal_error = String(err?.stack || err);
  report.passed = false;
  try {
    const active = contexts[contexts.length - 1];
    if (active) await shot(active.page, "failure");
  } catch {}
} finally {
  report.finished_at = new Date().toISOString();
  for (const c of contexts) { try { await c.context.close(); } catch {} }
  fs.writeFileSync(path.join(TRACES, OUTPUT), JSON.stringify(report, null, 2));
  await browser.close();
}
console.log(JSON.stringify({ passed: report.passed, failed_checks: report.failed_checks || [], fatal_error: report.fatal_error || null, checks: report.checks, evidence: report.evidence }, null, 2));
process.exit(report.passed ? 0 : 1);
