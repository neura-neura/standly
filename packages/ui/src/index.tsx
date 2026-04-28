import { motion } from "framer-motion";
import { Button3D } from "react-3d-button";
import { clsx } from "clsx";
import type { ButtonHTMLAttributes, CSSProperties, HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, SVGProps } from "react";

export const StandlyMark = ({ className, ...props }: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 96 96" fill="none" aria-hidden="true" className={className} {...props}>
    <defs>
      <linearGradient id="standly-shell" x1="14" x2="82" y1="10" y2="86" gradientUnits="userSpaceOnUse">
        <stop stopColor="#34D399" />
        <stop offset="0.56" stopColor="#A3E635" />
        <stop offset="1" stopColor="#FACC15" />
      </linearGradient>
      <linearGradient id="standly-path" x1="24" x2="68" y1="26" y2="70" gradientUnits="userSpaceOnUse">
        <stop stopColor="#ECFEFF" />
        <stop offset="0.38" stopColor="#A7F3D0" />
        <stop offset="0.72" stopColor="#FDE68A" />
        <stop offset="1" stopColor="#F8FAFC" />
      </linearGradient>
    </defs>
    <rect x="8" y="8" width="80" height="80" rx="28" fill="url(#standly-shell)" />
    <rect x="16" y="16" width="64" height="64" rx="22" fill="#091226" />
    <path
      d="M28 30H56C60.4183 30 64 33.5817 64 38V44"
      stroke="url(#standly-path)"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="10"
    />
    <path
      d="M64 48H44C39.5817 48 36 51.5817 36 56V58"
      stroke="#FDE68A"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="10"
    />
    <path
      d="M36 62V62C36 66.4183 39.5817 70 44 70H68"
      stroke="#A7F3D0"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="10"
    />
    <circle cx="28" cy="30" r="5" fill="#ECFEFF" />
    <circle cx="64" cy="48" r="5" fill="#FDE68A" />
    <circle cx="68" cy="70" r="5" fill="#A7F3D0" />
    <path
      d="M70 24 72.1 28.4 76.5 30.5 72.1 32.6 70 37 67.9 32.6 63.5 30.5 67.9 28.4 70 24Z"
      fill="#F8FAFC"
      opacity="0.92"
    />
  </svg>
);

export const BrandLockup = ({
  compact = false,
  className,
  tagline = "Sit / Stand / Move"
}: {
  compact?: boolean;
  className?: string;
  tagline?: string;
}) => (
  <div
    className={clsx(
      "inline-flex items-center rounded-full border border-white/80 bg-white/92 shadow-[0_12px_28px_rgba(15,23,42,0.08)] backdrop-blur",
      compact ? "gap-2 px-2.5 py-1.5" : "gap-3 px-3 py-2",
      className
    )}
  >
    <StandlyMark className={compact ? "h-8 w-8 shrink-0" : "h-10 w-10 shrink-0"} />
    <div className="min-w-0">
      <span className={clsx("block font-black uppercase text-emerald-700", compact ? "text-[10px] tracking-[0.26em]" : "text-xs tracking-[0.32em]")}>
        Standly
      </span>
      <span className={clsx("block font-black uppercase text-slate-500", compact ? "text-[9px] tracking-[0.14em]" : "text-[11px] tracking-[0.18em]")}>
        {tagline}
      </span>
    </div>
  </div>
);

export const AppShell = ({
  title,
  subtitle,
  children,
  actions
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  actions?: ReactNode;
}) => (
  <div className="standly-app-bg relative min-h-screen overflow-hidden text-slate-900">
    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(255,255,255,0.85),transparent_24%),radial-gradient(circle_at_80%_0%,rgba(250,204,21,0.18),transparent_20%)]" />
    <div className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-standly-grid bg-[size:36px_36px] opacity-25" />
    <div className="relative mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="standly-panel relative overflow-hidden p-6 sm:p-8">
        <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-emerald-200/60 blur-3xl" />
        <div className="absolute bottom-0 right-10 h-24 w-24 rounded-full bg-yellow-200/50 blur-3xl" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl space-y-4">
            <div className="inline-flex items-center gap-3 rounded-full border border-white/80 bg-white/88 px-3 py-2 shadow-[0_12px_28px_rgba(15,23,42,0.08)] backdrop-blur">
              <StandlyMark className="h-10 w-10 shrink-0" />
              <div className="min-w-0">
                <span className="block text-xs font-black uppercase tracking-[0.32em] text-emerald-700">
                  Standly
                </span>
                <span className="block text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">
                  Sit • Stand • Move
                </span>
              </div>
            </div>
            <div className="space-y-3">
              <h1 className="font-display text-4xl font-black tracking-tight text-slate-900 sm:text-5xl lg:text-6xl">
                {title}
              </h1>
              <p className="max-w-2xl text-base font-bold leading-7 text-slate-600 sm:text-lg">{subtitle}</p>
            </div>
          </div>
          {actions ? <div className="flex shrink-0 items-center">{actions}</div> : null}
        </div>
      </header>
      <main className="relative mt-6 space-y-6">{children}</main>
    </div>
  </div>
);

export const Panel = ({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}) => (
  <motion.section
    initial={{ opacity: 0, y: 14 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.28 }}
    className={clsx("standly-panel p-5 sm:p-6", className)}
  >
    {children}
  </motion.section>
);

export const MetricCard = ({
  label,
  value,
  hint
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) => (
  <Panel className="relative overflow-hidden">
    <div className="absolute right-0 top-0 h-24 w-24 rounded-full bg-emerald-100/60 blur-2xl" />
    <div className="relative">
      <p className="text-sm font-black uppercase tracking-[0.2em] text-slate-500">{label}</p>
      <div className="mt-3 text-3xl font-black text-slate-900 sm:text-4xl">{value}</div>
      {hint ? <p className="mt-3 text-sm font-bold text-slate-500">{hint}</p> : null}
    </div>
  </Panel>
);

export const StatusBadge = ({ tone, children }: { tone: "sit" | "stand" | "move" | "pause"; children: ReactNode }) => {
  const classes =
    tone === "sit"
      ? "bg-yellow-100 text-yellow-900 ring-yellow-200"
      : tone === "stand"
        ? "bg-sky-100 text-sky-900 ring-sky-200"
        : tone === "move"
          ? "bg-emerald-100 text-emerald-900 ring-emerald-200"
          : "bg-slate-200 text-slate-700 ring-slate-300";

  return (
    <span className={clsx("inline-flex items-center rounded-full px-3 py-1 text-sm font-black ring-2", classes)}>
      {children}
    </span>
  );
};

export const HeroAction = ({
  children,
  onPress
}: {
  children: ReactNode;
  onPress?: () => void;
}) => (
  <div className="standly-hero-action drop-shadow-[0_16px_30px_rgba(22,163,74,0.25)]">
    <Button3D type="primary" onPress={onPress}>
      {children}
    </Button3D>
  </div>
);

export const ActionButton = ({
  children,
  className,
  variant = "primary",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
}) => {
  const palette =
    variant === "primary"
      ? "border border-emerald-400 bg-emerald-500 text-white shadow-[0_14px_32px_rgba(16,185,129,0.26)] hover:bg-emerald-600"
      : variant === "secondary"
        ? "border border-slate-800 bg-slate-900 text-white shadow-[0_14px_32px_rgba(15,23,42,0.24)] hover:bg-slate-800"
        : variant === "danger"
          ? "border border-rose-400 bg-rose-500 text-white shadow-[0_14px_32px_rgba(244,63,94,0.22)] hover:bg-rose-600"
          : "border border-white/80 bg-white/90 text-slate-900 ring-1 ring-slate-200 shadow-[0_10px_24px_rgba(148,163,184,0.18)] hover:bg-white";

  return (
    <button
      type="button"
      className={clsx(
        "inline-flex items-center justify-center rounded-full px-4 py-3 text-sm font-black transition active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60",
        palette,
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
};

export const Field = ({
  label,
  hint,
  children,
  className,
  labelClassName,
  hintClassName
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
  labelClassName?: string;
  hintClassName?: string;
}) => (
  <label className={clsx("grid gap-2", className)}>
    <span className={clsx("text-xs font-black uppercase tracking-[0.18em] text-slate-500", labelClassName)}>{label}</span>
    {children}
    {hint ? <span className={clsx("text-xs font-bold text-slate-400", hintClassName)}>{hint}</span> : null}
  </label>
);

export const TextInput = (props: InputHTMLAttributes<HTMLInputElement>) => (
  <input {...props} className={clsx(props.className)} />
);

export const SelectInput = ({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <div className="relative min-w-0">
    <select
      {...props}
      className={clsx(
        "w-full max-w-full appearance-none overflow-hidden text-ellipsis whitespace-nowrap rounded-2xl border border-white/70 bg-white/95 px-4 py-3 pr-10 text-sm font-black text-slate-800 shadow-[0_10px_22px_rgba(148,163,184,0.18)] outline-none transition focus:border-emerald-300 focus:ring-4 focus:ring-emerald-100",
        className
      )}
    />
    <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-emerald-700">
      <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4">
        <path
          d="M5.5 7.5 10 12l4.5-4.5"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
        />
      </svg>
    </span>
  </div>
);

export const SectionHeading = ({
  eyebrow,
  title,
  description,
  actions
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) => (
  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
    <div className="space-y-2">
      {eyebrow ? <p className="text-xs font-black uppercase tracking-[0.24em] text-emerald-600">{eyebrow}</p> : null}
      <div className="space-y-1">
        <h2 className="text-2xl font-black tracking-tight text-slate-900">{title}</h2>
        {description ? <p className="max-w-2xl text-sm font-bold leading-6 text-slate-500">{description}</p> : null}
      </div>
    </div>
    {actions ? <div className="flex flex-wrap gap-3">{actions}</div> : null}
  </div>
);

export const NoticeCard = ({
  title,
  children,
  tone = "emerald",
  className
}: {
  title: string;
  children: ReactNode;
  tone?: "emerald" | "amber" | "rose" | "sky";
  className?: string;
}) => {
  const palette =
    tone === "amber"
      ? "border-yellow-200 bg-yellow-50/80"
      : tone === "rose"
        ? "border-rose-200 bg-rose-50/80"
        : tone === "sky"
          ? "border-sky-200 bg-sky-50/80"
          : "border-emerald-200 bg-emerald-50/80";

  return (
    <div className={clsx("rounded-[26px] border p-4", palette, className)}>
      <h3 className="text-sm font-black uppercase tracking-[0.16em] text-slate-600">{title}</h3>
      <div className="mt-2 text-sm font-bold leading-6 text-slate-700">{children}</div>
    </div>
  );
};

export const OverlayPill = ({
  title,
  timer,
  subtitle,
  actions,
  compact = false,
  opacity = 1,
  scale = 1,
  onMainClick,
  mainActionLabel,
  brand
}: {
  title: string;
  timer: string;
  subtitle?: string;
  actions?: ReactNode;
  compact?: boolean;
  opacity?: number;
  scale?: number;
  onMainClick?: () => void;
  mainActionLabel?: string;
  brand?: ReactNode;
}) => {
  const safeScale = Math.max(0.8, Math.min(scale, 2.4));
  const mainAreaClassName = clsx(
    "min-w-0 flex-1 text-left",
    onMainClick ? "rounded-[18px] transition hover:bg-white/5 focus:outline-none focus:ring-2 focus:ring-emerald-300/60" : ""
  );
  const mainAreaStyle = onMainClick ? ({ WebkitAppRegion: "no-drag" } as CSSProperties) : undefined;
  const rootStyle: CSSProperties = {
    opacity,
    minHeight: "100%",
    gap: `${(compact ? 8 : 10) * safeScale}px`,
    padding: `${(compact ? 8 : 10) * safeScale}px ${(compact ? 10 : 12) * safeScale}px`,
    borderRadius: `${26 * safeScale}px`
  };
  const titleStyle: CSSProperties = {
    fontSize: `${(compact ? 11 : 12) * safeScale}px`,
    lineHeight: `${(compact ? 14 : 16) * safeScale}px`
  };
  const subtitleStyle: CSSProperties = {
    fontSize: `${(compact ? 9 : 10) * safeScale}px`,
    lineHeight: `${(compact ? 12 : 16) * safeScale}px`
  };
  const timerStyle: CSSProperties = {
    borderRadius: `${999 * safeScale}px`,
    padding: `${4 * safeScale}px ${10 * safeScale}px`,
    fontSize: `${(compact ? 11 : 12) * safeScale}px`,
    lineHeight: `${(compact ? 14 : 16) * safeScale}px`
  };

  return (
    <div
      className={clsx(
        "flex h-full w-full min-w-0 items-center justify-between border border-slate-800 bg-slate-950 text-white"
      )}
      style={rootStyle}
    >
      {brand ? <div className="shrink-0">{brand}</div> : null}
      {onMainClick ? (
        <button type="button" onClick={onMainClick} aria-label={mainActionLabel} title={mainActionLabel} className={mainAreaClassName} style={mainAreaStyle}>
          <div className="min-w-0 space-y-0.5">
            <strong className="block truncate font-black text-white" style={titleStyle}>{title}</strong>
            {subtitle ? <div className="truncate font-bold text-slate-300" style={subtitleStyle}>{subtitle}</div> : null}
          </div>
        </button>
      ) : (
        <div className={mainAreaClassName}>
          <div className="min-w-0 space-y-0.5">
            <strong className="block truncate font-black text-white" style={titleStyle}>{title}</strong>
            {subtitle ? <div className="truncate font-bold text-slate-300" style={subtitleStyle}>{subtitle}</div> : null}
          </div>
        </div>
      )}
      <div className="flex shrink-0 items-center" style={{ gap: `${(compact ? 4 : 6) * safeScale}px` }}>
        {actions}
        <span className="rounded-full bg-slate-800 font-black text-white" style={timerStyle}>{timer}</span>
      </div>
    </div>
  );
};

export const Surface = ({
  children,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) => (
  <div className={clsx("rounded-[26px] border border-white/75 bg-white/80 p-4 shadow-soft", className)} {...props}>
    {children}
  </div>
);
