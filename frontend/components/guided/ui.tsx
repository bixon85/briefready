"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  FolderKanban,
  Home,
  Info,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import { cn, STEP_TITLES, PRIMARY_BTN, SECONDARY_BTN, QUIET_BTN } from "./helpers";

// Shared button treatments live in helpers.ts (the single source of truth);
// re-export them here so guided screens can import all UI primitives from one
// place.
export { PRIMARY_BTN, SECONDARY_BTN, QUIET_BTN };

export type Tone = "green" | "amber" | "red" | "violet" | "slate" | "blue";

const TONE_BADGE: Record<Tone, string> = {
  green: "border-emerald-200 bg-emerald-50 text-emerald-800",
  amber: "border-amber-200 bg-amber-50 text-amber-800",
  red: "border-rose-200 bg-rose-50 text-rose-800",
  violet: "border-violet-200 bg-violet-50 text-violet-800",
  slate: "border-slate-200 bg-slate-50 text-slate-700",
  blue: "border-sky-200 bg-sky-50 text-sky-800",
};

const TONE_ICON: Record<Tone, ReactNode> = {
  green: <CheckCircle2 size={13} aria-hidden="true" />,
  amber: <AlertTriangle size={13} aria-hidden="true" />,
  red: <AlertCircle size={13} aria-hidden="true" />,
  violet: <Sparkles size={13} aria-hidden="true" />,
  slate: <Info size={13} aria-hidden="true" />,
  blue: <Info size={13} aria-hidden="true" />,
};

export function Badge({ tone = "slate", children, icon = false, className = "" }: { tone?: Tone; children: ReactNode; icon?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-5", TONE_BADGE[tone], className)}>
      {icon && TONE_ICON[tone]}
      <span className="truncate">{children}</span>
    </span>
  );
}

export function Notice({ tone = "slate", title, children, action, className = "" }: { tone?: Tone; title?: string; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div role={tone === "red" ? "alert" : undefined} className={cn("flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm leading-relaxed", TONE_BADGE[tone], className)}>
      <span className="mt-0.5 shrink-0">{TONE_ICON[tone]}</span>
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        <div className={cn(title && "mt-0.5", "break-words")}>{children}</div>
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}

export function Spinner({ label = "Loading…", className = "" }: { label?: string; className?: string }) {
  return (
    <div role="status" className={cn("flex items-center justify-center gap-2 py-10 text-sm text-slate-500", className)}>
      <Loader2 size={18} className="animate-spin text-violet-600" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function LoadingCard({ label }: { label?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
      <Spinner label={label} />
    </div>
  );
}

export function EmptyState({ title, detail, action }: { title: string; detail?: string; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 px-5 py-8 text-center">
      <p className="text-base font-semibold text-slate-800">{title}</p>
      {detail && <p className="mx-auto mt-1.5 max-w-lg text-sm leading-relaxed text-slate-500">{detail}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function SectionCard({
  title,
  subtitle,
  actions,
  children,
  className = "",
  id,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={cn("rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_6px_24px_rgba(76,66,140,0.05)] sm:p-5", className)}>
      {(title || actions) && (
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
          <div className="min-w-0 flex-1">
            {title && <h2 className="text-base font-bold text-slate-900">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-sm leading-relaxed text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  size = "md",
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const first = panelRef.current?.querySelector<HTMLElement>("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])");
    (first || panelRef.current)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
      if (event.key === "Tab" && panelRef.current) {
        const nodes = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>("button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])"),
        ).filter((node) => node.offsetParent !== null);
        if (!nodes.length) return;
        const firstNode = nodes[0];
        const lastNode = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === firstNode) {
          event.preventDefault();
          lastNode.focus();
        } else if (!event.shiftKey && document.activeElement === lastNode) {
          event.preventDefault();
          firstNode.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [onClose]);

  const widths: Record<string, string> = {
    sm: "max-w-md",
    md: "max-w-2xl",
    lg: "max-w-4xl",
    xl: "max-w-6xl",
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 p-0 sm:items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cn("flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-2xl border border-white/60 bg-white shadow-2xl outline-none sm:rounded-2xl", widths[size])}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm leading-relaxed text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <X size={18} />
          </button>
        </div>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 sm:flex-row sm:justify-end">{footer}</div>}
      </div>
    </div>
  );
}

export function StepScaffold({
  step,
  projectName,
  title,
  intro,
  children,
  footer,
  onExit,
  headerAside,
  width = "guided",
  stickyFooter = false,
}: {
  step: number;
  projectName?: string;
  title: string;
  intro?: string;
  children: ReactNode;
  footer?: ReactNode;
  onExit?: () => void;
  headerAside?: ReactNode;
  width?: "guided" | "wide";
  stickyFooter?: boolean;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // Move keyboard/screen-reader focus to the new stage heading.
    headingRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [step, title]);

  const titleId = `stage-title-${step}`;
  return (
    <div className={cn("mx-auto w-full", width === "wide" ? "max-w-[1180px]" : "max-w-[880px]")}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="truncate text-xs font-semibold text-slate-500">{projectName || "New project"}</p>
        {onExit && (
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 transition hover:bg-white hover:text-violet-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <ArrowLeft size={13} aria-hidden="true" /> Exit to projects
          </button>
        )}
      </div>

      <div className="mb-5 rounded-2xl border border-violet-100 bg-white/90 px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-violet-700">
            Step {step} of 8 <span className="font-medium normal-case tracking-normal text-slate-400">—</span>{" "}
            <span className="text-slate-700">{STEP_TITLES[step]}</span>
          </p>
          {headerAside}
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-violet-100" role="progressbar" aria-valuemin={1} aria-valuemax={8} aria-valuenow={step} aria-label={`Step ${step} of 8`}>
          <div className="h-full rounded-full bg-violet-600 transition-all" style={{ width: `${(step / 8) * 100}%` }} />
        </div>
      </div>

      <header className="mb-5">
        <h1 ref={headingRef} id={titleId} tabIndex={-1} className="text-balance text-2xl font-bold leading-tight tracking-tight text-slate-900 outline-none sm:text-[30px]">
          {title}
        </h1>
        {intro && <p className="mt-2 max-w-[680px] text-[15px] leading-relaxed text-slate-500">{intro}</p>}
      </header>

      <div className="space-y-4 sm:space-y-5">{children}</div>

      {footer && (
        <div
          className={cn(
            "mt-6 bg-white/95 px-4 py-3 sm:px-5",
            stickyFooter
              ? "sticky bottom-[56px] z-30 -mx-4 border-t border-violet-200/80 shadow-[0_-8px_28px_rgba(76,66,140,0.08)] backdrop-blur-xl sm:-mx-6 md:bottom-0 md:-mx-8 md:mt-8 md:rounded-t-2xl md:border md:border-b-0"
              : "rounded-2xl border border-slate-200 shadow-sm",
          )}
        >
          {footer}
        </div>
      )}
    </div>
  );
}

export function GuidedFooter({
  onBack,
  backLabel = "Back",
  onNext,
  nextLabel = "Continue",
  nextDisabled = false,
  nextReason,
  nextType = "button",
  busy = false,
  secondary,
  status,
}: {
  onBack?: () => void;
  backLabel?: string;
  onNext?: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
  nextReason?: string;
  nextType?: "button" | "submit";
  busy?: boolean;
  secondary?: ReactNode;
  status?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              <ArrowLeft size={15} aria-hidden="true" /> {backLabel}
            </button>
          )}
          {secondary}
          {status && <span className="hidden text-xs text-slate-500 lg:inline">· {status}</span>}
        </div>
        <div className="flex flex-col items-stretch gap-1 sm:items-end">
          {onNext && (
            <button
              type={nextType}
              onClick={onNext}
              disabled={nextDisabled || busy}
              aria-describedby={nextDisabled && nextReason ? "next-reason" : undefined}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-violet-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-violet-300 disabled:shadow-none sm:w-auto"
            >
              {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {nextLabel}
            </button>
          )}
        </div>
      </div>
      {nextDisabled && nextReason && (
        <p id="next-reason" className="text-xs leading-relaxed text-slate-500 sm:text-right">
          {nextReason}
        </p>
      )}
      {status && <div className="text-xs text-slate-500 lg:hidden">{status}</div>}
    </div>
  );
}

export function FieldLabel({ htmlFor, children, optional }: { htmlFor: string; children: ReactNode; optional?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="flex items-center justify-between gap-2 text-sm font-semibold text-slate-800">
      <span>{children}</span>
      {optional && <span className="text-xs font-normal text-slate-400">Optional</span>}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Global shell
// ---------------------------------------------------------------------------
export type GlobalDestination = "home" | "projects" | "workspace" | "step";

export function AppShell({
  destination,
  projectName,
  savedLabel,
  userLabel,
  avatarLabel,
  onNavigate,
  onOpenHelp,
  onOpenAccount,
  children,
  toast,
  sidebarFooter,
  accountMenu,
  projectMenu,
}: {
  destination: GlobalDestination;
  projectName?: string;
  savedLabel?: string;
  userLabel?: string;
  avatarLabel?: string;
  onNavigate: (destination: "home" | "projects" | "workspace") => void;
  onOpenHelp: () => void;
  onOpenAccount: () => void;
  children: ReactNode;
  toast?: ReactNode;
  sidebarFooter?: ReactNode;
  accountMenu?: ReactNode;
  projectMenu?: ReactNode;
}) {
  const nav: { key: "home" | "projects" | "workspace"; label: string; icon: ReactNode }[] = [
    { key: "home", label: "Home", icon: <Home size={17} aria-hidden="true" /> },
    { key: "projects", label: "Projects", icon: <FolderKanban size={17} aria-hidden="true" /> },
    { key: "workspace", label: "Workspace", icon: <BarChart3 size={17} aria-hidden="true" /> },
  ];
  const activeKey: "home" | "projects" | "workspace" = destination === "step" ? "projects" : destination;

  return (
    <div className="min-h-screen bg-[#f7f6fc] text-slate-900">
      <a href="#guided-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:bg-violet-600 focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-white">
        Skip to main content
      </a>
      <header className="sticky top-0 z-40 border-b border-violet-100/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-3 px-3 sm:px-5">
          <button
            type="button"
            onClick={() => onNavigate("home")}
            className="flex shrink-0 items-center gap-2 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            aria-label="BriefReady home"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-violet-700 text-white shadow-sm">
              <Sparkles size={16} aria-hidden="true" />
            </span>
            <span className="text-[15px] font-bold tracking-tight text-slate-900">BriefReady</span>
          </button>
          <span className="hidden h-5 w-px bg-slate-200 sm:block" aria-hidden="true" />
          <p className="hidden min-w-0 flex-1 truncate text-sm font-medium text-slate-600 min-[430px]:block" title={projectName || undefined}>
            {projectName || (destination === "step" ? "New project" : "Workspace")}
          </p>
          <span className="flex-1 min-[430px]:hidden" aria-hidden="true" />
          {savedLabel && (
            <span className="hidden shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 sm:inline-flex">
              <CheckCircle2 size={12} aria-hidden="true" /> {savedLabel}
            </span>
          )}
          {projectMenu}
          <button
            type="button"
            onClick={onOpenHelp}
            className="shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            Help
          </button>
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={onOpenAccount}
              aria-label={`Account menu for ${userLabel || "user"}`}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-violet-100 text-xs font-bold text-violet-800 ring-2 ring-white transition hover:bg-violet-200 focus-visible:outline-none focus-visible:ring-violet-500"
            >
              {avatarLabel || "U"}
            </button>
            {accountMenu}
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1600px]">
        <nav aria-label="Main navigation" className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-[204px] shrink-0 flex-col border-r border-violet-100/80 bg-white/70 px-3 py-5 md:flex lg:w-[224px]">
          <ul className="space-y-1">
            {nav.map((item) => {
              const active = activeKey === item.key;
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => onNavigate(item.key)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500",
                      active ? "bg-violet-50 text-violet-800" : "text-slate-600 hover:bg-white hover:text-slate-900",
                    )}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                </li>
              );
            })}
          </ul>
          {sidebarFooter || (
            <div className="mt-auto rounded-2xl border border-violet-100 bg-white/80 p-3 text-xs leading-relaxed text-slate-500">
              <p className="font-semibold text-slate-700">One step at a time</p>
              <p className="mt-1">Describe, review, approve, build and preview your application.</p>
            </div>
          )}
        </nav>

        <main id="guided-main" tabIndex={-1} className="min-w-0 flex-1 px-4 pb-20 pt-5 outline-none sm:px-6 md:px-8 md:pb-0 md:pt-7">
          {children}
        </main>
      </div>

      <nav aria-label="Mobile navigation" className="fixed inset-x-0 bottom-0 z-40 border-t border-violet-100 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <ul className="grid grid-cols-3">
          {nav.map((item) => {
            const active = activeKey === item.key;
            return (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => onNavigate(item.key)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-[56px] w-full flex-col items-center justify-center gap-1 text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-500",
                    active ? "text-violet-700" : "text-slate-500",
                  )}
                >
                  {item.icon}
                  {item.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {toast}
    </div>
  );
}

export function NextLinkHint({ children }: { children: ReactNode }) {
  return (
    <Link href="/studio" className="font-semibold text-violet-700 underline-offset-2 hover:underline">
      {children}
    </Link>
  );
}
