"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Loader2, LogIn, ShieldCheck, UserPlus, Users } from "lucide-react";
import { api } from "@/lib/api";
import type { DemoAccountsResponse, InvitationPreview, MeResponse } from "@/lib/types";

export function AuthScreen({
  inviteToken,
  onAuthenticated,
}: {
  inviteToken: string | null;
  onAuthenticated: (me: MeResponse) => void;
}) {
  const [mode, setMode] = useState<"login" | "register">(inviteToken ? "register" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [demo, setDemo] = useState<DemoAccountsResponse | null>(null);
  const [invite, setInvite] = useState<InvitationPreview | null>(null);
  const [inviteLoading, setInviteLoading] = useState(Boolean(inviteToken));

  useEffect(() => {
    api.demoAccounts().then(setDemo).catch(() => setDemo(null));
  }, []);

  useEffect(() => {
    if (!inviteToken) return;
    let cancelled = false;
    setInviteLoading(true);
    api
      .invitationPreview(inviteToken)
      .then((preview) => {
        if (cancelled) return;
        setInvite(preview);
        if (preview.valid) {
          setMode("register");
          if (preview.email) setEmail(preview.email);
        }
      })
      .catch(() => {
        if (!cancelled) setInvite({ valid: false, status: "not_found" });
      })
      .finally(() => {
        if (!cancelled) setInviteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  const signIn = async (loginEmail: string, loginPassword: string) => {
    setBusy(true);
    setError("");
    try {
      const me = await api.login(loginEmail, loginPassword);
      onAuthenticated(me);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (mode === "login") {
      await signIn(email.trim(), password);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const me = await api.register({
        email: email.trim(),
        password,
        name: name.trim(),
        invite_token: inviteToken || undefined,
      });
      onAuthenticated(me);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the account");
    } finally {
      setBusy(false);
    }
  };

  const inviteUsable = Boolean(inviteToken) && invite?.valid === true;

  return (
    <div className="flex min-h-screen items-center justify-center p-4 lg:p-8">
      <div className="grid w-full max-w-[1040px] overflow-hidden rounded-[26px] border border-white/70 bg-white/90 shadow-shell backdrop-blur-sm lg:grid-cols-[1.05fr_0.95fr]">
        <section className="relative hidden flex-col justify-between bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 p-9 text-white lg:flex">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-white/70">BriefReady</p>
            <h1 className="mt-3 text-[30px] font-bold leading-tight tracking-tight">
              AI proposes. Evidence validates. Humans approve.
            </h1>
            <p className="mt-3 max-w-[380px] text-[13px] leading-relaxed text-white/80">
              Turn client messages into an evidence-backed scope brief, then keep that brief alive as clients reply or
              change their minds — without ever overwriting an approved baseline silently.
            </p>
          </div>
          <ul className="mt-8 space-y-3 text-[12.5px] text-white/90">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-200" />
              <span><strong>Living Scope Ledger</strong> — replies are diffed against the latest approved brief, item by item, and finalized as a new version.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-200" />
              <span><strong>Multilingual intelligence</strong> — English, Hindi, Marathi and Hinglish, with exact quotes and character offsets on the original text.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-200" />
              <span><strong>Secure workspaces</strong> — role-based access, invitations, project overrides and a hash-chained audit trail.</span>
            </li>
          </ul>
          <p className="mt-8 text-[10.5px] text-white/60">
            Sessions are server-managed and use HttpOnly cookies. Passwords are stored only as salted hashes.
          </p>
        </section>

        <section className="p-6 sm:p-9">
          <div className="flex items-center gap-2 text-indigo-600">
            <ShieldCheck size={18} />
            <span className="text-[12px] font-bold uppercase tracking-wider">Secure workspace access</span>
          </div>
          <h2 className="mt-2 text-[22px] font-bold tracking-tight text-ink">
            {mode === "login" ? "Sign in to BriefReady" : "Create your BriefReady account"}
          </h2>
          <p className="mt-1 text-[12px] text-slate-500">
            {mode === "login"
              ? "Use your email and password, or pick a demo role below."
              : inviteUsable
                ? "You were invited to a workspace. Create your account to join it."
                : "Registering creates a fresh workspace where you are the owner."}
          </p>

          {inviteToken && !inviteLoading && invite && (
            <div
              data-testid="invite-banner"
              className={`mt-4 rounded-xl border p-3 text-[11.5px] ${
                invite.valid
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              {invite.valid ? (
                <>
                  <p className="font-semibold">Invitation to {invite.workspace_name}</p>
                  <p className="mt-0.5">
                    Email <strong>{invite.email}</strong> · role <strong>{invite.role}</strong>. Sign in with this email
                    and accept, or register with it to join automatically.
                  </p>
                </>
              ) : (
                <p>
                  This invitation is <strong>{invite.status}</strong> and cannot be used. Ask a workspace admin for a
                  new one, or continue without it.
                </p>
              )}
            </div>
          )}

          {inviteToken && inviteLoading && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-line bg-slate-50 p-3 text-[11.5px] text-slate-500">
              <Loader2 size={13} className="animate-spin" /> Checking invitation...
            </div>
          )}

          <form onSubmit={submit} className="mt-5 space-y-3.5">
            {mode === "register" && (
              <label className="block">
                <span className="mb-1.5 block text-[11.5px] font-semibold text-slate-700">Your name</span>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. Asha Patil"
                  autoComplete="name"
                  className="h-10 w-full rounded-xl border border-line px-3.5 text-[13px] outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50"
                />
              </label>
            )}
            <label className="block">
              <span className="mb-1.5 block text-[11.5px] font-semibold text-slate-700">Email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                data-testid="auth-email"
                className="h-10 w-full rounded-xl border border-line px-3.5 text-[13px] outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[11.5px] font-semibold text-slate-700">Password</span>
              <input
                type="password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={mode === "register" ? "At least 10 characters" : "Your password"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                data-testid="auth-password"
                className="h-10 w-full rounded-xl border border-line px-3.5 text-[13px] outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50"
              />
            </label>

            {error && (
              <div role="alert" className="rounded-lg bg-rose-50 p-3 text-[11.5px] text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              data-testid="auth-submit"
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 text-[12.5px] font-semibold text-white shadow-sm transition hover:brightness-105 disabled:opacity-60"
            >
              {busy ? (
                <Loader2 size={15} className="animate-spin" />
              ) : mode === "login" ? (
                <LogIn size={14} />
              ) : (
                <UserPlus size={14} />
              )}
              {busy ? "Please wait..." : mode === "login" ? "Sign in" : inviteToken ? "Create account & join" : "Create account"}
            </button>
          </form>

          {mode === "login" && inviteUsable && inviteToken && (
            <p className="mt-3 text-center text-[11.5px] text-slate-500">
              Already have an account with this email? Signing in shows an <strong>Accept invitation</strong> option
              below.
            </p>
          )}

          <p className="mt-4 text-center text-[11.5px] text-slate-500">
            {mode === "login" ? (
              <>
                New to BriefReady?{" "}
                <button
                  type="button"
                  onClick={() => setMode("register")}
                  data-testid="auth-switch-register"
                  className="font-semibold text-indigo-600 hover:underline"
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => setMode("login")}
                  data-testid="auth-switch-login"
                  className="font-semibold text-indigo-600 hover:underline"
                >
                  Sign in
                </button>
              </>
            )}
          </p>

          {demo?.enabled && demo.accounts.length > 0 && (
            <div className="mt-6 border-t border-line pt-4" data-testid="demo-accounts">
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                <Users size={12} /> Demo accounts (local demo only)
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {demo.accounts.map((account) => (
                  <button
                    key={account.email}
                    type="button"
                    disabled={busy}
                    data-testid={`demo-${account.role}`}
                    onClick={() => void signIn(account.email, account.password)}
                    className="rounded-lg border border-line bg-white px-2.5 py-2 text-left transition hover:border-indigo-200 hover:bg-indigo-50 disabled:opacity-50"
                  >
                    <span className="block text-[11.5px] font-semibold text-slate-700">{account.role}</span>
                    <span className="block truncate text-[9.5px] text-slate-400">{account.name}</span>
                  </button>
                ))}
              </div>
              {inviteToken && demo.accounts.some((account) => account.email === invite?.email) && (
                <p className="mt-2 flex items-center gap-1.5 text-[10.5px] text-slate-400">
                  <KeyRound size={10} /> Demo accounts ignore the invitation token; register a new account with the
                  invited email to accept it.
                </p>
              )}
              <p className="mt-2 text-[10px] leading-relaxed text-slate-400">{demo.note}</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
