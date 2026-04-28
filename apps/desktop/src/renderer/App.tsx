import type { ChangeEvent, CSSProperties, FormEvent, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Profile, ScientificProfile } from "@standly/contracts";
import { ActionButton, AppShell, Field, HeroAction, MetricCard, NoticeCard, OverlayPill, Panel, SectionHeading, SelectInput, StandlyMark, StatusBadge } from "@standly/ui";
import { createTranslator, listSupportedTimeZones, localeLabels, localizeProfile, resolveLocale, resolveTimeZone, supportedLocales, translateRoute, translateState } from "@standly/i18n";

type Bootstrap = Awaited<ReturnType<typeof window.standly.bootstrap>>;
type TelegramStatus = { enabled: boolean; chatId?: string; telegramUserId?: string };
type BackupResult = { ok?: boolean; cancelled?: boolean; scope?: "local" | "server"; mode?: "merge" | "replace"; filePath?: string; warnings?: string[]; summary?: { exportedAt: string; profileCount: number; eventCount: number; walletEntries: number } };
type OverlayResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
type DesktopSection = "home" | "profiles" | "controls" | "evidence" | "sync" | "account" | "backups";
type OverlayResizeSession = {
  edge: OverlayResizeEdge;
  startPointerX: number;
  startPointerY: number;
  startX: number;
  startY: number;
  startWidth: number;
  startHeight: number;
  lastBounds?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
};

type ShortcutDraft = {
  enabled: boolean;
  playPause: string;
  stop: string;
  nextPhase: string;
  lastError?: string;
};

const defaultShortcutDraft: ShortcutDraft = {
  enabled: true,
  playPause: "CommandOrControl+Alt+P",
  stop: "CommandOrControl+Alt+S",
  nextPhase: "CommandOrControl+Alt+N"
};

const defaultLaunchSettings = {
  launchAtStartup: false,
  openWindowOnStartup: true
};

const normalizeShortcutKey = (key: string) => {
  if (["Control", "Shift", "Alt", "Meta"].includes(key)) {
    return undefined;
  }
  if (key === " ") return "Space";
  if (/^[a-z0-9]$/i.test(key)) return key.toUpperCase();
  if (/^F\\d{1,2}$/i.test(key)) return key.toUpperCase();
  const aliases: Record<string, string> = {
    Escape: "Escape",
    Enter: "Enter",
    Tab: "Tab",
    Backspace: "Backspace",
    Delete: "Delete",
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Home: "Home",
    End: "End",
    PageUp: "PageUp",
    PageDown: "PageDown"
  };
  return aliases[key];
};

const normalizeShortcutCode = (code?: string) => {
  if (!code) {
    return undefined;
  }

  if (/^Digit[0-9]$/.test(code)) {
    return code.slice(-1);
  }

  if (/^Numpad[0-9]$/.test(code)) {
    return `num${code.slice(-1)}`;
  }

  const numpadAliases: Record<string, string> = {
    NumpadDecimal: "numdec",
    NumpadAdd: "numadd",
    NumpadSubtract: "numsub",
    NumpadMultiply: "nummult",
    NumpadDivide: "numdiv",
    NumpadEnter: "Enter"
  };

  return numpadAliases[code];
};

const buildShortcutValue = (event: {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}) => {
  const key = normalizeShortcutCode(event.code) ?? normalizeShortcutKey(event.key);
  if (!key) {
    return undefined;
  }

  const modifiers: string[] = [];
  if (event.ctrlKey || event.metaKey) modifiers.push("CommandOrControl");
  if (event.altKey) modifiers.push("Alt");
  if (event.shiftKey) modifiers.push("Shift");
  modifiers.push(key);
  return modifiers.join("+");
};

const captureShortcut = (event: ReactKeyboardEvent<HTMLInputElement>) => {
  event.preventDefault();
  event.stopPropagation();

  if ((event.key === "Backspace" || event.key === "Delete") && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    return "";
  }

  return buildShortcutValue(event);
};

const matchesShortcut = (event: KeyboardEvent, shortcut: string) => buildShortcutValue(event) === shortcut;

const formatShortcutDisplay = (value: string) =>
  value
    .split("+")
    .map((part) => {
      if (part === "CommandOrControl") {
        return navigator.platform.toLowerCase().includes("mac") ? "Cmd" : "Ctrl";
      }
      if (/^num[0-9]$/i.test(part)) {
        return `Num ${part.slice(-1)}`;
      }
      const numpadLabels: Record<string, string> = {
        numdec: "Num .",
        numadd: "Num +",
        numsub: "Num -",
        nummult: "Num *",
        numdiv: "Num /"
      };
      if (part in numpadLabels) {
        return numpadLabels[part];
      }
      return part;
    })
    .join(" + ");

const isEditableShortcutTarget = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.closest("[data-shortcut-capture='true']")) {
    return true;
  }
  if (target.isContentEditable || target.closest("[contenteditable='true']")) {
    return true;
  }
  const formTarget = target.closest("input, textarea, select");
  if (!(formTarget instanceof HTMLElement)) {
    return false;
  }
  if (formTarget instanceof HTMLTextAreaElement || formTarget instanceof HTMLSelectElement) {
    return true;
  }
  if (formTarget instanceof HTMLInputElement) {
    const textTypes = new Set(["", "text", "search", "email", "password", "number", "url", "tel"]);
    return textTypes.has(formTarget.type);
  }
  return false;
};

const formatTimer = (timerEndsAt?: string, fallbackMs = 0, currentTime = Date.now()) => {
  const diffMs = timerEndsAt ? new Date(timerEndsAt).getTime() - currentTime : fallbackMs;
  if (!timerEndsAt && fallbackMs <= 0) return "--:--";
  const diff = Math.max(0, Math.ceil(diffMs / 1000));
  const minutes = Math.floor(diff / 60).toString().padStart(2, "0");
  const seconds = (diff % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
};

const toneByState = (state: string): "sit" | "stand" | "move" | "pause" => {
  if (state.includes("sit")) return "sit";
  if (state.includes("stand")) return "stand";
  if (state.includes("move")) return "move";
  return "pause";
};

const formatTime = (value?: string, locale?: string, timeZone?: string) =>
  value
    ? new Intl.DateTimeFormat(locale, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        timeZone: timeZone || undefined
      }).format(new Date(value))
    : "--:--:--";
const formatDate = (value?: string, locale?: string, timeZone?: string) =>
  value
    ? new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: timeZone || undefined
      }).format(new Date(value))
    : "--";

const baseStateForPrompt = (state: string) => {
  if (state.includes("sit")) return "sitting";
  if (state.includes("stand")) return "standing";
  if (state.includes("move")) return "moving";
  return "paused";
};

const getNextPhase = (profile?: Profile | null, stageIndex = 0, phaseIndex = 0) => {
  if (!profile || profile.stages.length === 0) return undefined;
  const stage = profile.stages[Math.min(stageIndex, profile.stages.length - 1)];
  if (!stage || stage.phases.length === 0) return undefined;
  const nextPhaseIndex = (phaseIndex + 1) % stage.phases.length;
  const cycled = nextPhaseIndex === 0;
  const nextStageIndex = cycled && stageIndex < profile.stages.length - 1 ? stageIndex + 1 : stageIndex;
  const nextStage = profile.stages[Math.min(nextStageIndex, profile.stages.length - 1)];
  return nextStage?.phases[nextPhaseIndex];
};

const NotificationGlyph = ({ state }: { state: string }) => {
  const normalizedState = baseStateForPrompt(state);
  const toneClass =
    normalizedState === "standing"
      ? "bg-sky-100 text-sky-700"
      : normalizedState === "moving"
        ? "bg-emerald-100 text-emerald-700"
        : normalizedState === "paused"
          ? "bg-slate-200 text-slate-700"
          : "bg-yellow-100 text-yellow-700";

  return (
    <span className={`inline-flex h-11 w-11 items-center justify-center rounded-2xl ${toneClass}`}>
      {normalizedState === "paused" ? (
        <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5">
          <path d="M6 4h2.8v12H6zm5.2 0H14v12h-2.8z" fill="currentColor" />
        </svg>
      ) : normalizedState === "standing" ? (
        <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5">
          <path d="M10 3 5 8h3v9h4V8h3z" fill="currentColor" />
        </svg>
      ) : normalizedState === "moving" ? (
        <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5">
          <path d="M3 11h5l2-4 3 6 1.5-2H17" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
        </svg>
      ) : (
        <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5">
          <path d="M6 5h6a2 2 0 0 1 2 2v1H6zm0 4h2.8V6.5H11V15H8.8v-4H6a2 2 0 0 1-2-2V8h2z" fill="currentColor" />
        </svg>
      )}
    </span>
  );
};

const overlayResizeHandles: Array<{ edge: OverlayResizeEdge; className: string }> = [
  { edge: "n", className: "standly-overlay-resize-handle standly-overlay-resize-handle-edge standly-overlay-resize-handle-n" },
  { edge: "s", className: "standly-overlay-resize-handle standly-overlay-resize-handle-edge standly-overlay-resize-handle-s" },
  { edge: "e", className: "standly-overlay-resize-handle standly-overlay-resize-handle-edge standly-overlay-resize-handle-e" },
  { edge: "w", className: "standly-overlay-resize-handle standly-overlay-resize-handle-edge standly-overlay-resize-handle-w" },
  { edge: "ne", className: "standly-overlay-resize-handle standly-overlay-resize-handle-corner standly-overlay-resize-handle-ne" },
  { edge: "nw", className: "standly-overlay-resize-handle standly-overlay-resize-handle-corner standly-overlay-resize-handle-nw" },
  { edge: "se", className: "standly-overlay-resize-handle standly-overlay-resize-handle-corner standly-overlay-resize-handle-se" },
  { edge: "sw", className: "standly-overlay-resize-handle standly-overlay-resize-handle-corner standly-overlay-resize-handle-sw" }
];

const builtInNotificationSounds = [
  { id: "calm", label: "Calm", fileName: "Calm.ogg" },
  { id: "cloud", label: "Cloud", fileName: "Cloud.ogg" },
  { id: "chord", label: "Chord", fileName: "Chord.ogg" },
  { id: "glass", label: "Glass", fileName: "Glass.ogg" },
  { id: "beeper", label: "Beeper", fileName: "Beeper.ogg" }
] as const;

const isDesktopSection = (value: string | null): value is DesktopSection =>
  value === "home" ||
  value === "profiles" ||
  value === "controls" ||
  value === "evidence" ||
  value === "sync" ||
  value === "account" ||
  value === "backups";

export function App() {
  const isOverlay = window.location.hash.includes("overlay");
  const isNotification = window.location.hash.includes("notification");
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [now, setNow] = useState(Date.now());
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const [serverUrlDraft, setServerUrlDraft] = useState("http://127.0.0.1:4000");
  const [timeZoneDraft, setTimeZoneDraft] = useState("UTC");
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string>();
  const [telegramBusy, setTelegramBusy] = useState(false);
  const [telegramError, setTelegramError] = useState<string>();
  const [telegramNotice, setTelegramNotice] = useState<string>();
  const [telegramStatus, setTelegramStatus] = useState<TelegramStatus | null>(null);
  const [telegramLinkCode, setTelegramLinkCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [backupBusy, setBackupBusy] = useState<string>();
  const [backupError, setBackupError] = useState<string>();
  const [backupResult, setBackupResult] = useState<BackupResult | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountError, setAccountError] = useState<string>();
  const [accountSaved, setAccountSaved] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string>();
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [customProfileBusy, setCustomProfileBusy] = useState(false);
  const [customProfileError, setCustomProfileError] = useState<string>();
  const [customProfileSaved, setCustomProfileSaved] = useState(false);
  const [shortcutBusy, setShortcutBusy] = useState(false);
  const [shortcutSaved, setShortcutSaved] = useState(false);
  const [shortcutError, setShortcutError] = useState<string>();
  const [shortcutDirty, setShortcutDirty] = useState(false);
  const [shortcutCaptureField, setShortcutCaptureField] = useState<keyof Pick<ShortcutDraft, "playPause" | "stop" | "nextPhase"> | null>(null);
  const [shortcutCaptureUntil, setShortcutCaptureUntil] = useState<number | null>(null);
  const [authForm, setAuthForm] = useState({ email: "", password: "", displayName: "" });
  const [displayNameDraft, setDisplayNameDraft] = useState("");
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: ""
  });
  const [customProfileForm, setCustomProfileForm] = useState({
    name: "",
    sittingMinutes: 20,
    standingMinutes: 8,
    movingMinutes: 2
  });
  const [shortcutDraft, setShortcutDraft] = useState<ShortcutDraft>(defaultShortcutDraft);
  const [notificationExpanded, setNotificationExpanded] = useState(false);
  const [selectedProfileIntentId, setSelectedProfileIntentId] = useState<string | null>(null);
  const [desktopSection, setDesktopSection] = useState<DesktopSection>(() => {
    try {
      const stored = window.localStorage.getItem("standly:desktop-section");
      return isDesktopSection(stored) ? stored : "home";
    } catch {
      return "home";
    }
  });
  const overlayResizeSessionRef = useRef<OverlayResizeSession | null>(null);
  const overlayResizeFrameRef = useRef<number | null>(null);
  const overlayResizePendingRef = useRef<Partial<Bootstrap["overlay"]> | null>(null);
  const activeSoundRef = useRef<Set<HTMLAudioElement>>(new Set());
  const builtInSoundUrlMap = useMemo(
    () =>
      Object.fromEntries(
        builtInNotificationSounds.map((sound) => [sound.id, new URL(`./sounds/notifications/${sound.fileName}`, window.location.href).toString()])
      ) as Record<string, string>,
    []
  );
  const locale = resolveLocale(bootstrap?.language);
  const timeZone = resolveTimeZone(bootstrap?.timezone);
  const t = createTranslator(locale);
  const availableTimeZones = useMemo(() => listSupportedTimeZones(), []);
  const profiles = bootstrap?.profiles ?? [];
  const localizedProfiles = useMemo(() => profiles.map((profile: Profile) => localizeProfile(profile, locale)), [profiles, locale]);
  const snapshot = bootstrap?.snapshot;
  const summary = bootstrap?.summary;
  const server = bootstrap?.server;
  const overlay = bootstrap?.overlay;
  const notificationSettings = bootstrap?.notificationSettings;
  const launchSettings = bootstrap?.launchSettings ?? defaultLaunchSettings;
  const activeNotification = bootstrap?.notification;
  const previewNotification = activeNotification?.reason === "test_preview" ? activeNotification : null;
  const effectiveNotification = previewNotification ? null : activeNotification;

  useEffect(() => {
    window.standly.bootstrap().then(setBootstrap);
    const unsubscribe = window.standly.subscribeState((payload) => {
      setBootstrap(payload as Bootstrap);
      setNow(Date.now());
    });
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => { unsubscribe(); clearInterval(interval); };
  }, []);

  useEffect(() => {
    const unsubscribe = window.standly.subscribeAlertSound(({ url, presetId, volume }) => {
      const resolvedUrl = url ?? (presetId ? builtInSoundUrlMap[presetId] : undefined);
      if (!resolvedUrl) {
        return;
      }

      const audio = new Audio(resolvedUrl);
      audio.volume = Math.max(0, Math.min(1, volume ?? 1));
      activeSoundRef.current.add(audio);
      const cleanup = () => {
        audio.pause();
        activeSoundRef.current.delete(audio);
      };
      audio.addEventListener("ended", cleanup, { once: true });
      audio.addEventListener("error", cleanup, { once: true });
      void audio.play().catch(() => {
        cleanup();
      });
    });

    return () => {
      unsubscribe();
      activeSoundRef.current.forEach((audio) => {
        audio.pause();
      });
      activeSoundRef.current.clear();
    };
  }, [builtInSoundUrlMap]);

  useEffect(() => {
    const floatingMode = isOverlay || isNotification;
    document.documentElement.classList.toggle("standly-transparent-window", floatingMode);
    document.body.classList.toggle("standly-transparent-window", floatingMode);
    document.getElementById("root")?.classList.toggle("standly-transparent-window-root", floatingMode);
    return () => {
      document.documentElement.classList.remove("standly-transparent-window");
      document.body.classList.remove("standly-transparent-window");
      document.getElementById("root")?.classList.remove("standly-transparent-window-root");
    };
  }, [isOverlay, isNotification]);

  useEffect(() => {
    const syncViewport = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    syncViewport();
    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, []);

  useEffect(() => { if (bootstrap?.server?.baseUrl) setServerUrlDraft(bootstrap.server.baseUrl); }, [bootstrap?.server?.baseUrl]);
  useEffect(() => { if (bootstrap?.timezone) setTimeZoneDraft(resolveTimeZone(bootstrap.timezone)); }, [bootstrap?.timezone]);
  useEffect(() => {
    if (isOverlay || isNotification) {
      return;
    }
    try {
      window.localStorage.setItem("standly:desktop-section", desktopSection);
    } catch {
      // Ignore storage issues and keep the section in memory only.
    }
  }, [desktopSection, isNotification, isOverlay]);
  useEffect(() => {
    if (bootstrap?.shortcuts && !shortcutDirty && !shortcutCaptureField) {
      setShortcutDraft({
        ...defaultShortcutDraft,
        ...bootstrap.shortcuts
      });
    }
  }, [bootstrap?.shortcuts, shortcutCaptureField, shortcutDirty]);
  useEffect(() => { if (bootstrap?.auth?.authenticated) { setAuthError(undefined); setDisplayNameDraft(bootstrap.auth.user?.displayName ?? ""); } }, [bootstrap?.auth?.authenticated, bootstrap?.auth?.user?.displayName]);
  useEffect(() => {
    if (!snapshot?.profileId || !snapshot.paused || snapshot.timerEndsAt || snapshot.pausedRemainingMs || snapshot.manualOverride) {
      setSelectedProfileIntentId(null);
      return;
    }
    setSelectedProfileIntentId((current) => current ?? snapshot.profileId ?? null);
  }, [snapshot?.manualOverride, snapshot?.paused, snapshot?.pausedRemainingMs, snapshot?.profileId, snapshot?.timerEndsAt]);

  useEffect(() => {
    const loadTelegramStatus = async () => {
      if (!bootstrap?.auth?.authenticated || !bootstrap?.server?.enabled) { setTelegramStatus(null); setTelegramLinkCode(null); setTelegramError(undefined); setTelegramNotice(undefined); return; }
      try { setTelegramStatus(await window.standly.getTelegramStatus()); setTelegramError(undefined); }
      catch (error) { setTelegramError(error instanceof Error ? error.message : "telegram_status_failed"); }
    };
    void loadTelegramStatus();
  }, [bootstrap?.auth?.authenticated, bootstrap?.server?.enabled, bootstrap?.server?.lastSyncAt]);

  useEffect(() => { setNotificationExpanded(false); }, [activeNotification?.id]);
  useEffect(() => {
    if (!isNotification) {
      return;
    }
    void window.standly.setNotificationExpanded(notificationExpanded);
  }, [isNotification, notificationExpanded]);
  const activeProfile = useMemo(() => localizedProfiles.find((profile: Profile) => profile.id === snapshot?.profileId), [localizedProfiles, snapshot?.profileId]);
  const activeStage = activeProfile?.stages[snapshot?.stageIndex ?? 0];
  const activePhase = activeStage?.phases[snapshot?.phaseIndex ?? 0];
  const pendingProfileStart = Boolean(
    snapshot?.profileId &&
      snapshot.paused &&
      !snapshot.manualOverride &&
      !snapshot.timerEndsAt &&
      !snapshot.pausedRemainingMs
  );
  const shouldShowStartTrackingAction = Boolean(
    snapshot?.profileId &&
      (pendingProfileStart || (selectedProfileIntentId && selectedProfileIntentId === snapshot.profileId && snapshot.paused))
  );
  const nextPhase = useMemo(
    () => getNextPhase(activeProfile, snapshot?.stageIndex ?? 0, snapshot?.phaseIndex ?? 0),
    [activeProfile, snapshot?.stageIndex, snapshot?.phaseIndex]
  );
  const evidenceProfile = useMemo(() => {
    if (activeProfile?.kind === "scientific") return activeProfile as ScientificProfile;
    const firstScientific = localizedProfiles.find((profile: Profile) => profile.kind === "scientific");
    return firstScientific?.kind === "scientific" ? firstScientific as ScientificProfile : undefined;
  }, [activeProfile, localizedProfiles]);
  const localizedState = snapshot ? (snapshot.paused ? t("state_paused") : translateState(snapshot.currentState, t)) : t("loading");
  const notificationPhaseLabel =
    activeNotification?.phaseLabel ??
    (activeNotification?.reason === "phase_transition" ? nextPhase?.label : activePhase?.label) ??
    activeProfile?.name ??
    "-";
  const notificationDuration =
    activeNotification?.durationMinutes ??
    (activeNotification?.reason === "phase_transition" ? nextPhase?.durationMinutes : activePhase?.durationMinutes) ??
    0;
  const notificationTimerEndsAt =
    activeNotification?.reason === "phase_transition" ? undefined : activeNotification?.timerEndsAt ?? snapshot?.timerEndsAt;
  const notificationTimerFallbackMs =
    activeNotification?.reason === "phase_transition"
      ? notificationDuration * 60_000
      : snapshot?.paused
        ? snapshot.pausedRemainingMs ?? activeNotification?.pausedRemainingMs ?? 0
        : 0;
  const notificationTimerLabel = formatTimer(notificationTimerEndsAt, notificationTimerFallbackMs, now);
  const showNotificationPhaseChip = !!notificationPhaseLabel && notificationPhaseLabel !== "-";
  const overlayCompact =
    (isOverlay ? viewport.width : overlay?.width ?? 320) <= 330 ||
    (isOverlay ? viewport.height : overlay?.height ?? 76) <= 78;
  const overlayScale = Math.max(
    0.85,
    Math.min(
      2.35,
      (isOverlay ? viewport.height : overlay?.height ?? 76) / 76
    )
  );
  const overlayBrandSize = Math.max(24, Math.round((overlayCompact ? 24 : 28) * overlayScale));
  const overlayActionSize = Math.max(22, Math.round((overlayCompact ? 22 : 24) * overlayScale));
  const overlayActionIconSize = Math.max(12, Math.round((overlayCompact ? 12 : 14) * overlayScale));
  const overlayNextState =
    effectiveNotification?.reason === "phase_transition"
      ? effectiveNotification.state
      : nextPhase?.kind ?? activePhase?.kind ?? snapshot?.currentState ?? "paused";
  const overlayPhaseLabel = translateState(overlayNextState, t);
  const overlayNextDurationMinutes =
    (effectiveNotification?.reason === "phase_transition"
      ? effectiveNotification.durationMinutes
      : nextPhase?.durationMinutes) ??
    nextPhase?.durationMinutes ??
    0;
  const overlayTitle = t("overlayCurrentState", {
    state: localizedState
  });
  const overlaySubtitle = t("overlayNextPhase", {
    phase: overlayPhaseLabel,
    minutes: overlayNextDurationMinutes
  });
  const trackedActiveMinutes = (summary?.sittingMinutes ?? 0) + (summary?.standingMinutes ?? 0) + (summary?.movingMinutes ?? 0);
  const describeActiveShare = (minutes: number) =>
    trackedActiveMinutes > 0
      ? t("metricActiveShare", {
          percent: Math.round((minutes / trackedActiveMinutes) * 100)
        })
      : t("metricNoTrackedTime");
  const currentProfileHint = activeProfile
    ? t("metricActiveProfile", { profile: activeProfile.name })
    : t("metricNoProfile");
  const timerHint = nextPhase
    ? t("metricNextPhase", {
        phase: translateState(nextPhase.kind, t),
        minutes: nextPhase.durationMinutes
      })
    : t("metricNoUpcomingPhase");
  const cyclesHint = t("metricTrackedMinutes", { minutes: trackedActiveMinutes });
  const canCreateCustomProfile =
    customProfileForm.name.trim().length >= 2 &&
    [customProfileForm.sittingMinutes, customProfileForm.standingMinutes, customProfileForm.movingMinutes].some(
      (value) => Number(value) > 0
    );
  const shortcutCaptureSeconds =
    shortcutCaptureField && shortcutCaptureUntil
      ? Math.max(0, Math.ceil((shortcutCaptureUntil - now) / 1000))
      : 0;
  const shortcutCaptureLabel =
    shortcutCaptureField === "playPause"
      ? t("shortcutPlayPauseLabel")
      : shortcutCaptureField === "stop"
        ? t("shortcutStopLabel")
        : shortcutCaptureField === "nextPhase"
          ? t("shortcutNextPhaseLabel")
          : "";
  const selectedSoundLabel =
    notificationSettings?.soundFilePath
      ? notificationSettings.soundFilePath.split(/[/\\]/).pop() ?? notificationSettings.soundFilePath
      : builtInNotificationSounds.find((sound) => sound.id === notificationSettings?.soundPresetId)?.label ?? t("notificationDefaultSound");
  const desktopSections: Array<{ id: DesktopSection; label: string }> = [
    { id: "home", label: t("summaryToday") },
    { id: "profiles", label: t("profiles") },
    { id: "controls", label: t("quickActions") },
    { id: "evidence", label: t("scientificEvidence") },
    { id: "sync", label: t("serverConnection") },
    { id: "account", label: t("authentication") },
    { id: "backups", label: t("backupCenter") }
  ];

  const translateIssue = (issue?: string) => {
    if (!issue) return undefined;
    switch (issue) {
      case "auth_required": return t("authRequired");
      case "session_expired": return t("sessionExpired");
      case "invalid_credentials": return t("invalidCredentials");
      case "invalid_current_password": return t("invalidCurrentPassword");
      case "password_mismatch": return t("passwordMismatch");
      case "password_too_short": return t("passwordTooShort");
      case "password_payload_invalid": return t("passwordPayloadInvalid");
      case "email_already_exists": return t("emailAlreadyExists");
      case "custom_profile_name_required": return t("customProfileNameRequired");
      case "custom_profile_requires_duration": return t("customProfileDurationRequired");
      default: return issue;
    }
  };

  const commitTimeZone = async (value?: string) => {
    const next = resolveTimeZone(value ?? timeZoneDraft, timeZone);
    setTimeZoneDraft(next);
    await window.standly.setTimezone(next);
  };

  const saveShortcuts = async (draft: ShortcutDraft) => {
    setShortcutBusy(true);
    setShortcutSaved(false);
    setShortcutError(undefined);
    try {
      const next = await window.standly.updateShortcuts(draft);
      if (next) {
        setShortcutDraft({
          ...defaultShortcutDraft,
          ...next
        });
      }
      setShortcutDirty(false);
      setShortcutSaved(true);
    } catch (error) {
      setShortcutError(error instanceof Error ? error.message : "shortcut_update_failed");
    } finally {
      setShortcutBusy(false);
    }
  };

  const beginShortcutCapture = (field: keyof Pick<ShortcutDraft, "playPause" | "stop" | "nextPhase">) => {
    setShortcutCaptureField(field);
    setShortcutCaptureUntil(Date.now() + 8_000);
    setShortcutDirty(true);
    setShortcutSaved(false);
    setShortcutError(undefined);
  };

  useEffect(() => {
    if (!shortcutCaptureField || !shortcutCaptureUntil) {
      return;
    }

    if (shortcutCaptureUntil <= now) {
      setShortcutCaptureField(null);
      setShortcutCaptureUntil(null);
    }
  }, [now, shortcutCaptureField, shortcutCaptureUntil]);

  useEffect(() => {
    if (!shortcutCaptureField || !shortcutCaptureUntil) {
      return;
    }

    const handleCapture = (event: KeyboardEvent) => {
      if (event.repeat) {
        return;
      }

      if (event.key === "Escape" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        setShortcutCaptureField(null);
        setShortcutCaptureUntil(null);
        return;
      }

      if ((event.key === "Backspace" || event.key === "Delete") && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        setShortcutDraft((current) => ({ ...current, [shortcutCaptureField]: "" }));
        setShortcutCaptureField(null);
        setShortcutCaptureUntil(null);
        setShortcutDirty(true);
        setShortcutSaved(false);
        setShortcutError(undefined);
        return;
      }

      const next = buildShortcutValue(event);
      if (!next) {
        return;
      }

      event.preventDefault();
      setShortcutDraft((current) => ({ ...current, [shortcutCaptureField]: next }));
      setShortcutCaptureField(null);
      setShortcutCaptureUntil(null);
      setShortcutDirty(true);
      setShortcutSaved(false);
      setShortcutError(undefined);
    };

    window.addEventListener("keydown", handleCapture, true);
    return () => window.removeEventListener("keydown", handleCapture, true);
  }, [shortcutCaptureField, shortcutCaptureUntil]);

  useEffect(() => {
    if (!bootstrap || !shortcutDraft.enabled || shortcutCaptureField) {
      return;
    }

    const issueCommand = (command: Record<string, unknown>) =>
      window.standly.sendCommand({
        ...command,
        issuedAt: new Date().toISOString()
      });

    const runShortcutAction = (action: keyof Pick<ShortcutDraft, "playPause" | "stop" | "nextPhase">) => {
      if (action === "playPause") {
        if (activeNotification) {
          if (activeNotification.reason === "test_preview") {
            return window.standly.notificationAction({ action: "dismiss" });
          }
          return window.standly.notificationAction({
            action:
              activeNotification.reason === "tracking_paused" || snapshot?.paused
                ? "resume_tracking"
                : "start_timer"
          });
        }

        if (snapshot?.paused) {
          return issueCommand({
            action: "RESUME",
            profileId: snapshot.profileId ?? profiles[0]?.id,
            remainingMs: snapshot.pausedRemainingMs
          });
        }

        return issueCommand({ action: "PAUSE_ALL" });
      }

      if (action === "stop") {
        if (activeNotification?.reason === "test_preview") {
          return window.standly.notificationAction({ action: "dismiss" });
        }
        return issueCommand({ action: "STOP" });
      }

      if (activeNotification?.reason === "test_preview") {
        return window.standly.notificationAction({ action: "dismiss" });
      }

      if (activeNotification) {
        return window.standly.notificationAction({ action: "skip_phase" });
      }

      return issueCommand({ action: "SKIP_PHASE" });
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableShortcutTarget(event.target)) {
        return;
      }

      const matchedAction = ([
        ["playPause", shortcutDraft.playPause],
        ["stop", shortcutDraft.stop],
        ["nextPhase", shortcutDraft.nextPhase]
      ] as const).find(([, shortcut]) => shortcut && matchesShortcut(event, shortcut))?.[0];

      if (!matchedAction) {
        return;
      }

      event.preventDefault();
      void runShortcutAction(matchedAction);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    activeNotification,
    bootstrap,
    profiles,
    shortcutCaptureField,
    shortcutDraft.enabled,
    shortcutDraft.nextPhase,
    shortcutDraft.playPause,
    shortcutDraft.stop,
    snapshot
  ]);

  const buildNotificationCopy = () => {
    const promptState = activeNotification?.state ?? snapshot?.currentState ?? "paused";
    const normalizedState = baseStateForPrompt(promptState);
    const minutes = notificationDuration;
    if (!activeNotification) return { title: t("notificationCenter"), body: t("noActiveAlert") };
    if (activeNotification.reason === "test_preview") return { title: t("notificationTestTitle"), body: t("notificationTestBody") };
    if (activeNotification.reason === "tracking_paused" || normalizedState === "paused") return { title: t("notificationTitlePaused"), body: t("notificationPausedMessage") };
    if (normalizedState === "standing") return { title: t("notificationTitlePhase"), body: t("notificationStandFor", { minutes }) };
    if (normalizedState === "moving") return { title: t("notificationTitlePhase"), body: t("notificationMoveFor", { minutes }) };
    return { title: activeNotification.reason === "manual_state" ? t("notificationTitleManual") : t("notificationTitlePhase"), body: t("notificationSitFor", { minutes }) };
  };

  const handleOverlayRange =
    (key: "opacity" | "width" | "height") => (event: FormEvent<HTMLInputElement> | ChangeEvent<HTMLInputElement>) => {
      const input = event.currentTarget;
      const raw = key === "opacity" ? Number(input.value) : Math.round(Number(input.value));
      updateOverlay({ [key]: raw });
    };

  const refreshBootstrap = async () => { const payload = await window.standly.bootstrap(); setBootstrap(payload); return payload; };
  const patchOverlayState = (patch: Record<string, unknown>) => {
    setBootstrap((current: Bootstrap | null) =>
      current
        ? {
            ...current,
            overlay: {
              ...current.overlay,
              ...patch
            }
          }
        : current
    );
  };
  const updateOverlay = (patch: Record<string, unknown>) => {
    patchOverlayState(patch);
    void window.standly.updateOverlay(patch).catch(() => {
      void refreshBootstrap();
      });
    };
  const setOverlayBoundsLive = (patch: Partial<Bootstrap["overlay"]>) => {
    patchOverlayState(patch);
    setViewport((current) => ({
      width: typeof patch.width === "number" ? patch.width : current.width,
      height: typeof patch.height === "number" ? patch.height : current.height
    }));
    overlayResizePendingRef.current = patch;
    if (overlayResizeFrameRef.current !== null) {
      return;
    }
    overlayResizeFrameRef.current = window.requestAnimationFrame(() => {
      overlayResizeFrameRef.current = null;
      const pending = overlayResizePendingRef.current;
      overlayResizePendingRef.current = null;
      if (!pending) {
        return;
      }
      void window.standly.setOverlayBounds(pending).catch(() => {
        void refreshBootstrap();
      });
    });
  };
  const updateNotificationSettings = (patch: Record<string, unknown>) => {
    setBootstrap((current: Bootstrap | null) =>
      current
        ? {
            ...current,
            notificationSettings: {
              ...current.notificationSettings,
              ...patch
            }
          }
        : current
    );
    void window.standly.updateNotificationSettings(patch).catch(() => {
      void refreshBootstrap();
    });
  };

  const updateLaunchSettings = (patch: Record<string, unknown>) => {
    setBootstrap((current: Bootstrap | null) =>
      current
        ? {
            ...current,
            launchSettings: {
              ...current.launchSettings,
              ...patch
            }
          }
        : current
    );
    void window.standly.updateLaunchSettings(patch).catch(() => {
      void refreshBootstrap();
    });
  };

  useEffect(() => {
    return () => {
      if (overlayResizeFrameRef.current !== null) {
        window.cancelAnimationFrame(overlayResizeFrameRef.current);
      }
    };
  }, []);

  const startOverlayResize = (edge: OverlayResizeEdge) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isOverlay || overlay?.locked) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    overlayResizeSessionRef.current = {
      edge,
      startPointerX: event.screenX,
      startPointerY: event.screenY,
      startX: window.screenX,
      startY: window.screenY,
      startWidth: window.innerWidth,
      startHeight: window.innerHeight
    };
  };

  useEffect(() => {
    if (!isOverlay) {
      return;
    }

    const minimumWidth = 220;
    const minimumHeight = 60;

    const handlePointerMove = (event: PointerEvent) => {
      const session = overlayResizeSessionRef.current;
      if (!session || overlay?.locked) {
        return;
      }

      const deltaX = event.screenX - session.startPointerX;
      const deltaY = event.screenY - session.startPointerY;
      const resizeEast = session.edge.includes("e");
      const resizeWest = session.edge.includes("w");
      const resizeSouth = session.edge.includes("s");
      const resizeNorth = session.edge.includes("n");
      const rawWidth = resizeEast ? session.startWidth + deltaX : resizeWest ? session.startWidth - deltaX : session.startWidth;
      const rawHeight = resizeSouth ? session.startHeight + deltaY : resizeNorth ? session.startHeight - deltaY : session.startHeight;
      const width = Math.max(minimumWidth, Math.round(rawWidth));
      const height = Math.max(minimumHeight, Math.round(rawHeight));
      const x = resizeWest ? Math.round(session.startX + session.startWidth - width) : session.startX;
      const y = resizeNorth ? Math.round(session.startY + session.startHeight - height) : session.startY;
      const nextBounds = { x, y, width, height };

      session.lastBounds = nextBounds;
      setOverlayBoundsLive(nextBounds);
    };

    const finishResize = () => {
      const session = overlayResizeSessionRef.current;
      overlayResizeSessionRef.current = null;
      if (!session?.lastBounds) {
        return;
      }
      if (overlayResizeFrameRef.current !== null) {
        window.cancelAnimationFrame(overlayResizeFrameRef.current);
        overlayResizeFrameRef.current = null;
      }
      overlayResizePendingRef.current = null;
      updateOverlay(session.lastBounds);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", finishResize);
    window.addEventListener("pointercancel", finishResize);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", finishResize);
      window.removeEventListener("pointercancel", finishResize);
    };
  }, [isOverlay, overlay?.locked]);

  const submitAuth = async () => {
    setAuthBusy(true); setAuthError(undefined);
    try {
      if (authMode === "register") await window.standly.register({ email: authForm.email, password: authForm.password, displayName: authForm.displayName });
      else await window.standly.login({ email: authForm.email, password: authForm.password });
      await refreshBootstrap();
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "auth_failed");
    } finally {
      setAuthBusy(false);
    }
  };

  const saveDisplayName = async () => {
    setAccountBusy(true); setAccountError(undefined); setAccountSaved(false);
    try { await window.standly.updateAccount({ displayName: displayNameDraft.trim() }); setAccountSaved(true); await refreshBootstrap(); }
    catch (error) { setAccountError(error instanceof Error ? error.message : "update_account_failed"); }
    finally { setAccountBusy(false); }
  };

  const savePassword = async () => {
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError("password_mismatch");
      setPasswordSaved(false);
      return;
    }
    if (passwordForm.newPassword.trim().length < 8) {
      setPasswordError("password_too_short");
      setPasswordSaved(false);
      return;
    }
    setPasswordBusy(true);
    setPasswordError(undefined);
    setPasswordSaved(false);
    try {
      await window.standly.updatePassword({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword
      });
      setPasswordForm({
        currentPassword: "",
        newPassword: "",
        confirmPassword: ""
      });
      setPasswordSaved(true);
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : "update_password_failed");
    } finally {
      setPasswordBusy(false);
    }
  };

  const saveCustomProfile = async () => {
    setCustomProfileBusy(true);
    setCustomProfileError(undefined);
    setCustomProfileSaved(false);
    try {
      await window.standly.createCustomProfile(customProfileForm);
      setCustomProfileSaved(true);
      setCustomProfileForm((current) => ({ ...current, name: "" }));
      await refreshBootstrap();
    } catch (error) {
      setCustomProfileError(error instanceof Error ? error.message : "create_custom_profile_failed");
    } finally {
      setCustomProfileBusy(false);
    }
  };

  const generateTelegramLinkCode = async () => {
    setTelegramBusy(true); setTelegramError(undefined); setTelegramNotice(undefined);
    try { const payload = await window.standly.createTelegramLinkCode(); setTelegramLinkCode(payload); setTelegramStatus(await window.standly.getTelegramStatus()); }
    catch (error) { setTelegramError(error instanceof Error ? error.message : "telegram_link_code_failed"); }
    finally { setTelegramBusy(false); }
  };

  const refreshTelegramStatus = async () => {
    setTelegramBusy(true); setTelegramError(undefined); setTelegramNotice(undefined);
    try { setTelegramStatus(await window.standly.getTelegramStatus()); }
    catch (error) { setTelegramError(error instanceof Error ? error.message : "telegram_status_failed"); }
    finally { setTelegramBusy(false); }
  };

  const unlinkTelegram = async () => {
    setTelegramBusy(true); setTelegramError(undefined); setTelegramNotice(undefined);
    try { await window.standly.unlinkTelegram(); setTelegramLinkCode(null); setTelegramStatus(await window.standly.getTelegramStatus()); }
    catch (error) { setTelegramError(error instanceof Error ? error.message : "telegram_unlink_failed"); }
    finally { setTelegramBusy(false); }
  };

  const sendTelegramTestMessage = async () => {
    setTelegramBusy(true); setTelegramError(undefined); setTelegramNotice(undefined);
    try {
      await window.standly.sendTelegramTestMessage();
      setTelegramNotice(t("telegramTestQueued"));
      setTelegramStatus(await window.standly.getTelegramStatus());
    }
    catch (error) { setTelegramError(error instanceof Error ? error.message : "telegram_test_message_failed"); }
    finally { setTelegramBusy(false); }
  };

  const runBackup = async (scope: "local" | "server", action: "export" | "import", mode?: "merge" | "replace") => {
    setBackupBusy(`${action}:${scope}:${mode ?? "none"}`); setBackupError(undefined);
    try {
      const result = action === "export" ? await window.standly.exportBackup(scope) : await window.standly.importBackup({ scope, mode: mode ?? "merge" });
      setBackupResult((result ?? null) as BackupResult | null);
      await refreshBootstrap();
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "backup_failed");
    } finally {
      setBackupBusy(undefined);
    }
  };

  if (!bootstrap || !snapshot || !summary || !server || !overlay || !notificationSettings) return <div className="p-6 text-sm font-bold text-slate-600">{t("loading")}</div>;

  const routeLabel = translateRoute(snapshot.currentRoute, t);
  const connectionTone = server.connected ? "move" : server.enabled ? "stand" : "pause";
  const sendDesktopCommand = (command: Record<string, unknown>) =>
    window.standly.sendCommand({
      ...command,
      issuedAt: new Date().toISOString()
    });
  const togglePauseResume = () =>
    pendingProfileStart
      ? sendDesktopCommand({
          action: "START",
          profileId: snapshot.profileId ?? profiles[0]?.id
        })
      : sendDesktopCommand({
          action: snapshot.paused ? "RESUME" : "PAUSE_ALL",
          profileId: snapshot.profileId ?? profiles[0]?.id,
          remainingMs: snapshot.pausedRemainingMs
        });
  const cycleNotificationRoute = () =>
    sendDesktopCommand({
      action: "ROUTE_NOTIFICATIONS",
      route:
        snapshot.currentRoute === "desktop"
          ? "both"
          : snapshot.currentRoute === "both"
            ? "telegram"
            : "desktop"
    });
  const liveNotificationCopy = effectiveNotification ? buildNotificationCopy() : undefined;
  const homePrimaryActionLabel = effectiveNotification
    ? effectiveNotification.reason === "tracking_paused" || snapshot.paused
      ? t("resumeTracking")
      : t("startTimer")
    : shouldShowStartTrackingAction
      ? t("startTracking")
      : snapshot.paused
      ? t("resumeTracking")
      : t("pauseAll");
  const runHomePrimaryAction = () => {
    if (effectiveNotification) {
      return window.standly.notificationAction({
        action:
          effectiveNotification.reason === "tracking_paused" || snapshot.paused
            ? "resume_tracking"
            : "start_timer"
      });
    }
    if (shouldShowStartTrackingAction) {
      setSelectedProfileIntentId(null);
      return sendDesktopCommand({
        action: "START",
        profileId: snapshot.profileId ?? profiles[0]?.id
      });
    }
    return togglePauseResume();
  };
  const currentClockLabel = new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone
  }).format(new Date(now));
  const selectedSectionLabel = desktopSections.find((section) => section.id === desktopSection)?.label ?? t("summaryToday");
  const selectedSectionDescription =
    desktopSection === "home"
      ? t("desktopHeroSubtitle")
      : desktopSection === "profiles"
        ? activeProfile?.summary ?? t("customProfileBuilderDescription")
        : desktopSection === "controls"
          ? t("notificationPanelDescription")
          : desktopSection === "evidence"
            ? t("scientificEvidenceDescription")
            : desktopSection === "sync"
              ? t("serverConnectionDescription")
              : desktopSection === "account"
                ? bootstrap.auth.authenticated
                  ? t("signedInAs", { displayName: bootstrap.auth.user?.displayName ?? "-" })
                  : t("authRequired")
                : t("backupDescription");

  if (isOverlay) {
    const overlayPreviewMode = Boolean(previewNotification);
    const overlayPauseTogglePaused = snapshot.paused || effectiveNotification?.reason === "tracking_paused";
    const overlayCanAdvance =
      !overlayPreviewMode && effectiveNotification?.reason === "phase_transition" && !overlayPauseTogglePaused;
    const overlayTimerEndsAt = effectiveNotification?.reason === "phase_transition" ? undefined : snapshot.timerEndsAt;
    const overlayTimerFallbackMs =
      effectiveNotification?.reason === "phase_transition"
        ? (notificationDuration || nextPhase?.durationMinutes || activePhase?.durationMinutes || 0) * 60_000
        : snapshot.paused
          ? snapshot.pausedRemainingMs ?? effectiveNotification?.pausedRemainingMs ?? 0
          : 0;
    const runOverlayPrimaryAction = () =>
      overlayPreviewMode
        ? window.standly.notificationAction({ action: "dismiss" })
        : overlayCanAdvance
        ? window.standly.notificationAction({ action: "start_timer" })
        : window.standly.sendCommand({ action: "SKIP_PHASE", issuedAt: new Date().toISOString() });
    const runOverlayPauseToggleAction = () =>
      overlayPreviewMode
        ? window.standly.notificationAction({ action: "dismiss" })
        : overlayPauseTogglePaused
        ? window.standly.notificationAction({ action: "resume_tracking" })
        : window.standly.notificationAction({ action: "pause_all" });

    return (
      <div className="standly-overlay-shell relative h-full w-full p-1.5">
        {!overlay.locked ? <div className="standly-overlay-resize-frame" aria-hidden="true" /> : null}
        {!overlay.locked
          ? overlayResizeHandles.map((handle) => (
              <div
                key={handle.edge}
                aria-hidden="true"
                className={handle.className}
                style={{ WebkitAppRegion: "no-drag" } as CSSProperties}
                onPointerDown={startOverlayResize(handle.edge)}
              />
            ))
          : null}
        <div className="h-full w-full" style={{ WebkitAppRegion: overlay.locked ? "no-drag" : "drag" } as CSSProperties}>
          <OverlayPill
            title={overlayTitle}
            timer={formatTimer(overlayTimerEndsAt, overlayTimerFallbackMs, now)}
            subtitle={overlaySubtitle}
            compact={overlayCompact}
            opacity={overlay.opacity}
            scale={overlayScale}
            brand={
              <div style={{ width: overlayBrandSize, height: overlayBrandSize }} className="flex items-center justify-center">
                <StandlyMark className="h-full w-full" />
              </div>
            }
            onMainClick={overlayCanAdvance || overlayPreviewMode ? () => runOverlayPrimaryAction() : undefined}
            mainActionLabel={overlayPreviewMode ? t("notificationDismiss") : overlayCanAdvance ? t("startTimer") : undefined}
            actions={
              <>
                <button
                  type="button"
                  title={overlayPreviewMode ? t("notificationDismiss") : overlayCanAdvance ? t("startTimer") : t("skipPhase")}
                  aria-label={overlayPreviewMode ? t("notificationDismiss") : overlayCanAdvance ? t("startTimer") : t("skipPhase")}
                  className={`inline-flex items-center justify-center rounded-full transition ${
                    overlayPreviewMode || overlayCanAdvance ? "bg-emerald-500 text-white hover:bg-emerald-600" : "bg-slate-800 text-slate-100 hover:bg-slate-700"
                  }`}
                  style={{
                    WebkitAppRegion: "no-drag",
                    width: `${overlayActionSize}px`,
                    height: `${overlayActionSize}px`
                  } as CSSProperties}
                  onClick={() => runOverlayPrimaryAction()}
                >
                  {overlayPreviewMode || overlayCanAdvance ? (
                    <svg viewBox="0 0 20 20" aria-hidden="true" style={{ width: `${overlayActionIconSize}px`, height: `${overlayActionIconSize}px` }}>
                      {overlayPreviewMode ? <path d="M5 11h10V9H5z" fill="currentColor" /> : <path d="M7 5.5v9l7-4.5z" fill="currentColor" />}
                    </svg>
                  ) : (
                    <svg viewBox="0 0 20 20" aria-hidden="true" style={{ width: `${overlayActionIconSize}px`, height: `${overlayActionIconSize}px` }}>
                      <path d="M5 4v12m2-6 8-6v12z" fill="currentColor" />
                    </svg>
                  )}
                </button>
                <button
                  type="button"
                  title={overlayPreviewMode ? t("notificationDismiss") : overlayPauseTogglePaused ? t("resumeTracking") : t("pauseAll")}
                  aria-label={overlayPreviewMode ? t("notificationDismiss") : overlayPauseTogglePaused ? t("resumeTracking") : t("pauseAll")}
                  className={`inline-flex items-center justify-center rounded-full text-white transition ${
                    overlayPreviewMode || overlayPauseTogglePaused ? "bg-emerald-500 hover:bg-emerald-600" : "bg-rose-500 hover:bg-rose-600"
                  }`}
                  style={{
                    WebkitAppRegion: "no-drag",
                    width: `${overlayActionSize}px`,
                    height: `${overlayActionSize}px`
                  } as CSSProperties}
                  onClick={() => runOverlayPauseToggleAction()}
                >
                  {overlayPreviewMode || overlayPauseTogglePaused ? (
                    <svg viewBox="0 0 20 20" aria-hidden="true" style={{ width: `${overlayActionIconSize}px`, height: `${overlayActionIconSize}px` }}>
                      {overlayPreviewMode ? <path d="M5 11h10V9H5z" fill="currentColor" /> : <path d="M7 5.5v9l7-4.5z" fill="currentColor" />}
                    </svg>
                  ) : (
                    <svg viewBox="0 0 20 20" aria-hidden="true" style={{ width: `${overlayActionIconSize}px`, height: `${overlayActionIconSize}px` }}>
                      <path d="M6 4h3v12H6zm5 0h3v12h-3z" fill="currentColor" />
                    </svg>
                  )}
                </button>
                <button
                  type="button"
                  title={t("stopTracking")}
                  aria-label={t("stopTracking")}
                  className="inline-flex items-center justify-center rounded-full bg-slate-800 text-slate-100 transition hover:bg-slate-700"
                  style={{
                    WebkitAppRegion: "no-drag",
                    width: `${overlayActionSize}px`,
                    height: `${overlayActionSize}px`
                  } as CSSProperties}
                  onClick={() =>
                    overlayPreviewMode
                      ? window.standly.notificationAction({ action: "dismiss" })
                      : window.standly.notificationAction({ action: "stop_tracking" })
                  }
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true" style={{ width: `${overlayActionIconSize}px`, height: `${overlayActionIconSize}px` }}>
                    <path d="M6 6h8v8H6z" fill="currentColor" />
                  </svg>
                </button>
              </>
            }
          />
        </div>
      </div>
    );
  }

  if (isNotification) {
    const notificationCopy = buildNotificationCopy();
    const isPreviewAlert = activeNotification?.reason === "test_preview";
    const notificationPrimaryLabel =
      isPreviewAlert ? t("notificationDismiss") : activeNotification?.reason === "tracking_paused" || snapshot.paused ? t("resumeTracking") : t("startTimer");
    const notificationPrimaryAction =
      isPreviewAlert ? "dismiss" : activeNotification?.reason === "tracking_paused" || snapshot.paused ? "resume_tracking" : "start_timer";
    return (
      <div className="standly-notification-shell p-1.5">
        <div className="standly-notification-card flex h-[calc(100vh-12px)] flex-col justify-between">
          <div className="space-y-2.5">
            <div className="flex items-start gap-3" style={{ WebkitAppRegion: notificationSettings.locked ? "no-drag" : "drag" } as CSSProperties}>
              <NotificationGlyph state={activeNotification?.state ?? snapshot.currentState} />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <StandlyMark className="h-7 w-7 shrink-0" />
                    <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-1 text-[9px] font-black uppercase tracking-[0.2em] text-emerald-700">{t("notificationCenter")}</span>
                  </div>
                  <div className="flex items-center gap-1.5" style={{ WebkitAppRegion: "no-drag" } as CSSProperties}>
                    <span className="rounded-full bg-slate-900 px-2.5 py-1 text-[11px] font-black text-white">{notificationTimerLabel}</span>
                    <button
                      type="button"
                      title={notificationSettings.locked ? t("notificationUnlockPosition") : t("notificationLockPosition")}
                      aria-label={notificationSettings.locked ? t("notificationUnlockPosition") : t("notificationLockPosition")}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white text-slate-700 shadow-sm transition hover:bg-slate-100"
                      onClick={() => updateNotificationSettings({ locked: !notificationSettings.locked })}
                    >
                      {notificationSettings.locked ? (
                        <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4">
                          <path d="M6.5 9V7a3.5 3.5 0 1 1 7 0v1h.5A1.5 1.5 0 0 1 15.5 9.5v6A1.5 1.5 0 0 1 14 17H6A1.5 1.5 0 0 1 4.5 15.5v-6A1.5 1.5 0 0 1 6 8h.5zm1.5-1h4V7a2 2 0 1 0-4 0z" fill="currentColor" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4">
                          <path d="M6.5 9V7a3.5 3.5 0 1 1 7 0h-1.5a2 2 0 1 0-4 0v1H14A1.5 1.5 0 0 1 15.5 9.5v6A1.5 1.5 0 0 1 14 17H6A1.5 1.5 0 0 1 4.5 15.5v-6A1.5 1.5 0 0 1 6 8h.5z" fill="currentColor" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-black leading-5 tracking-tight text-slate-900">{notificationCopy.title}</h2>
                  <p className="text-[11px] font-bold leading-4 text-slate-600">{notificationCopy.body}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={toneByState(activeNotification?.state ?? snapshot.currentState)}>{translateState(activeNotification?.state ?? snapshot.currentState, t)}</StatusBadge>
                </div>
              </div>
            </div>
            <div className={`gap-2 ${isPreviewAlert ? "grid grid-cols-1" : "grid grid-cols-4"}`} style={{ WebkitAppRegion: "no-drag" } as CSSProperties}>
              <button
                type="button"
                title={notificationPrimaryLabel}
                aria-label={notificationPrimaryLabel}
                className="flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-[18px] bg-emerald-500 px-2 py-2.5 text-center text-white shadow-[0_12px_26px_rgba(16,185,129,0.26)] transition hover:bg-emerald-600"
                onClick={() => window.standly.notificationAction({ action: notificationPrimaryAction })}
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/18">
                  <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4">
                    <path d="M7 5.5v9l7-4.5z" fill="currentColor" />
                  </svg>
                </span>
                <span className="min-w-0 text-[10px] font-black leading-3">{notificationPrimaryLabel}</span>
              </button>
              {isPreviewAlert ? null : (
                <>
              <button
                type="button"
                title={t("remindInMinutes", { minutes: notificationSettings.shortSnoozeMinutes })}
                aria-label={t("remindInMinutes", { minutes: notificationSettings.shortSnoozeMinutes })}
                className="flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-[18px] bg-white px-2 py-2.5 text-center text-slate-700 shadow-[0_10px_22px_rgba(148,163,184,0.2)] transition hover:bg-slate-50"
                onClick={() => window.standly.notificationAction({ action: "snooze_short" })}
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100">
                  <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4">
                    <path d="M10 4a6 6 0 1 0 6 6 6 6 0 0 0-6-6Zm0 2a4 4 0 1 1-4 4 4 4 0 0 1 4-4Zm-.75 1.5h1.5v3.05l2.15 1.3-.75 1.24-2.9-1.74Z" fill="currentColor" />
                  </svg>
                </span>
                <span className="min-w-0 text-[10px] font-black leading-3">{t("remindInMinutes", { minutes: notificationSettings.shortSnoozeMinutes })}</span>
              </button>
              <button
                type="button"
                title={t("skipPhase")}
                aria-label={t("skipPhase")}
                className="flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-[18px] bg-slate-900 px-2 py-2.5 text-center text-white shadow-[0_12px_26px_rgba(15,23,42,0.24)] transition hover:bg-slate-800"
                onClick={() => window.standly.notificationAction({ action: "skip_phase" })}
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/12">
                  <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4">
                    <path d="M5 4v12m2-6 8-6v12z" fill="currentColor" />
                  </svg>
                </span>
                <span className="min-w-0 text-[10px] font-black leading-3">{t("skipPhase")}</span>
              </button>
              <button
                type="button"
                title={notificationExpanded ? t("lessActions") : t("moreActions")}
                aria-label={notificationExpanded ? t("lessActions") : t("moreActions")}
                className="flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-[18px] bg-white px-2 py-2.5 text-center text-slate-700 shadow-[0_10px_22px_rgba(148,163,184,0.2)] transition hover:bg-slate-50"
                onClick={() => setNotificationExpanded((current) => !current)}
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100">
                  {notificationExpanded ? (
                    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4">
                      <path d="M5 11h10V9H5z" fill="currentColor" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4">
                      <path d="M4 10a1.25 1.25 0 1 1 2.5 0A1.25 1.25 0 0 1 4 10Zm4.75 0a1.25 1.25 0 1 1 2.5 0 1.25 1.25 0 0 1-2.5 0ZM13.5 10a1.25 1.25 0 1 1 2.5 0 1.25 1.25 0 0 1-2.5 0Z" fill="currentColor" />
                    </svg>
                  )}
                </span>
                <span className="min-w-0 text-[10px] font-black leading-3">{notificationExpanded ? t("lessActions") : t("moreActions")}</span>
              </button>
                </>
              )}
            </div>
          </div>
          {notificationExpanded && !isPreviewAlert ? (
            <div className="standly-scroll-hidden mt-2 grid max-h-[176px] gap-2 overflow-y-auto pr-1" style={{ WebkitAppRegion: "no-drag" } as CSSProperties}>
              {showNotificationPhaseChip ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-black text-slate-500 shadow-sm">{notificationPhaseLabel}</span>
                </div>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="min-h-[56px] rounded-[20px] bg-white px-3 py-3 text-left text-[11px] font-black leading-4 text-slate-700 shadow-[0_10px_22px_rgba(148,163,184,0.18)] transition hover:bg-slate-50"
                  onClick={() => window.standly.notificationAction({ action: "snooze_long" })}
                >
                  {t("remindInMinutes", { minutes: notificationSettings.longSnoozeMinutes })}
                </button>
                <button
                  type="button"
                  className="min-h-[56px] rounded-[20px] bg-white px-3 py-3 text-left text-[11px] font-black leading-4 text-slate-700 shadow-[0_10px_22px_rgba(148,163,184,0.18)] transition hover:bg-slate-50"
                  onClick={() => window.standly.notificationAction({ action: "route_phone" })}
                >
                  {t("sendToPhone")}
                </button>
                <button
                  type="button"
                  className="col-span-2 min-h-[56px] rounded-[20px] bg-rose-500 px-3 py-3 text-left text-[11px] font-black leading-4 text-white shadow-[0_12px_26px_rgba(244,63,94,0.24)] transition hover:bg-rose-600"
                  onClick={() => window.standly.notificationAction({ action: "pause_all" })}
                >
                  {t("pauseAll")}
                </button>
                <button
                  type="button"
                  className="col-span-2 min-h-[56px] rounded-[20px] bg-slate-900 px-3 py-3 text-left text-[11px] font-black leading-4 text-white shadow-[0_12px_26px_rgba(15,23,42,0.24)] transition hover:bg-slate-800"
                  onClick={() => window.standly.notificationAction({ action: "stop_tracking" })}
                >
                  {t("stopTracking")}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="min-h-[52px] rounded-[20px] bg-white px-3 py-3 text-left text-[10px] font-black leading-4 text-slate-700 shadow-[0_10px_22px_rgba(148,163,184,0.18)] transition hover:bg-slate-50"
                  onClick={() => window.standly.notificationAction({ action: "manual_state", manualState: "manual_sit_indefinite" })}
                >
                  {translateState("manual_sit_indefinite", t)}
                </button>
                <button
                  type="button"
                  className="min-h-[52px] rounded-[20px] bg-white px-3 py-3 text-left text-[10px] font-black leading-4 text-slate-700 shadow-[0_10px_22px_rgba(148,163,184,0.18)] transition hover:bg-slate-50"
                  onClick={() => window.standly.notificationAction({ action: "manual_state", manualState: "manual_stand_indefinite" })}
                >
                  {translateState("manual_stand_indefinite", t)}
                </button>
                <button
                  type="button"
                  className="col-span-2 min-h-[52px] rounded-[20px] bg-white px-3 py-3 text-left text-[10px] font-black leading-4 text-slate-700 shadow-[0_10px_22px_rgba(148,163,184,0.18)] transition hover:bg-slate-50"
                  onClick={() => window.standly.notificationAction({ action: "manual_state", manualState: "manual_move_indefinite" })}
                >
                  {translateState("manual_move_indefinite", t)}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <AppShell title={t("desktopHeroTitle")} subtitle={selectedSectionDescription} actions={<HeroAction onPress={() => runHomePrimaryAction()}>{homePrimaryActionLabel}</HeroAction>}>
      <Panel className="p-4 sm:p-5">
        <div className="space-y-4">
          <div className="space-y-1">
            <div className="text-xs font-black uppercase tracking-[0.24em] text-emerald-700">{selectedSectionLabel}</div>
            <p className="m-0 text-sm font-bold text-slate-500">{selectedSectionDescription}</p>
          </div>
          <div
            className="grid w-full gap-2 lg:max-w-5xl"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}
          >
            {desktopSections.map((section) => (
              <ActionButton
                key={section.id}
                variant={desktopSection === section.id ? "primary" : "ghost"}
                className="w-full justify-center px-3 py-2 text-xs sm:text-sm"
                onClick={() => setDesktopSection(section.id)}
              >
                {section.label}
              </ActionButton>
            ))}
          </div>
        </div>
      </Panel>

      {desktopSection === "home" ? (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-7">
        <MetricCard label={t("currentState")} value={<StatusBadge tone={toneByState(snapshot.currentState)}>{localizedState}</StatusBadge>} hint={currentProfileHint} />
        <MetricCard label={t("visibleTimer")} value={formatTimer(snapshot.timerEndsAt, snapshot.pausedRemainingMs, now)} hint={timerHint} />
        <MetricCard label={t("cyclesToday")} value={summary.cyclesCompleted} hint={cyclesHint} />
        <MetricCard label={t("sittingToday")} value={`${summary.sittingMinutes} min`} hint={describeActiveShare(summary.sittingMinutes)} />
        <MetricCard label={t("standingToday")} value={`${summary.standingMinutes} min`} hint={describeActiveShare(summary.standingMinutes)} />
        <MetricCard label={t("movingToday")} value={`${summary.movingMinutes} min`} hint={describeActiveShare(summary.movingMinutes)} />
        <MetricCard label={t("serverConnection")} value={<StatusBadge tone={connectionTone}>{server.connected ? t("connected") : server.enabled ? t("disconnected") : t("routeNone")}</StatusBadge>} hint={`${t("lastSync")}: ${server.lastSyncAt ? formatTime(server.lastSyncAt, locale, timeZone) : t("lastSyncNever")}`} />
          </div>
        </>
      ) : null}

      {desktopSection === "profiles" || desktopSection === "controls" ? (
        <div className="grid gap-6 xl:grid-cols-1">
        {desktopSection === "profiles" ? (
        <Panel>
          <SectionHeading
            eyebrow={t("profiles")}
            title={activeProfile?.name ?? t("profiles")}
            description={activeProfile?.summary}
            actions={
              <div className="grid w-full gap-3 md:grid-cols-[minmax(0,180px)_minmax(0,1fr)] lg:max-w-[620px]">
                <Field label={t("language")} className="min-w-0">
                  <SelectInput value={locale} onChange={(event) => window.standly.setLanguage(event.target.value)}>
                    {supportedLocales.map((item) => <option key={item} value={item}>{localeLabels[item]}</option>)}
                  </SelectInput>
                </Field>
                <Field label={t("timeZone")} className="min-w-0">
                  <SelectInput
                    className="max-w-full"
                    value={timeZoneDraft}
                    onChange={(event) => void commitTimeZone(event.target.value)}
                  >
                    {availableTimeZones.map((item) => <option key={item} value={item}>{item}</option>)}
                  </SelectInput>
                </Field>
              </div>
            }
          />
          <div className="mt-5 grid gap-3">
            {localizedProfiles.map((profile: Profile) => {
              const isActive = profile.id === snapshot.profileId;
              const showStartInline = isActive && shouldShowStartTrackingAction;
              const selectedProfileActionLabel = showStartInline
                ? t("startTracking")
                : snapshot.paused
                  ? t("resumeTracking")
                  : t("pauseAll");
              return (
                <div key={profile.id} className={`rounded-[28px] border transition ${isActive ? "border-emerald-300 bg-emerald-50/90 shadow-soft" : "border-white/80 bg-white/80 hover:border-emerald-200 hover:bg-white"}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProfileIntentId(profile.id);
                        window.standly.sendCommand({ action: "SWITCH_PROFILE", profileId: profile.id, issuedAt: new Date().toISOString() });
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="space-y-2">
                        <div className="text-lg font-black text-slate-900">{profile.name}</div>
                        <p className="text-sm font-bold leading-6 text-slate-500">{profile.summary}</p>
                      </div>
                    </button>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <StatusBadge tone={profile.kind === "scientific" ? "stand" : "pause"}>{profile.kind === "scientific" ? t("profileScientific") : t("profileCustom")}</StatusBadge>
                      {isActive ? <StatusBadge tone={showStartInline ? "pause" : "move"}>{showStartInline ? t("profileSelected") : t("profileActive")}</StatusBadge> : null}
                      {isActive ? (
                        <ActionButton
                          className="px-4 py-2 text-xs shadow-none"
                          onClick={() => void runHomePrimaryAction()}
                        >
                          {selectedProfileActionLabel}
                        </ActionButton>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-6 rounded-[28px] border border-emerald-100 bg-white/85 p-5 shadow-soft">
            <SectionHeading
              eyebrow={t("customProfileBuilderEyebrow")}
              title={t("customProfileBuilderTitle")}
              description={t("customProfileBuilderDescription")}
            />
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <Field label={t("customProfileNameLabel")} className="md:col-span-2">
                <input
                  type="text"
                  value={customProfileForm.name}
                  onChange={(event) => setCustomProfileForm((current) => ({ ...current, name: event.target.value }))}
                  placeholder={t("customProfileNamePlaceholder")}
                  className="w-full rounded-2xl border border-white/70 bg-white/95 px-4 py-3 text-sm font-black text-slate-800 shadow-[0_10px_22px_rgba(148,163,184,0.18)] outline-none transition focus:border-emerald-300 focus:ring-4 focus:ring-emerald-100"
                />
              </Field>
              <Field label={t("customProfileSittingLabel")} hint={t("customProfileZeroHint")}>
                <input
                  type="number"
                  min="0"
                  max="240"
                  value={customProfileForm.sittingMinutes}
                  onChange={(event) => setCustomProfileForm((current) => ({ ...current, sittingMinutes: Number(event.target.value || 0) }))}
                  className="w-full rounded-2xl border border-white/70 bg-white/95 px-4 py-3 text-sm font-black text-slate-800 shadow-[0_10px_22px_rgba(148,163,184,0.18)] outline-none transition focus:border-emerald-300 focus:ring-4 focus:ring-emerald-100"
                />
              </Field>
              <Field label={t("customProfileStandingLabel")} hint={t("customProfileZeroHint")}>
                <input
                  type="number"
                  min="0"
                  max="240"
                  value={customProfileForm.standingMinutes}
                  onChange={(event) => setCustomProfileForm((current) => ({ ...current, standingMinutes: Number(event.target.value || 0) }))}
                  className="w-full rounded-2xl border border-white/70 bg-white/95 px-4 py-3 text-sm font-black text-slate-800 shadow-[0_10px_22px_rgba(148,163,184,0.18)] outline-none transition focus:border-emerald-300 focus:ring-4 focus:ring-emerald-100"
                />
              </Field>
              <Field label={t("customProfileMovingLabel")} hint={t("customProfileZeroHint")}>
                <input
                  type="number"
                  min="0"
                  max="240"
                  value={customProfileForm.movingMinutes}
                  onChange={(event) => setCustomProfileForm((current) => ({ ...current, movingMinutes: Number(event.target.value || 0) }))}
                  className="w-full rounded-2xl border border-white/70 bg-white/95 px-4 py-3 text-sm font-black text-slate-800 shadow-[0_10px_22px_rgba(148,163,184,0.18)] outline-none transition focus:border-emerald-300 focus:ring-4 focus:ring-emerald-100"
                />
              </Field>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <ActionButton onClick={() => void saveCustomProfile()} disabled={customProfileBusy || !canCreateCustomProfile}>
                {customProfileBusy ? t("saving") : t("customProfileCreateButton")}
              </ActionButton>
            </div>
            {customProfileError ? (
              <NoticeCard title={t("customProfileErrorTitle")} tone="rose" className="mt-4">
                {translateIssue(customProfileError) ?? customProfileError}
              </NoticeCard>
            ) : null}
            {customProfileSaved ? (
              <NoticeCard title={t("customProfileSavedTitle")} tone="emerald" className="mt-4">
                {t("customProfileSavedBody")}
              </NoticeCard>
            ) : null}
          </div>
        </Panel>
        ) : null}

        {desktopSection === "controls" ? (
        <Panel>
          <SectionHeading eyebrow={t("quickActions")} title={t("quickActions")} description={activeStage?.description} />
          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <ActionButton onClick={() => window.standly.sendCommand({ action: "SNOOZE", snoozeMinutes: notificationSettings.shortSnoozeMinutes, issuedAt: new Date().toISOString() })}>{t("remindInMinutes", { minutes: notificationSettings.shortSnoozeMinutes })}</ActionButton>
            <ActionButton variant="secondary" onClick={() => window.standly.sendCommand({ action: "SKIP_PHASE", issuedAt: new Date().toISOString() })}>{t("skipPhase")}</ActionButton>
            <ActionButton variant="danger" onClick={() => window.standly.sendCommand({ action: "STOP", issuedAt: new Date().toISOString() })}>{t("stopTracking")}</ActionButton>
            <ActionButton variant="ghost" onClick={() => window.standly.sendCommand({ action: "SET_MANUAL_STATE", manualState: "manual_sit_indefinite", issuedAt: new Date().toISOString() })}>{translateState("manual_sit_indefinite", t)}</ActionButton>
            <ActionButton variant="ghost" onClick={() => window.standly.sendCommand({ action: "SET_MANUAL_STATE", manualState: "manual_stand_indefinite", issuedAt: new Date().toISOString() })}>{translateState("manual_stand_indefinite", t)}</ActionButton>
            <ActionButton variant="ghost" onClick={() => window.standly.sendCommand({ action: "SET_MANUAL_STATE", manualState: "manual_move_indefinite", issuedAt: new Date().toISOString() })}>{t("walkingIndefinitely")}</ActionButton>
            <ActionButton variant="ghost" onClick={() => window.standly.sendCommand({ action: "ROUTE_NOTIFICATIONS", route: snapshot.currentRoute === "desktop" ? "both" : snapshot.currentRoute === "both" ? "telegram" : "desktop", issuedAt: new Date().toISOString() })}>{t("notificationRoute")}: {routeLabel}</ActionButton>
          </div>

          <div className="mt-6 grid gap-4 rounded-[28px] border border-emerald-100 bg-white/80 p-4">
            <SectionHeading eyebrow={t("shortcutPanel")} title={t("shortcutPanel")} description={t("shortcutPanelDescription")} />
            <NoticeCard title={t("shortcutCaptureTitle")} tone="sky">
              {t("shortcutCaptureHint")}
            </NoticeCard>
            <div className="flex min-h-[20px] flex-wrap items-center gap-x-4 gap-y-1">
              {shortcutCaptureField ? (
                <p className="text-xs font-black text-emerald-700">
                  {t("shortcutCaptureCountdown", {
                    field: shortcutCaptureLabel,
                    seconds: shortcutCaptureSeconds
                  })}
                </p>
              ) : null}
              {shortcutDirty && !shortcutCaptureField && !shortcutSaved ? (
                <p className="text-xs font-black text-amber-700">{t("shortcutUnsaved")}</p>
              ) : null}
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <Field
                label={t("shortcutPlayPauseLabel")}
                hint={t("shortcutPlayPauseHint")}
                labelClassName="flex min-h-[2.75rem] items-end"
                hintClassName="min-h-[3.5rem]"
              >
                <input
                  readOnly
                  data-shortcut-capture="true"
                  value={formatShortcutDisplay(shortcutDraft.playPause)}
                  placeholder={t("shortcutPressCombo")}
                  onFocus={() => beginShortcutCapture("playPause")}
                  onClick={() => beginShortcutCapture("playPause")}
                  onKeyDown={(event) => {
                    const next = captureShortcut(event);
                    if (next === undefined) return;
                    setShortcutDraft((current) => ({ ...current, playPause: next }));
                    setShortcutCaptureField(null);
                    setShortcutCaptureUntil(null);
                    setShortcutDirty(true);
                    setShortcutSaved(false);
                    setShortcutError(undefined);
                  }}
                  className={`h-14 w-full rounded-2xl border bg-white/95 px-4 py-3 text-xs font-black text-slate-800 shadow-[0_10px_22px_rgba(148,163,184,0.18)] outline-none transition md:text-sm ${shortcutCaptureField === "playPause" ? "border-emerald-300 ring-4 ring-emerald-100" : shortcutDirty ? "border-amber-300 focus:border-amber-400 focus:ring-4 focus:ring-amber-100" : "border-white/70 focus:border-emerald-300 focus:ring-4 focus:ring-emerald-100"}`}
                />
              </Field>
              <Field
                label={t("shortcutStopLabel")}
                hint={t("shortcutStopHint")}
                labelClassName="flex min-h-[2.75rem] items-end"
                hintClassName="min-h-[3.5rem]"
              >
                <input
                  readOnly
                  data-shortcut-capture="true"
                  value={formatShortcutDisplay(shortcutDraft.stop)}
                  placeholder={t("shortcutPressCombo")}
                  onFocus={() => beginShortcutCapture("stop")}
                  onClick={() => beginShortcutCapture("stop")}
                  onKeyDown={(event) => {
                    const next = captureShortcut(event);
                    if (next === undefined) return;
                    setShortcutDraft((current) => ({ ...current, stop: next }));
                    setShortcutCaptureField(null);
                    setShortcutCaptureUntil(null);
                    setShortcutDirty(true);
                    setShortcutSaved(false);
                    setShortcutError(undefined);
                  }}
                  className={`h-14 w-full rounded-2xl border bg-white/95 px-4 py-3 text-xs font-black text-slate-800 shadow-[0_10px_22px_rgba(148,163,184,0.18)] outline-none transition md:text-sm ${shortcutCaptureField === "stop" ? "border-emerald-300 ring-4 ring-emerald-100" : shortcutDirty ? "border-amber-300 focus:border-amber-400 focus:ring-4 focus:ring-amber-100" : "border-white/70 focus:border-emerald-300 focus:ring-4 focus:ring-emerald-100"}`}
                />
              </Field>
              <Field
                label={t("shortcutNextPhaseLabel")}
                hint={t("shortcutNextPhaseHint")}
                labelClassName="flex min-h-[2.75rem] items-end"
                hintClassName="min-h-[3.5rem]"
              >
                <input
                  readOnly
                  data-shortcut-capture="true"
                  value={formatShortcutDisplay(shortcutDraft.nextPhase)}
                  placeholder={t("shortcutPressCombo")}
                  onFocus={() => beginShortcutCapture("nextPhase")}
                  onClick={() => beginShortcutCapture("nextPhase")}
                  onKeyDown={(event) => {
                    const next = captureShortcut(event);
                    if (next === undefined) return;
                    setShortcutDraft((current) => ({ ...current, nextPhase: next }));
                    setShortcutCaptureField(null);
                    setShortcutCaptureUntil(null);
                    setShortcutDirty(true);
                    setShortcutSaved(false);
                    setShortcutError(undefined);
                  }}
                  className={`h-14 w-full rounded-2xl border bg-white/95 px-4 py-3 text-xs font-black text-slate-800 shadow-[0_10px_22px_rgba(148,163,184,0.18)] outline-none transition md:text-sm ${shortcutCaptureField === "nextPhase" ? "border-emerald-300 ring-4 ring-emerald-100" : shortcutDirty ? "border-amber-300 focus:border-amber-400 focus:ring-4 focus:ring-amber-100" : "border-white/70 focus:border-emerald-300 focus:ring-4 focus:ring-emerald-100"}`}
                />
              </Field>
            </div>
            <div className="flex flex-wrap gap-3">
              <ActionButton
                variant={shortcutDraft.enabled ? "primary" : "ghost"}
                onClick={() => {
                  setShortcutDraft((current) => ({ ...current, enabled: !current.enabled }));
                  setShortcutDirty(true);
                  setShortcutSaved(false);
                  setShortcutError(undefined);
                }}
              >
                {shortcutDraft.enabled ? t("shortcutEnabled") : t("shortcutDisabled")}
              </ActionButton>
              <ActionButton onClick={() => void saveShortcuts(shortcutDraft)} disabled={shortcutBusy}>
                {shortcutBusy ? t("saving") : t("shortcutSave")}
              </ActionButton>
              <ActionButton
                variant="ghost"
                onClick={() => {
                  setShortcutDraft(defaultShortcutDraft);
                  setShortcutDirty(true);
                  setShortcutSaved(false);
                  setShortcutError(undefined);
                  void saveShortcuts(defaultShortcutDraft);
                }}
                disabled={shortcutBusy}
              >
                {t("shortcutResetDefaults")}
              </ActionButton>
            </div>
            {shortcutDraft.lastError ? <p className="text-sm font-black text-amber-700">{t("shortcutRegistrationWarning", { details: shortcutDraft.lastError })}</p> : null}
            {shortcutError ? <p className="text-sm font-black text-rose-600">{translateIssue(shortcutError) ?? shortcutError}</p> : null}
            {shortcutSaved ? <p className="text-sm font-black text-emerald-700">{t("shortcutSaved")}</p> : null}
          </div>

          <div className="mt-6 grid gap-4 rounded-[28px] border border-emerald-100 bg-white/80 p-4">
            <SectionHeading eyebrow={t("overlayPanel")} title={t("overlayPanel")} description={t("overlayPanelDescription")} />
            <div className="grid gap-4 md:grid-cols-[1fr_auto]">
              <Field label={t("overlayOpacity")}><input type="range" min="0.2" max="1" step="0.05" value={overlay.opacity} onInput={handleOverlayRange("opacity")} onChange={handleOverlayRange("opacity")} /></Field>
              <div className="rounded-[24px] border border-white/80 bg-slate-50/80 p-4 text-sm font-bold leading-6 text-slate-600">
                {overlay.locked ? t("overlayDragHintLocked") : t("overlayDragHintUnlocked")}
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <ActionButton variant="ghost" onClick={() => window.standly.toggleOverlay()}>{overlay.visible ? t("hideOverlay") : t("showOverlay")}</ActionButton>
              <ActionButton variant="secondary" onClick={() => window.standly.previewOverlay()}>{t("previewOverlay")}</ActionButton>
              <ActionButton variant={overlay.locked ? "secondary" : "primary"} onClick={() => updateOverlay({ locked: !overlay.locked })}>{overlay.locked ? t("overlayUnlockPosition") : t("overlayLockPosition")}</ActionButton>
            </div>
            <div className="flex flex-wrap gap-3 text-sm font-black text-slate-500">
              <span>{t("overlayOpacity")}: {Math.round(overlay.opacity * 100)}%</span>
              <span>{t("overlayWidth")}: {overlay.width}px</span>
              <span>{t("overlayHeight")}: {overlay.height}px</span>
              <span>{overlay.locked ? t("overlayLocked") : t("overlayUnlocked")}</span>
            </div>
          </div>

          <div className="mt-6 grid gap-4 rounded-[28px] border border-sky-100 bg-white/80 p-4">
            <SectionHeading eyebrow={t("notificationCenter")} title={t("notificationCenter")} description={t("notificationPanelDescription")} />
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-3 rounded-[24px] border border-white/80 bg-slate-50/80 p-4">
                <div className="text-xs font-black uppercase tracking-[0.2em] text-slate-500">{t("notificationSound")}</div>
                <ActionButton variant={notificationSettings.soundEnabled ? "primary" : "ghost"} onClick={() => updateNotificationSettings({ soundEnabled: !notificationSettings.soundEnabled })}>{notificationSettings.soundEnabled ? t("enable") : t("disable")}</ActionButton>
              </div>
              <div className="space-y-3 rounded-[24px] border border-white/80 bg-slate-50/80 p-4">
                <div className="text-xs font-black uppercase tracking-[0.2em] text-slate-500">{t("notificationFullscreen")}</div>
                <ActionButton variant={notificationSettings.visibleOnFullScreen ? "primary" : "ghost"} onClick={() => updateNotificationSettings({ visibleOnFullScreen: !notificationSettings.visibleOnFullScreen })}>{notificationSettings.visibleOnFullScreen ? t("enable") : t("disable")}</ActionButton>
              </div>
              <div className="space-y-3 rounded-[24px] border border-white/80 bg-slate-50/80 p-4 md:col-span-2">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs font-black uppercase tracking-[0.2em] text-slate-500">{t("notificationCustomSound")}</div>
                    <p className="m-0 break-all text-sm font-bold text-slate-700">{selectedSoundLabel}</p>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <ActionButton variant="ghost" onClick={() => void window.standly.chooseNotificationSound()}>{t("notificationChooseSound")}</ActionButton>
                    <ActionButton variant="secondary" onClick={() => void window.standly.testNotificationSound()}>{t("notificationTestSound")}</ActionButton>
                    <ActionButton variant="ghost" onClick={() => void window.standly.clearNotificationSound()}>{t("notificationUseDefaultSound")}</ActionButton>
                  </div>
                </div>
                <Field label={t("notificationCustomSound")}>
                  <SelectInput
                    value={notificationSettings.soundFilePath ? "__custom__" : notificationSettings.soundPresetId ?? "__default__"}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (value === "__default__") {
                        updateNotificationSettings({ soundPresetId: undefined, soundFilePath: undefined });
                        return;
                      }
                      if (value === "__custom__") {
                        void window.standly.chooseNotificationSound();
                        return;
                      }
                      updateNotificationSettings({ soundPresetId: value, soundFilePath: undefined });
                    }}
                  >
                    <option value="__default__">{t("notificationDefaultSound")}</option>
                    {builtInNotificationSounds.map((sound) => (
                      <option key={sound.id} value={sound.id}>{sound.label}</option>
                    ))}
                    {notificationSettings.soundFilePath ? <option value="__custom__">{selectedSoundLabel}</option> : null}
                  </SelectInput>
                </Field>
              </div>
              <Field label={t("notificationShortSnooze")}><input type="number" min="1" max="60" value={notificationSettings.shortSnoozeMinutes} onChange={(event) => updateNotificationSettings({ shortSnoozeMinutes: Number(event.target.value || 1) })} /></Field>
              <Field label={t("notificationLongSnooze")}><input type="number" min={notificationSettings.shortSnoozeMinutes} max="240" value={notificationSettings.longSnoozeMinutes} onChange={(event) => updateNotificationSettings({ longSnoozeMinutes: Number(event.target.value || 5) })} /></Field>
              <Field label={t("notificationVolume")}>
                <div className="space-y-3 rounded-[24px] border border-white/80 bg-white/90 p-4 shadow-[0_10px_22px_rgba(148,163,184,0.12)]">
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={Math.round(notificationSettings.volume * 100)}
                    onInput={(event) => updateNotificationSettings({ volume: Number((event.target as HTMLInputElement).value) / 100 })}
                    onChange={(event) => updateNotificationSettings({ volume: Number(event.target.value) / 100 })}
                  />
                  <div className="flex items-center justify-between gap-3 text-sm font-black text-slate-600">
                    <span>{t("notificationVolumeValue", { percent: Math.round(notificationSettings.volume * 100) })}</span>
                    <span className="text-xs uppercase tracking-[0.18em] text-slate-400">{t("notificationVolumeHint")}</span>
                  </div>
                </div>
              </Field>
              <p className="md:col-span-2 text-xs font-bold leading-5 text-slate-500">{t("notificationReminderHint")}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <ActionButton variant="secondary" onClick={() => window.standly.previewAlert()}>{t("previewAlert")}</ActionButton>
              <ActionButton variant={notificationSettings.locked ? "secondary" : "primary"} onClick={() => updateNotificationSettings({ locked: !notificationSettings.locked })}>{notificationSettings.locked ? t("notificationUnlockPosition") : t("notificationLockPosition")}</ActionButton>
            </div>
          </div>

          <div className="mt-6 grid gap-4 rounded-[28px] border border-yellow-100 bg-white/80 p-4">
            <SectionHeading eyebrow={t("launchSettings")} title={t("launchSettings")} description={t("launchSettingsDescription")} />
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-3 rounded-[24px] border border-white/80 bg-slate-50/80 p-4">
                <div className="text-xs font-black uppercase tracking-[0.2em] text-slate-500">{t("launchAtStartup")}</div>
                <ActionButton
                  variant={launchSettings?.launchAtStartup ? "primary" : "ghost"}
                  onClick={() => updateLaunchSettings({ launchAtStartup: !launchSettings?.launchAtStartup })}
                >
                  {launchSettings?.launchAtStartup ? t("enable") : t("disable")}
                </ActionButton>
              </div>
              <div className="space-y-3 rounded-[24px] border border-white/80 bg-slate-50/80 p-4">
                <div className="text-xs font-black uppercase tracking-[0.2em] text-slate-500">{t("launchWindowMode")}</div>
                <SelectInput
                  value={launchSettings?.openWindowOnStartup ? "window" : "background"}
                  onChange={(event) => updateLaunchSettings({ openWindowOnStartup: event.target.value === "window" })}
                >
                  <option value="window">{t("launchWindowModeOpen")}</option>
                  <option value="background">{t("launchWindowModeBackground")}</option>
                </SelectInput>
              </div>
            </div>
            <NoticeCard title={t("launchSettings")} tone="amber">
              {launchSettings?.launchAtStartup
                ? launchSettings.openWindowOnStartup
                  ? t("launchSummaryWindow")
                  : t("launchSummaryBackground")
                : t("launchSummaryDisabled")}
            </NoticeCard>
          </div>
        </Panel>
        ) : null}
      </div>
      ) : null}

      {desktopSection === "evidence" || desktopSection === "sync" ? (
        <div className="grid gap-6 xl:grid-cols-1">
        {desktopSection === "evidence" ? (
        <Panel>
          <SectionHeading eyebrow={t("scientificEvidence")} title={t("scientificEvidence")} description={t("scientificEvidenceDescription")} />
          {evidenceProfile ? (
            <div className="mt-5 space-y-4">
              <NoticeCard title={t("papersForProfile", { profile: evidenceProfile.name })} tone="emerald">
                <div className="space-y-1">
                  <p className="m-0">{t("evidenceStrengthLabel")}: {evidenceProfile.evidenceStrength === "moderate" ? t("evidenceModerate") : t("evidenceOrientative")}</p>
                  <p className="m-0">{t("sourceKindLabel")}: {evidenceProfile.sourceKind === "source_exact" ? t("sourceExact") : t("sourceDerived")}</p>
                </div>
              </NoticeCard>
              {evidenceProfile.references.map((reference) => (
                <div key={reference.id} className="rounded-[28px] border border-white/80 bg-white/85 p-5 shadow-soft">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-2">
                      <h3 className="m-0 text-lg font-black text-slate-900">{reference.title}</h3>
                      <p className="m-0 text-sm font-bold text-slate-500">{reference.journal} / {reference.year}</p>
                    </div>
                    <ActionButton variant="ghost" onClick={() => window.standly.openExternal(reference.url)}>{t("openPaper")}</ActionButton>
                  </div>
                  <p className="mt-3 text-sm font-bold leading-6 text-slate-600">{reference.summary}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <StatusBadge tone="stand">{reference.sourceKind === "source_exact" ? t("sourceExact") : t("sourceDerived")}</StatusBadge>
                    <StatusBadge tone="move">{reference.strength === "moderate" ? t("evidenceModerate") : t("evidenceOrientative")}</StatusBadge>
                  </div>
                  <div className="mt-4 grid gap-2 text-sm font-bold text-slate-500">
                    {reference.doi ? <span>DOI: {reference.doi}</span> : null}
                    {reference.pmid ? <span>PMID: {reference.pmid}</span> : null}
                    <span>{t("reviewedAt")}: {formatDate(reference.reviewedAt, locale, timeZone)}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <NoticeCard title={t("scientificEvidence")} tone="amber" className="mt-5">{t("noScientificEvidence")}</NoticeCard>
          )}
        </Panel>
        ) : null}

        {desktopSection === "sync" ? (
        <Panel>
          <SectionHeading eyebrow={t("serverConnection")} title={t("serverConnection")} description={t("serverConnectionDescription")} />
          <div className="mt-5 grid gap-4">
            <Field label={t("serverUrl")}><input value={serverUrlDraft} onChange={(event) => setServerUrlDraft(event.target.value)} /></Field>
            <div className="flex flex-wrap gap-3">
              <ActionButton onClick={() => window.standly.setServerConfig({ enabled: true, baseUrl: serverUrlDraft })}>{t("saveConnection")}</ActionButton>
              <ActionButton variant="ghost" onClick={() => window.standly.syncNow()}>{t("syncNow")}</ActionButton>
              <ActionButton variant="secondary" onClick={() => window.standly.setServerConfig({ enabled: false })}>{t("disableServerConnection")}</ActionButton>
            </div>
            <NoticeCard title={t("serverConnection")} tone={server.connected ? "emerald" : server.enabled ? "amber" : "sky"}>
              <div className="space-y-1">
                <p className="m-0">{server.connected ? t("connected") : server.enabled ? t("disconnected") : t("localOnlyMode")}</p>
                <p className="m-0">{t("lastSync")}: {server.lastSyncAt ? formatTime(server.lastSyncAt, locale, timeZone) : t("lastSyncNever")}</p>
                {server.lastError ? <p className="m-0 text-rose-600">{translateIssue(server.lastError)}</p> : null}
              </div>
            </NoticeCard>
          </div>
        </Panel>
        ) : null}
      </div>
      ) : null}

      {desktopSection === "account" || desktopSection === "sync" ? (
        <div className="grid gap-6 xl:grid-cols-1">
        {desktopSection === "account" ? (
        <Panel>
          <SectionHeading eyebrow={t("authentication")} title={t("authentication")} description={bootstrap.auth.authenticated ? t("signedInAs", { displayName: bootstrap.auth.user?.displayName ?? "-" }) : t("authRequired")} actions={bootstrap.auth.authenticated ? <ActionButton variant="ghost" onClick={() => window.standly.logout()}>{t("signOut")}</ActionButton> : <div className="flex rounded-full bg-emerald-50 p-1"><ActionButton variant={authMode === "login" ? "primary" : "ghost"} className="px-3 py-2" onClick={() => setAuthMode("login")}>{t("signIn")}</ActionButton><ActionButton variant={authMode === "register" ? "primary" : "ghost"} className="px-3 py-2" onClick={() => setAuthMode("register")}>{t("createAccount")}</ActionButton></div>} />
          {!bootstrap.auth.authenticated ? (
            <div className="mt-5 grid gap-4 md:grid-cols-2">
              {authMode === "register" ? <Field label={t("displayName")}><input value={authForm.displayName} onChange={(event) => setAuthForm((current) => ({ ...current, displayName: event.target.value }))} /></Field> : null}
              <Field label={t("email")}><input value={authForm.email} onChange={(event) => setAuthForm((current) => ({ ...current, email: event.target.value }))} /></Field>
              <Field label={t("password")}><input type="password" value={authForm.password} onChange={(event) => setAuthForm((current) => ({ ...current, password: event.target.value }))} /></Field>
              <div className="flex items-end"><ActionButton onClick={() => submitAuth()} disabled={authBusy} className="w-full">{authMode === "register" ? t("createAccount") : t("signIn")}</ActionButton></div>
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <NoticeCard title={t("accountIdentity")} tone="sky">{t("accountIdentityDescription")}</NoticeCard>
              <div className="grid gap-4 md:grid-cols-[1fr_auto]">
                <Field label={t("displayName")}><input value={displayNameDraft} onChange={(event) => setDisplayNameDraft(event.target.value)} /></Field>
                <div className="flex items-end"><ActionButton onClick={() => saveDisplayName()} disabled={accountBusy || displayNameDraft.trim().length < 2}>{t("saveDisplayName")}</ActionButton></div>
              </div>
              <Field label={t("email")}>
                <input value={bootstrap.auth.user?.email ?? ""} readOnly />
              </Field>
              <NoticeCard title={t("accountSecurity")} tone="amber">{t("accountSecurityDescription")}</NoticeCard>
              <div className="grid gap-4 md:grid-cols-3">
                <Field label={t("currentPassword")}><input type="password" value={passwordForm.currentPassword} onChange={(event) => setPasswordForm((current) => ({ ...current, currentPassword: event.target.value }))} /></Field>
                <Field label={t("newPassword")}><input type="password" value={passwordForm.newPassword} onChange={(event) => setPasswordForm((current) => ({ ...current, newPassword: event.target.value }))} /></Field>
                <Field label={t("confirmPassword")}><input type="password" value={passwordForm.confirmPassword} onChange={(event) => setPasswordForm((current) => ({ ...current, confirmPassword: event.target.value }))} /></Field>
              </div>
              <div className="flex flex-wrap gap-3">
                <ActionButton onClick={() => savePassword()} disabled={passwordBusy || passwordForm.currentPassword.trim().length === 0 || passwordForm.newPassword.trim().length === 0 || passwordForm.confirmPassword.trim().length === 0}>
                  {t("changePassword")}
                </ActionButton>
              </div>
              {accountSaved ? <p className="m-0 text-sm font-black text-emerald-700">{t("displayNameSaved")}</p> : null}
              {passwordSaved ? <p className="m-0 text-sm font-black text-emerald-700">{t("passwordUpdated")}</p> : null}
            </div>
          )}
          {authError ? <p className="mt-4 text-sm font-black text-rose-600">{translateIssue(authError)}</p> : null}
          {accountError ? <p className="mt-4 text-sm font-black text-rose-600">{translateIssue(accountError)}</p> : null}
          {passwordError ? <p className="mt-4 text-sm font-black text-rose-600">{translateIssue(passwordError)}</p> : null}
        </Panel>
        ) : null}

        {desktopSection === "sync" ? (
        <Panel>
          <SectionHeading eyebrow={t("telegramConnection")} title={t("telegramConnection")} description={t("telegramPanelDescription")} />
          {!bootstrap.auth.authenticated || !server.enabled ? (
            <NoticeCard title={t("telegramConnection")} tone="amber" className="mt-5">{t("authRequired")}</NoticeCard>
          ) : (
            <div className="mt-5 space-y-4">
              <NoticeCard title={t("telegramConnection")} tone={telegramStatus?.enabled ? "emerald" : "sky"}>{telegramStatus?.enabled && telegramStatus.chatId ? t("telegramLinkedStatus", { chatId: telegramStatus.chatId }) : t("telegramNotLinked")}</NoticeCard>
              <div className="flex flex-wrap gap-3">
                <ActionButton onClick={() => generateTelegramLinkCode()} disabled={telegramBusy}>{t("generateTelegramCode")}</ActionButton>
                <ActionButton variant="ghost" onClick={() => refreshTelegramStatus()} disabled={telegramBusy}>{t("refreshTelegramStatus")}</ActionButton>
                {telegramStatus?.enabled ? <ActionButton variant="secondary" onClick={() => sendTelegramTestMessage()} disabled={telegramBusy}>{t("sendTelegramTestMessage")}</ActionButton> : null}
                {telegramStatus?.enabled ? <ActionButton variant="danger" onClick={() => unlinkTelegram()} disabled={telegramBusy}>{t("unlinkTelegram")}</ActionButton> : null}
              </div>
              {telegramLinkCode ? <NoticeCard title={t("telegramCode")} tone="sky"><div className="space-y-2"><p className="m-0 text-2xl font-black tracking-[0.24em] text-slate-900">{telegramLinkCode.code}</p><p className="m-0">{t("telegramLinkInstructions", { code: telegramLinkCode.code })}</p><p className="m-0 text-slate-500">{t("telegramExpiresAt", { time: formatTime(telegramLinkCode.expiresAt, locale, timeZone) })}</p></div></NoticeCard> : null}
              {telegramNotice ? <p className="text-sm font-black text-emerald-700">{telegramNotice}</p> : null}
              {telegramError ? <p className="text-sm font-black text-rose-600">{translateIssue(telegramError)}</p> : null}
            </div>
          )}
        </Panel>
        ) : null}
      </div>
      ) : null}

      {desktopSection === "home" ? (
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel>
          <SectionHeading eyebrow={t("summaryToday")} title={t("summaryToday")} description={t("stateSummary", { standing: summary.standingMinutes, moving: summary.movingMinutes, cycles: summary.cyclesCompleted })} />
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <NoticeCard title={t("notificationRoute")} tone="emerald">{routeLabel}</NoticeCard>
            <NoticeCard title={t("localTime")} tone="sky">{new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone }).format(new Date(now))}</NoticeCard>
            <NoticeCard title={t("cyclesToday")} tone="amber">{summary.cyclesCompleted} / {t("cyclesDefinitionShort")}</NoticeCard>
            <NoticeCard title={t("standingToday")} tone="amber">{summary.standingMinutes} min</NoticeCard>
            <NoticeCard title={t("movingToday")} tone="emerald">{summary.movingMinutes} min</NoticeCard>
          </div>
        </Panel>

        <Panel>
          <SectionHeading eyebrow={t("notificationCenter")} title={t("notificationCenter")} description={t("notificationPanelDescription")} />
          <div className="mt-5 space-y-4">
            <NoticeCard title={t("notificationCenter")} tone={effectiveNotification ? "emerald" : "sky"}>
              <div className="space-y-1">
                <p className="m-0">{effectiveNotification ? liveNotificationCopy?.title : t("notificationCenter")}</p>
                <p className="m-0">{effectiveNotification ? liveNotificationCopy?.body : t("noActiveAlert")}</p>
              </div>
            </NoticeCard>
            <div className="flex flex-wrap gap-3">
              <ActionButton onClick={() => runHomePrimaryAction()}>{homePrimaryActionLabel}</ActionButton>
              <ActionButton
                variant="ghost"
                disabled={!effectiveNotification}
                onClick={() => window.standly.notificationAction({ action: "snooze_short" })}
              >
                {t("remindInMinutes", { minutes: notificationSettings.shortSnoozeMinutes })}
              </ActionButton>
              <ActionButton
                variant="ghost"
                disabled={!effectiveNotification}
                onClick={() => window.standly.notificationAction({ action: "snooze_long" })}
              >
                {t("remindInMinutes", { minutes: notificationSettings.longSnoozeMinutes })}
              </ActionButton>
            </div>
          </div>
        </Panel>
      </div>
      ) : null}

      {desktopSection === "backups" ? (
      <Panel>
        <SectionHeading eyebrow={t("backupCenter")} title={t("backupCenter")} description={t("backupDescription")} />
        <div className="mt-5 grid gap-6 xl:grid-cols-2">
          <div className="space-y-4">
            <NoticeCard title={t("backupLocal")} tone="emerald">{t("backupLocalDescription")}</NoticeCard>
            <div className="flex flex-wrap gap-3">
              <ActionButton onClick={() => runBackup("local", "export")} disabled={Boolean(backupBusy)}>{t("exportLocalBackup")}</ActionButton>
              <ActionButton variant="ghost" onClick={() => runBackup("local", "import", "merge")} disabled={Boolean(backupBusy)}>{t("importLocalMerge")}</ActionButton>
              <ActionButton variant="secondary" onClick={() => runBackup("local", "import", "replace")} disabled={Boolean(backupBusy)}>{t("importLocalReplace")}</ActionButton>
            </div>
          </div>
          <div className="space-y-4">
            <NoticeCard title={t("backupServer")} tone={server.enabled && bootstrap.auth.authenticated ? "sky" : "amber"}>{server.enabled && bootstrap.auth.authenticated ? t("backupServerDescription") : t("backupNeedsServer")}</NoticeCard>
            <div className="flex flex-wrap gap-3">
              <ActionButton onClick={() => runBackup("server", "export")} disabled={Boolean(backupBusy) || !server.enabled || !bootstrap.auth.authenticated}>{t("exportServerBackup")}</ActionButton>
              <ActionButton variant="ghost" onClick={() => runBackup("server", "import", "merge")} disabled={Boolean(backupBusy) || !server.enabled || !bootstrap.auth.authenticated}>{t("importServerMerge")}</ActionButton>
              <ActionButton variant="secondary" onClick={() => runBackup("server", "import", "replace")} disabled={Boolean(backupBusy) || !server.enabled || !bootstrap.auth.authenticated}>{t("importServerReplace")}</ActionButton>
            </div>
          </div>
        </div>
        {backupResult?.ok ? <NoticeCard title={t("backupLastResult")} tone="emerald" className="mt-5"><div className="space-y-1"><p className="m-0">{backupResult.scope === "server" ? t("backupServer") : t("backupLocal")}{backupResult.mode ? ` | ${backupResult.mode === "merge" ? t("modeMerge") : t("modeReplace")}` : ""}</p>{backupResult.filePath ? <p className="m-0 break-all">{backupResult.filePath}</p> : null}{backupResult.summary ? <p className="m-0">{backupResult.summary.profileCount} profiles | {backupResult.summary.eventCount} events | {backupResult.summary.walletEntries} wallet</p> : null}{backupResult.warnings?.length ? <p className="m-0 text-amber-700">{backupResult.warnings.join(", ")}</p> : null}</div></NoticeCard> : null}
        {backupError ? <p className="mt-4 text-sm font-black text-rose-600">{translateIssue(backupError)}</p> : null}
      </Panel>
      ) : null}
    </AppShell>
  );
}
