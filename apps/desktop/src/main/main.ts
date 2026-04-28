import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, Tray, nativeImage, screen, shell } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { backupArchiveExtension, createBackupArchive, parseBackupArchive, summarizeBackupArchive } from "@standly/backup";
import {
  authResponseSchema,
  trackingCommandSchema,
  type AuthUser,
  type CustomProfile,
  type DiscoveryInfo,
  type NotificationRoute,
  type Profile,
  type TrackingCommand
} from "@standly/contracts";
import { applyTrackingCommand, type EngineSnapshot } from "@standly/domain";
import { createTranslator, defaultLocale, resolveLocale, resolveTimeZone, translateState } from "@standly/i18n";
import { io, type Socket } from "socket.io-client";
import { ulid } from "ulid";
import { LocalVault, type LaunchSettings, type NotificationSettings, type OverlaySettings, type ServerConfig, type ShortcutSettings } from "./local-vault";
import {
  buildNotificationSnapshotKey,
  shouldReopenReminderForSnapshot,
  type NotificationReminderState
} from "./notification-reminders";
import {
  buildManualNotificationModel,
  buildPhaseTransitionNotificationModel,
  buildTrackingPausedNotificationModel,
  reconcileNotificationModel,
  sameNotificationModel,
  type DesktopNotificationModel
} from "./notification-state";

let mainWindow: BrowserWindow | undefined;
let overlayWindow: BrowserWindow | undefined;
let notificationWindow: BrowserWindow | undefined;
let tray: Tray | undefined;
let vault: LocalVault;
let isQuitting = false;
let realtimeSocket: Socket | undefined;
let realtimeSocketUrl: string | undefined;
let realtimeSocketToken: string | undefined;
let realtimeSyncTimer: NodeJS.Timeout | undefined;
let phaseAdvanceTimer: NodeJS.Timeout | undefined;
let notificationReminderTimer: NodeJS.Timeout | undefined;
let activeNotification: DesktopNotificationState | undefined;
let pendingNotificationReminder: NotificationReminderState | undefined;
let suppressNotificationUntil = 0;
let reminderSuppressNotificationUntil = 0;
let notificationExpanded = false;
let lastTelegramPhaseAlertAttemptKey: string | undefined;
let overlayBoundsPersistTimer: NodeJS.Timeout | undefined;
let registeredShortcutAccelerators: string[] = [];
const windowsLocalAppData = process.env.LOCALAPPDATA;

if (process.platform === "win32" && windowsLocalAppData) {
  const sessionDataPath = path.join(windowsLocalAppData, "Standly", "session-data");
  app.setPath("sessionData", sessionDataPath);
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

const useDevServer = !app.isPackaged && process.env.STANDLY_USE_DEV_SERVER === "true";
const rendererUrl = useDevServer ? "http://127.0.0.1:5173" : undefined;
const rendererHtmlPath = path.join(__dirname, "../dist/index.html");
const syncIntervalMs = 30_000;
const liveStatsRefreshIntervalMs = 5_000;
const AUTH_REQUIRED_ERROR = "auth_required";
const SESSION_EXPIRED_ERROR = "session_expired";
const AUTO_START_ARG = "--standly-auto-start";
const BACKGROUND_STARTUP_ARG = "--standly-background-startup";
const DEFAULT_ALERT_SOUND_PRESET_ID = "chord";
const STANDLY_APP_ID = "com.standly.desktop";
const NOTIFICATION_WINDOW_WIDTH = 320;
const NOTIFICATION_WINDOW_HEIGHT_COLLAPSED = 272;
const NOTIFICATION_WINDOW_HEIGHT_EXPANDED = 370;
const STANDLY_LOGO_SVG = `
<svg width="96" height="96" viewBox="0 0 96 96" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="standly-shell" x1="14" x2="82" y1="10" y2="86" gradientUnits="userSpaceOnUse">
      <stop stop-color="#34D399" />
      <stop offset="0.56" stop-color="#A3E635" />
      <stop offset="1" stop-color="#FACC15" />
    </linearGradient>
    <linearGradient id="standly-path" x1="24" x2="68" y1="26" y2="70" gradientUnits="userSpaceOnUse">
      <stop stop-color="#ECFEFF" />
      <stop offset="0.38" stop-color="#A7F3D0" />
      <stop offset="0.72" stop-color="#FDE68A" />
      <stop offset="1" stop-color="#F8FAFC" />
    </linearGradient>
  </defs>
  <rect x="8" y="8" width="80" height="80" rx="28" fill="url(#standly-shell)" />
  <rect x="16" y="16" width="64" height="64" rx="22" fill="#091226" />
  <path d="M28 30H56C60.4183 30 64 33.5817 64 38V44" stroke="url(#standly-path)" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M64 48H44C39.5817 48 36 51.5817 36 56V58" stroke="#FDE68A" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M36 62C36 66.4183 39.5817 70 44 70H68" stroke="#A7F3D0" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
  <circle cx="28" cy="30" r="5" fill="#ECFEFF" />
  <circle cx="64" cy="48" r="5" fill="#FDE68A" />
  <circle cx="68" cy="70" r="5" fill="#A7F3D0" />
  <path d="M70 24L72.1 28.4L76.5 30.5L72.1 32.6L70 37L67.9 32.6L63.5 30.5L67.9 28.4L70 24Z" fill="#F8FAFC" />
</svg>
`;

if (process.platform === "win32") {
  app.setAppUserModelId(STANDLY_APP_ID);
}

if (!hasSingleInstanceLock) {
  app.quit();
}

interface ServerEndpoints {
  apiBaseUrl: string;
  wsUrl: string;
}

interface DesktopNotificationState {
  id: string;
  reason: "phase_transition" | "tracking_paused" | "manual_state" | "test_preview";
  state: EngineSnapshot["currentState"];
  route: NotificationRoute;
  createdAt: string;
  timerEndsAt?: string;
  pausedRemainingMs?: number;
  phaseLabel?: string;
  durationMinutes?: number;
  snapshotKey: string;
}

type BackupMode = "merge" | "replace";
type BackupScope = "local" | "server";
type CustomProfileDraft = {
  name: string;
  sittingMinutes: number;
  standingMinutes: number;
  movingMinutes: number;
};

const getRendererEntry = (route = "", baseUrl = rendererUrl ?? "") => {
  const normalized = route.startsWith("#") ? route : route ? `#${route}` : "";
  return `${baseUrl}${normalized}`;
};

const loadRendererWindow = async (window: BrowserWindow, route = "", name = "window") => {
  if (useDevServer && rendererUrl) {
    const entry = getRendererEntry(route, rendererUrl);
    try {
      await window.loadURL(entry);
      console.log(`[standly:${name}] loadURL ok`, entry);
      return;
    } catch (error) {
      console.error(`[standly:${name}] loadURL failed`, entry, error);
      throw error;
    }
  }

  const hash = route.startsWith("#") ? route.slice(1) : route;
  try {
    await window.loadFile(rendererHtmlPath, hash ? { hash } : undefined);
    console.log(`[standly:${name}] loadFile ok`, rendererHtmlPath, hash ? `#${hash}` : "");
  } catch (error) {
    console.error(`[standly:${name}] loadFile failed`, rendererHtmlPath, hash ? `#${hash}` : "", error);
    throw error;
  }
};

const createStandlyNativeIcon = (size = 96) => {
  const svg = STANDLY_LOGO_SVG.replace('width="96"', `width="${size}"`).replace('height="96"', `height="${size}"`);
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
};

const resolveDesktopIconAsset = (fileName: string) => {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "build-resources", fileName);
  }
  return path.join(__dirname, "../build-resources", fileName);
};

const getStandlyWindowIcon = (size = 128) => {
  const pngPath = resolveDesktopIconAsset("icon.png");
  if (existsSync(pngPath)) {
    const icon = nativeImage.createFromPath(pngPath);
    if (!icon.isEmpty()) {
      return icon.resize({ width: size, height: size });
    }
  }
  return createStandlyNativeIcon(size);
};

const getStandlyTrayIcon = () => {
  if (process.platform === "win32") {
    const icoPath = resolveDesktopIconAsset("icon.ico");
    if (existsSync(icoPath)) {
      return icoPath;
    }
  }

  const pngPath = resolveDesktopIconAsset("icon.png");
  if (existsSync(pngPath)) {
    const icon = nativeImage.createFromPath(pngPath);
    if (!icon.isEmpty()) {
      return icon.resize({ width: 20, height: 20 });
    }
  }

  return createStandlyNativeIcon(20);
};

const attachWindowDiagnostics = (window: BrowserWindow, name: string) => {
  window.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedUrl) => {
    console.error(`[standly:${name}] did-fail-load`, { errorCode, errorDescription, validatedUrl });
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    console.error(`[standly:${name}] render-process-gone`, details);
  });
  window.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    console.log(`[standly:${name}] console[${level}] ${sourceId}:${line} ${message}`);
  });
};

const getTranslate = () => createTranslator(vault?.getLanguage?.() ?? defaultLocale);

const composeState = () => ({
  ...vault.bootstrap(),
  notification: activeNotification ?? null
});

const routeIncludesDesktop = (route: NotificationRoute) => route === "desktop" || route === "both";
const routeRequiresServer = (route: NotificationRoute) => route === "telegram" || route === "both";

const addMinutesToNow = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

const resolveOverlayPlacement = (settings: OverlaySettings) => {
  const workArea = screen.getPrimaryDisplay().workArea;
  const width = Math.max(220, Math.min(settings.width, workArea.width));
  const height = Math.max(60, Math.min(settings.height, workArea.height));
  const defaultX = workArea.x + Math.max(16, workArea.width - width - 28);
  const defaultY = workArea.y + 28;
  const maxX = workArea.x + Math.max(0, workArea.width - width);
  const maxY = workArea.y + Math.max(0, workArea.height - height);
  const hasStoredPosition = typeof settings.x === "number" && typeof settings.y === "number";

  return {
    width,
    height,
    x: hasStoredPosition ? Math.min(Math.max(settings.x!, workArea.x), maxX) : defaultX,
    y: hasStoredPosition ? Math.min(Math.max(settings.y!, workArea.y), maxY) : defaultY
  };
};

const resolveNotificationPlacement = (settings: NotificationSettings) => {
  const workArea = screen.getPrimaryDisplay().workArea;
  const height = notificationExpanded ? NOTIFICATION_WINDOW_HEIGHT_EXPANDED : NOTIFICATION_WINDOW_HEIGHT_COLLAPSED;
  const defaultX = workArea.x + Math.max(16, workArea.width - NOTIFICATION_WINDOW_WIDTH - 28);
  const defaultY = workArea.y + 96;
  const maxX = workArea.x + Math.max(0, workArea.width - NOTIFICATION_WINDOW_WIDTH);
  const maxY = workArea.y + Math.max(0, workArea.height - height);
  const hasStoredPosition = typeof settings.x === "number" && typeof settings.y === "number";

  return {
    width: NOTIFICATION_WINDOW_WIDTH,
    height,
    x: hasStoredPosition ? Math.min(Math.max(settings.x!, workArea.x), maxX) : defaultX,
    y: hasStoredPosition ? Math.min(Math.max(settings.y!, workArea.y), maxY) : defaultY
  };
};

const buildBackupFilename = (scope: BackupScope) => {
  const userId = vault?.bootstrap().auth.user?.id ?? vault?.bootstrap().userId ?? "local-user";
  return `standly-${scope}-${userId}-${new Date().toISOString().slice(0, 10)}${backupArchiveExtension}`;
};

const pickBackupSavePath = async (scope: BackupScope) => {
  const result = await dialog.showSaveDialog({
    defaultPath: path.join(app.getPath("downloads"), buildBackupFilename(scope)),
    filters: [{ name: "Standly Backup", extensions: ["zip"] }]
  });

  if (result.canceled || !result.filePath) {
    return undefined;
  }

  return result.filePath.endsWith(backupArchiveExtension) ? result.filePath : `${result.filePath}${backupArchiveExtension}`;
};

const pickBackupOpenPath = async () => {
  const result = await dialog.showOpenDialog({
    title: "Import Standly backup",
    defaultPath: app.getPath("downloads"),
    filters: [{ name: "Standly Backup", extensions: ["zip"] }],
    properties: ["openFile"]
  });

  if (result.canceled || result.filePaths.length === 0) {
    return undefined;
  }

  return result.filePaths[0];
};

const pickNotificationSoundPath = async () => {
  const result = await dialog.showOpenDialog({
    title: "Choose alert sound",
    defaultPath: app.getPath("music"),
    filters: [
      { name: "Audio", extensions: ["mp3", "wav", "ogg", "m4a", "aac", "flac"] },
      { name: "All files", extensions: ["*"] }
    ],
    properties: ["openFile"]
  });

  if (result.canceled || result.filePaths.length === 0) {
    return undefined;
  }

  return result.filePaths[0];
};

const broadcastState = () => {
  const payload = composeState();
  mainWindow?.webContents.send("standly:state", payload);
  overlayWindow?.webContents.send("standly:state", payload);
  notificationWindow?.webContents.send("standly:state", payload);
};

const playDesktopAlertSound = (settings = vault.getNotificationSettings(), options?: { force?: boolean }) => {
  if (!settings.soundEnabled && !options?.force) {
    return;
  }

  const targetWindow =
    (mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined) ??
    (notificationWindow && !notificationWindow.isDestroyed() ? notificationWindow : undefined) ??
    (overlayWindow && !overlayWindow.isDestroyed() ? overlayWindow : undefined);

  if (!targetWindow) {
    return;
  }

  const customSoundPath = settings.soundFilePath;
  if (customSoundPath && existsSync(customSoundPath)) {
    targetWindow.webContents.send("standly:play-alert-sound", {
      url: pathToFileURL(customSoundPath).toString(),
      volume: settings.volume
    });
    return;
  }

  targetWindow.webContents.send("standly:play-alert-sound", {
    presetId: settings.soundPresetId ?? DEFAULT_ALERT_SOUND_PRESET_ID,
    volume: settings.volume
  });
};

const supportsNativeAutoLaunch = () => process.platform === "win32" || process.platform === "darwin";

const getWindowsAutoLaunchDescriptor = (settings: LaunchSettings) => {
  const args = [AUTO_START_ARG];
  if (!settings.openWindowOnStartup) {
    args.push(BACKGROUND_STARTUP_ARG);
  }

  if (process.defaultApp) {
    return {
      path: process.execPath,
      args: [app.getAppPath(), ...args],
      enabled: true,
      name: app.getName()
    };
  }

  return {
    args,
    enabled: true,
    name: app.getName()
  };
};

const applyLaunchSettings = (settings = vault.getLaunchSettings()) => {
  if (!supportsNativeAutoLaunch()) {
    return settings;
  }

  if (process.platform === "win32") {
    const descriptor = getWindowsAutoLaunchDescriptor(settings);
    app.setLoginItemSettings({
      openAtLogin: settings.launchAtStartup,
      ...descriptor
    });
    return settings;
  }

  app.setLoginItemSettings({
    openAtLogin: settings.launchAtStartup,
    openAsHidden: !settings.openWindowOnStartup
  });
  return settings;
};

const shouldLaunchMainWindowInBackground = () => {
  const explicitBackgroundArg =
    process.argv.includes(BACKGROUND_STARTUP_ARG) || app.commandLine.hasSwitch("standly-background-startup");
  if (explicitBackgroundArg) {
    return true;
  }

  if (process.platform !== "darwin") {
    return false;
  }

  try {
    const loginItemState = app.getLoginItemSettings();
    return Boolean(loginItemState.wasOpenedAsHidden);
  } catch {
    return false;
  }
};

const persistOverlayBounds = () => {
  if (!overlayWindow) {
    return;
  }

  const [x, y] = overlayWindow.getPosition() as [number, number];
  const [width, height] = overlayWindow.getSize() as [number, number];
  vault.saveOverlaySettings({
    ...vault.getOverlaySettings(),
    x,
    y,
    width,
    height
  });
  broadcastState();
};

const scheduleOverlayBoundsPersist = () => {
  if (overlayBoundsPersistTimer) {
    clearTimeout(overlayBoundsPersistTimer);
  }

  overlayBoundsPersistTimer = setTimeout(() => {
    overlayBoundsPersistTimer = undefined;
    persistOverlayBounds();
  }, 50);
};

const setOverlayWindowBounds = (patch: Partial<OverlaySettings>) => {
  if (!overlayWindow) {
    return vault.getOverlaySettings();
  }

  const current = vault.getOverlaySettings();
  const placement = resolveOverlayPlacement({
    ...current,
    ...patch
  });

  overlayWindow.setBounds({
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height
  });

  return {
    ...current,
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height
  };
};

const focusPrimaryWindow = () => {
  if (!mainWindow) {
    return;
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }

  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }

  mainWindow.focus();
};

const ensurePrimaryWindowVisible = () => {
  if (!mainWindow || shouldLaunchMainWindowInBackground()) {
    return;
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }

  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
};

const focusNotificationWindow = (retry = true) => {
  if (!notificationWindow) {
    return;
  }

  notificationWindow.moveTop();
  notificationWindow.showInactive();

  if (retry) {
    setTimeout(() => {
      if (activeNotification) {
        focusNotificationWindow(false);
      }
    }, 120);
  }
};

const applyOverlayWindowSettings = (settings = vault.getOverlaySettings()) => {
  if (!overlayWindow) {
    return;
  }

  const placement = resolveOverlayPlacement(settings);
  const shellFocusable = process.platform === "win32" ? false : !settings.locked;
  overlayWindow.setOpacity(1);
  overlayWindow.setSkipTaskbar(true);
  overlayWindow.setBounds({
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height
  });
  overlayWindow.setMinimumSize(220, 60);
  overlayWindow.setResizable(false);
  overlayWindow.setMovable(true);
  overlayWindow.setAlwaysOnTop(true, "screen-saver");
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(false);
  overlayWindow.setFocusable(shellFocusable);

  if (
    settings.width !== placement.width ||
    settings.height !== placement.height ||
    settings.x !== placement.x ||
    settings.y !== placement.y
  ) {
    vault.saveOverlaySettings({
      ...settings,
      width: placement.width,
      height: placement.height,
      x: placement.x,
      y: placement.y
    });
  }

  if (settings.visible) {
    if (settings.locked) {
      overlayWindow.showInactive();
    } else {
      overlayWindow.show();
    }
  } else {
    overlayWindow.hide();
  }
};

const applyNotificationWindowSettings = (settings = vault.getNotificationSettings()) => {
  if (!notificationWindow) {
    return;
  }

  const placement = resolveNotificationPlacement(settings);
  notificationWindow.setAlwaysOnTop(true, settings.visibleOnFullScreen ? "screen-saver" : "floating");
  notificationWindow.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: settings.visibleOnFullScreen
  });
  notificationWindow.setMovable(true);
  notificationWindow.setSkipTaskbar(true);
  notificationWindow.setFocusable(process.platform === "win32" ? false : true);
  notificationWindow.setBounds({
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height
  });

  if (settings.x !== placement.x || settings.y !== placement.y) {
    vault.saveNotificationSettings({
      ...settings,
      x: placement.x,
      y: placement.y
    });
  }
};

const dismissDesktopNotification = () => {
  activeNotification = undefined;
  notificationExpanded = false;
  notificationWindow?.hide();
  broadcastState();
};

const clearNotificationReminder = () => {
  if (notificationReminderTimer) {
    clearTimeout(notificationReminderTimer);
    notificationReminderTimer = undefined;
  }
  pendingNotificationReminder = undefined;
  reminderSuppressNotificationUntil = 0;
};

const scheduleNotificationReminder = (reminder: NotificationReminderState) => {
  clearNotificationReminder();
  pendingNotificationReminder = reminder;
  reminderSuppressNotificationUntil = new Date(reminder.remindAt).getTime();
  const delayMs = Math.max(200, new Date(reminder.remindAt).getTime() - Date.now());
  notificationReminderTimer = setTimeout(() => {
    const pending = pendingNotificationReminder;
    clearNotificationReminder();
    if (!pending || !shouldReopenReminderForSnapshot(vault.getSnapshot(), pending)) {
      return;
    }

    openDesktopNotification(
      pending.notification.state,
      vault.getSnapshot().currentRoute,
      pending.notification.reason,
      pending.notification.timerEndsAt,
      {
        pausedRemainingMs: pending.notification.pausedRemainingMs,
        phaseLabel: pending.notification.phaseLabel,
        durationMinutes: pending.notification.durationMinutes
      }
    );
  }, delayMs);
};

const snoozeDesktopNotification = (snoozeMinutes: number) => {
  const snapshot = vault.getSnapshot();
  if (!activeNotification) {
    return handleCommand({
      action: "SNOOZE",
      snoozeMinutes,
      issuedAt: new Date().toISOString()
    });
  }

  const reminder: NotificationReminderState = {
    remindAt: addMinutesToNow(snoozeMinutes),
    snapshotKey: buildNotificationSnapshotKey(snapshot),
    notification: {
      reason: activeNotification.reason,
      state: activeNotification.state,
      route: snapshot.currentRoute,
      timerEndsAt: activeNotification.reason === "phase_transition" ? snapshot.timerEndsAt : activeNotification.timerEndsAt,
      pausedRemainingMs: activeNotification.pausedRemainingMs ?? snapshot.pausedRemainingMs,
      phaseLabel: activeNotification.phaseLabel,
      durationMinutes: activeNotification.durationMinutes
    }
  };

  dismissDesktopNotification();
  scheduleNotificationReminder(reminder);
  return composeState();
};

const clearPhaseAdvanceTimer = () => {
  if (phaseAdvanceTimer) {
    clearTimeout(phaseAdvanceTimer);
    phaseAdvanceTimer = undefined;
  }
};

const isPhaseDue = (snapshot: EngineSnapshot) =>
  Boolean(
    snapshot.profileId &&
      !snapshot.paused &&
      !snapshot.manualOverride &&
      snapshot.timerEndsAt &&
      new Date(snapshot.timerEndsAt).getTime() <= Date.now()
  );

const getNextPhaseForSnapshot = (snapshot: EngineSnapshot) => {
  if (!snapshot.profileId) {
    return undefined;
  }
  const profile = vault.getProfileMap().get(snapshot.profileId);
  if (!profile) {
    return undefined;
  }

  const stage = profile.stages[Math.min(snapshot.stageIndex, profile.stages.length - 1)];
  if (!stage || stage.phases.length === 0) {
    return undefined;
  }

  const nextPhaseIndex = (snapshot.phaseIndex + 1) % stage.phases.length;
  const cycled = nextPhaseIndex === 0;
  const nextStageIndex =
    cycled && snapshot.stageIndex < profile.stages.length - 1 ? snapshot.stageIndex + 1 : snapshot.stageIndex;
  const nextStage = profile.stages[Math.min(nextStageIndex, profile.stages.length - 1)];
  const nextPhase = nextStage?.phases[nextPhaseIndex];

  return nextPhase
    ? {
        state: nextPhase.kind as EngineSnapshot["currentState"],
        phaseLabel: nextPhase.label,
        durationMinutes: nextPhase.durationMinutes
      }
    : undefined;
};

const buildTelegramPhaseAlertAttemptKey = (
  snapshot: EngineSnapshot,
  preview?: ReturnType<typeof getNextPhaseForSnapshot>
) => `${buildNotificationSnapshotKey(snapshot)}|${preview?.state ?? snapshot.currentState}|${preview?.durationMinutes ?? 0}`;

const toDesktopNotificationModel = (
  state: EngineSnapshot["currentState"],
  route: NotificationRoute,
  reason: DesktopNotificationState["reason"],
  timerEndsAt?: string,
  options?: {
    pausedRemainingMs?: number;
    phaseLabel?: string;
    durationMinutes?: number;
    snapshotKey?: string;
  }
): DesktopNotificationModel => ({
  reason,
  state,
  route,
  timerEndsAt,
  pausedRemainingMs: options?.pausedRemainingMs,
  phaseLabel: options?.phaseLabel,
  durationMinutes: options?.durationMinutes,
  snapshotKey: options?.snapshotKey ?? buildNotificationSnapshotKey(vault.getSnapshot())
});

const syncDesktopNotificationForSnapshot = (snapshot: EngineSnapshot) => {
  if (!activeNotification) {
    return;
  }
  if (activeNotification.reason === "test_preview") {
    return;
  }

  const preview = getNextPhaseForSnapshot(snapshot);
  const nextModel = reconcileNotificationModel(
    snapshot,
    {
      reason: activeNotification.reason,
      state: activeNotification.state,
      route: activeNotification.route,
      timerEndsAt: activeNotification.timerEndsAt,
      pausedRemainingMs: activeNotification.pausedRemainingMs,
      phaseLabel: activeNotification.phaseLabel,
      durationMinutes: activeNotification.durationMinutes,
      snapshotKey: activeNotification.snapshotKey
    },
    preview
  );

  if (!nextModel) {
    dismissDesktopNotification();
    return;
  }

  if (
    sameNotificationModel(nextModel, {
      reason: activeNotification.reason,
      state: activeNotification.state,
      route: activeNotification.route,
      timerEndsAt: activeNotification.timerEndsAt,
      pausedRemainingMs: activeNotification.pausedRemainingMs,
      phaseLabel: activeNotification.phaseLabel,
      durationMinutes: activeNotification.durationMinutes,
      snapshotKey: activeNotification.snapshotKey
    })
  ) {
    return;
  }

  openDesktopNotification(nextModel.state, nextModel.route, nextModel.reason, nextModel.timerEndsAt, {
    pausedRemainingMs: nextModel.pausedRemainingMs,
    phaseLabel: nextModel.phaseLabel,
    durationMinutes: nextModel.durationMinutes,
    snapshotKey: nextModel.snapshotKey
  });
};

const openDesktopNotification = (
  state: EngineSnapshot["currentState"],
  route: NotificationRoute,
  reason: DesktopNotificationState["reason"],
  timerEndsAt?: string,
  options?: {
    pausedRemainingMs?: number;
    phaseLabel?: string;
    durationMinutes?: number;
    snapshotKey?: string;
  }
) => {
  const nextModel = toDesktopNotificationModel(state, route, reason, timerEndsAt, options);
  const currentModel = activeNotification
    ? {
        reason: activeNotification.reason,
        state: activeNotification.state,
        route: activeNotification.route,
        timerEndsAt: activeNotification.timerEndsAt,
        pausedRemainingMs: activeNotification.pausedRemainingMs,
        phaseLabel: activeNotification.phaseLabel,
        durationMinutes: activeNotification.durationMinutes,
        snapshotKey: activeNotification.snapshotKey
      }
    : undefined;
  if (
    !routeIncludesDesktop(route) ||
    Date.now() < suppressNotificationUntil ||
    Date.now() < reminderSuppressNotificationUntil
  ) {
    return;
  }

  if (sameNotificationModel(currentModel, nextModel)) {
    return;
  }

  clearNotificationReminder();
  activeNotification = {
    id: `${reason}:${Date.now()}`,
    reason: nextModel.reason,
    state: nextModel.state,
    route: nextModel.route,
    createdAt: new Date().toISOString(),
    timerEndsAt: nextModel.timerEndsAt,
    pausedRemainingMs: nextModel.pausedRemainingMs,
    phaseLabel: nextModel.phaseLabel,
    durationMinutes: nextModel.durationMinutes,
    snapshotKey: nextModel.snapshotKey
  };

  notificationExpanded = false;
  const settings = vault.getNotificationSettings();
  applyNotificationWindowSettings(settings);
  playDesktopAlertSound(settings);
  focusNotificationWindow();
  broadcastState();
};

const createMainWindow = async () => {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1100,
    minHeight: 720,
    show: false,
    autoHideMenuBar: true,
    icon: getStandlyWindowIcon(256),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs")
    }
  });

  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  attachWindowDiagnostics(mainWindow, "main");

  mainWindow.once("ready-to-show", () => {
    ensurePrimaryWindowVisible();
  });

  mainWindow.webContents.once("did-finish-load", () => {
    ensurePrimaryWindowVisible();
    setTimeout(() => ensurePrimaryWindowVisible(), 250);
  });

  await loadRendererWindow(mainWindow, "", "main");
};

const createOverlayWindow = async () => {
  const overlay = vault.getOverlaySettings();
  const placement = resolveOverlayPlacement(overlay);
  overlayWindow = new BrowserWindow({
    width: placement.width,
    height: placement.height,
    x: placement.x,
    y: placement.y,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    focusable: process.platform === "win32" ? false : !overlay.locked,
    opacity: 1,
    backgroundColor: "#00000000",
    icon: getStandlyWindowIcon(128),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs")
    }
  });
  applyOverlayWindowSettings(overlay);

  overlayWindow.on("move", () => {
    if (!overlayWindow) {
      return;
    }
    scheduleOverlayBoundsPersist();
  });

  overlayWindow.on("resize", () => {
    if (!overlayWindow) {
      return;
    }
    scheduleOverlayBoundsPersist();
  });

  attachWindowDiagnostics(overlayWindow, "overlay");

  await loadRendererWindow(overlayWindow, "#overlay", "overlay");
};

const createNotificationWindow = async () => {
  notificationWindow = new BrowserWindow({
    width: NOTIFICATION_WINDOW_WIDTH,
    height: NOTIFICATION_WINDOW_HEIGHT_COLLAPSED,
    minWidth: NOTIFICATION_WINDOW_WIDTH,
    minHeight: NOTIFICATION_WINDOW_HEIGHT_COLLAPSED,
    maxWidth: NOTIFICATION_WINDOW_WIDTH,
    maxHeight: NOTIFICATION_WINDOW_HEIGHT_EXPANDED,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    hasShadow: false,
    backgroundColor: "#00000000",
    icon: getStandlyWindowIcon(128),
    focusable: process.platform === "win32" ? false : true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs")
    }
  });

  notificationWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      notificationWindow?.hide();
    }
  });

  notificationWindow.on("move", () => {
    if (!notificationWindow) {
      return;
    }
    const [x, y] = notificationWindow.getPosition();
    vault.saveNotificationSettings({ ...vault.getNotificationSettings(), x, y });
  });

  applyNotificationWindowSettings(vault.getNotificationSettings());
  attachWindowDiagnostics(notificationWindow, "notification");
  await loadRendererWindow(notificationWindow, "#notification", "notification");
};

const configureTray = () => {
  tray?.destroy();
  const t = getTranslate();
  tray = new Tray(getStandlyTrayIcon());
  const menu = Menu.buildFromTemplate([
    {
      label: t("showStandly"),
      click: () => mainWindow?.show()
    },
    {
      label: t("startTracking"),
      click: () =>
        handleCommand({
          action: "START",
          profileId: vault.getProfiles()[0]?.id,
          issuedAt: new Date().toISOString()
        })
    },
    {
      label: t("pauseAll"),
      click: () =>
        handleCommand({
          action: "PAUSE_ALL",
          issuedAt: new Date().toISOString()
        })
    },
    {
      label: t("stopTracking"),
      click: () =>
        handleCommand({
          action: "STOP",
          issuedAt: new Date().toISOString()
        })
    },
    {
      label: t("toggleOverlay"),
      click: () => toggleOverlay()
    },
    {
      label: t("exit"),
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setToolTip(t("appName"));
  tray.setContextMenu(menu);
  tray.on("click", () => mainWindow?.show());
};

const toggleOverlay = () => {
  if (!overlayWindow) {
    return;
  }
  const nextVisible = !overlayWindow.isVisible();
  const next = vault.saveOverlaySettings({ ...vault.getOverlaySettings(), visible: nextVisible });
  applyOverlayWindowSettings(next);
  broadcastState();
};

const previewOverlay = () => {
  const settings = vault.getOverlaySettings();
  const next = settings.visible ? settings : vault.saveOverlaySettings({ ...settings, visible: true });
  applyOverlayWindowSettings(next);
  overlayWindow?.moveTop();
  overlayWindow?.showInactive();
  broadcastState();
  return next;
};

const previewDesktopAlert = (forcedRoute?: NotificationRoute) => {
  const snapshot = vault.getSnapshot();
  const nextPhase = getNextPhaseForSnapshot(snapshot);
  const route = forcedRoute ?? snapshot.currentRoute;
  openDesktopNotification(snapshot.currentState, route, "test_preview", snapshot.paused ? undefined : snapshot.timerEndsAt, {
    pausedRemainingMs: snapshot.paused ? snapshot.pausedRemainingMs : undefined,
    phaseLabel: nextPhase?.phaseLabel,
    durationMinutes: nextPhase?.durationMinutes
  });

  notificationWindow?.moveTop();
  return composeState();
};

const sendTelegramPhaseAlert = async (
  snapshot: EngineSnapshot,
  preview?: ReturnType<typeof getNextPhaseForSnapshot>
) => {
  if (!routeRequiresServer(snapshot.currentRoute)) {
    return;
  }

  const attemptKey = buildTelegramPhaseAlertAttemptKey(snapshot, preview);
  if (lastTelegramPhaseAlertAttemptKey === attemptKey) {
    return;
  }

  lastTelegramPhaseAlertAttemptKey = attemptKey;

  await ensureServerEnabledForRemoteFeatures(true);
  const server = vault.getServerConfig();
  if (!server.enabled || !server.baseUrl || !vault.getAuthSession()) {
    return;
  }

  try {
    const endpoints = await resolveServerEndpoints(server.baseUrl);
    await authorizedFetch(endpoints.apiBaseUrl, "/v1/telegram/phase-alert", {
      method: "POST",
      body: JSON.stringify({
        state: preview?.state ?? snapshot.currentState,
        profileId: snapshot.profileId,
        durationMinutes: preview?.durationMinutes
      })
    });
  } catch {
    return;
  }
};

const applyCommandLocally = (command: TrackingCommand, persistSyncOperation: boolean) => {
  clearNotificationReminder();
  const current = vault.getSnapshot();
  if (persistSyncOperation) {
    vault.persistCommand(command);
    if (command.action === "ROUTE_NOTIFICATIONS" && routeRequiresServer(command.route ?? current.currentRoute)) {
      void ensureServerEnabledForRemoteFeatures(true).then(() => {
        if (vault.getServerConfig().enabled && vault.getAuthSession()) {
          scheduleRealtimeSync(150);
        }
      });
    }
    if (vault.getServerConfig().enabled && vault.getAuthSession()) {
      scheduleRealtimeSync(150);
    }
  }
  const result = applyTrackingCommand(current, command, vault.getProfileMap());
  vault.saveSnapshot(result.snapshot);
  if (!isPhaseDue(result.snapshot)) {
    lastTelegramPhaseAlertAttemptKey = undefined;
  }
  schedulePhaseAdvanceCheck();
  for (const event of result.emittedEvents) {
    vault.appendEvent(event);
  }

  const nextPhase = getNextPhaseForSnapshot(result.snapshot);
  if (!routeIncludesDesktop(result.snapshot.currentRoute)) {
    dismissDesktopNotification();
  } else if (command.action === "PAUSE_ALL") {
    const model = buildTrackingPausedNotificationModel(result.snapshot, nextPhase);
    if (model) {
      openDesktopNotification(model.state, model.route, model.reason, model.timerEndsAt, {
        pausedRemainingMs: model.pausedRemainingMs,
        phaseLabel: model.phaseLabel,
        durationMinutes: model.durationMinutes,
        snapshotKey: model.snapshotKey
      });
    }
  } else if (!persistSyncOperation && result.emittedEvents.length > 0 && command.action !== "ROUTE_NOTIFICATIONS") {
    const model =
      buildManualNotificationModel(result.snapshot, nextPhase) ??
      (command.action === "SKIP_PHASE" || command.action === "START" || command.action === "RESUME"
        ? buildPhaseTransitionNotificationModel(result.snapshot, nextPhase)
        : undefined);
    if (model) {
      openDesktopNotification(model.state, model.route, model.reason, model.timerEndsAt, {
        pausedRemainingMs: model.pausedRemainingMs,
        phaseLabel: model.phaseLabel,
        durationMinutes: model.durationMinutes,
        snapshotKey: model.snapshotKey
      });
    } else {
      syncDesktopNotificationForSnapshot(result.snapshot);
    }
  } else {
    syncDesktopNotificationForSnapshot(result.snapshot);
  }
  broadcastState();
  return composeState();
};

const handleCommand = (command: TrackingCommand) =>
  applyCommandLocally(
    {
      ...command,
      issuedAt: new Date().toISOString()
    },
    true
  );

const unregisterShortcutAccelerators = () => {
  for (const accelerator of registeredShortcutAccelerators) {
    try {
      globalShortcut.unregister(accelerator);
    } catch {
      // Ignore unregister failures for stale accelerators.
    }
  }
  registeredShortcutAccelerators = [];
};

const resolvePrimaryShortcutAction = () => {
  if (activeNotification) {
    if (activeNotification.reason === "test_preview") {
      return runNotificationAction({ action: "dismiss" });
    }

    return runNotificationAction({
      action:
        activeNotification.reason === "tracking_paused" || vault.getSnapshot().paused
          ? "resume_tracking"
          : "start_timer"
    });
  }

  const snapshot = vault.getSnapshot();
  if (snapshot.paused) {
    return handleCommand({
      action: "RESUME",
      profileId: snapshot.profileId ?? vault.getProfiles()[0]?.id,
      remainingMs: snapshot.pausedRemainingMs,
      issuedAt: new Date().toISOString()
    });
  }

  return handleCommand({
    action: "PAUSE_ALL",
    issuedAt: new Date().toISOString()
  });
};

const runShortcutAction = (action: keyof Pick<ShortcutSettings, "playPause" | "stop" | "nextPhase">) => {
  if (!vault) {
    return;
  }

  if (action === "playPause") {
    return resolvePrimaryShortcutAction();
  }

  if (action === "stop") {
    if (activeNotification?.reason === "test_preview") {
      return runNotificationAction({ action: "dismiss" });
    }
    return handleCommand({
      action: "STOP",
      issuedAt: new Date().toISOString()
    });
  }

  if (activeNotification?.reason === "test_preview") {
    return runNotificationAction({ action: "dismiss" });
  }

  return handleCommand({
    action: "SKIP_PHASE",
    issuedAt: new Date().toISOString()
  });
};

const registerShortcutAccelerators = (settings = vault.getShortcutSettings()) => {
  if (!app.isReady()) {
    return settings;
  }

  unregisterShortcutAccelerators();
  const nextSettings: ShortcutSettings = {
    ...settings,
    lastError: undefined
  };

  if (!settings.enabled) {
    vault.saveShortcutSettings(nextSettings);
    return nextSettings;
  }

  const shortcutEntries: Array<[keyof Pick<ShortcutSettings, "playPause" | "stop" | "nextPhase">, string]> = [
    ["playPause", settings.playPause],
    ["stop", settings.stop],
    ["nextPhase", settings.nextPhase]
  ];

  const failures: string[] = [];

  for (const [action, accelerator] of shortcutEntries) {
    const normalized = accelerator.trim();
    if (!normalized) {
      continue;
    }

    try {
      const registered = globalShortcut.register(normalized, () => {
        void runShortcutAction(action);
      });
      if (registered) {
        registeredShortcutAccelerators.push(normalized);
      } else {
        failures.push(`${action}:${normalized}`);
      }
    } catch {
      failures.push(`${action}:${normalized}`);
    }
  }

  nextSettings.lastError = failures.length > 0 ? failures.join(", ") : undefined;
  vault.saveShortcutSettings(nextSettings);
  broadcastState();
  return nextSettings;
};

const advanceIfNeeded = () => {
  const snapshot = vault.getSnapshot();
  if (!isPhaseDue(snapshot)) {
    return;
  }

  const nextPhase = getNextPhaseForSnapshot(snapshot);
  void sendTelegramPhaseAlert(snapshot, nextPhase);
  openDesktopNotification(
    nextPhase?.state ?? snapshot.currentState,
    snapshot.currentRoute,
    "phase_transition",
    snapshot.timerEndsAt,
    {
      phaseLabel: nextPhase?.phaseLabel,
      durationMinutes: nextPhase?.durationMinutes
    }
  );
};

const schedulePhaseAdvanceCheck = () => {
  clearPhaseAdvanceTimer();
  const snapshot = vault.getSnapshot();
  if (
    !snapshot.profileId ||
    snapshot.paused ||
    snapshot.manualOverride ||
    !snapshot.timerEndsAt ||
    (!routeIncludesDesktop(snapshot.currentRoute) && !routeRequiresServer(snapshot.currentRoute))
  ) {
    return;
  }

  const nextPhase = getNextPhaseForSnapshot(snapshot);
  const attemptKey = buildTelegramPhaseAlertAttemptKey(snapshot, nextPhase);
  const overdueAndHandled =
    isPhaseDue(snapshot) &&
    ((routeIncludesDesktop(snapshot.currentRoute) &&
      activeNotification?.reason === "phase_transition" &&
      activeNotification.snapshotKey === buildNotificationSnapshotKey(snapshot)) ||
      (routeRequiresServer(snapshot.currentRoute) && lastTelegramPhaseAlertAttemptKey === attemptKey));

  if (overdueAndHandled) {
    return;
  }

  const delayMs = Math.max(200, new Date(snapshot.timerEndsAt).getTime() - Date.now() + 200);

  phaseAdvanceTimer = setTimeout(() => {
    phaseAdvanceTimer = undefined;
    advanceIfNeeded();
    schedulePhaseAdvanceCheck();
  }, delayMs);
};

const decodeJwtPayload = (token: string) => {
  try {
    const segment = token.split(".")[1];
    if (!segment) {
      return undefined;
    }
    const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
    return JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as { exp?: number };
  } catch {
    return undefined;
  }
};

const isTokenExpiringSoon = (token: string) => {
  const exp = decodeJwtPayload(token)?.exp;
  if (!exp) {
    return false;
  }
  return Date.now() >= exp * 1000 - 60_000;
};

const resolveServerEndpoints = async (baseUrl: string): Promise<ServerEndpoints> => {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  const discoveryResponse = await fetch(`${normalized}/v1/discovery`);
  if (!discoveryResponse.ok) {
    throw new Error(`Discovery failed with ${discoveryResponse.status}`);
  }
  const discovery = (await discoveryResponse.json()) as DiscoveryInfo;
  return {
    apiBaseUrl: discovery.apiBaseUrl.replace(/\/v1$/, ""),
    wsUrl: discovery.wsUrl
  };
};

const disconnectRealtime = () => {
  clearTimeout(realtimeSyncTimer);
  realtimeSyncTimer = undefined;
  realtimeSocket?.removeAllListeners();
  realtimeSocket?.disconnect();
  realtimeSocket = undefined;
  realtimeSocketUrl = undefined;
  realtimeSocketToken = undefined;
};

const scheduleRealtimeSync = (delayMs = 500) => {
  clearTimeout(realtimeSyncTimer);
  realtimeSyncTimer = setTimeout(() => {
    void performSync();
  }, delayMs);
};

const connectRealtime = async () => {
  const server = vault.getServerConfig();
  const session = vault.getAuthSession();
  if (!server.enabled || !server.baseUrl || !session) {
    disconnectRealtime();
    return;
  }

  const endpoints = await resolveServerEndpoints(server.baseUrl);
  if (realtimeSocket && realtimeSocketUrl === endpoints.wsUrl && realtimeSocketToken === session.accessToken) {
    return;
  }

  disconnectRealtime();
  realtimeSocketUrl = endpoints.wsUrl;
  realtimeSocketToken = session.accessToken;

  const socket = io(endpoints.wsUrl, {
    transports: ["websocket"],
    auth: {
      token: session.accessToken,
      deviceId: vault.getDeviceId()
    },
    reconnection: true,
    reconnectionDelay: 1_000,
    reconnectionDelayMax: 5_000
  });
  realtimeSocket = socket;

  const syncOnEvent = (payload?: { originDeviceId?: string }) => {
    if (payload?.originDeviceId && payload.originDeviceId === vault.getDeviceId()) {
      return;
    }
    scheduleRealtimeSync();
  };

  socket.on("connect", () => {
    vault.saveServerConfig({
      enabled: true,
      baseUrl: endpoints.apiBaseUrl,
      connected: true,
      lastError: undefined
    });
    broadcastState();
    scheduleRealtimeSync(200);
  });
  socket.on("sync.applied", syncOnEvent);
  socket.on("state.updated", () => syncOnEvent());
  socket.on("stats.updated", () => {
    void refreshRemoteStats().catch(() => {
      scheduleRealtimeSync();
    });
  });
  socket.on("profile.updated", () => syncOnEvent());
  socket.on("preferences.updated", () => syncOnEvent());
  socket.on("user.updated", () => syncOnEvent());
  socket.on("notification.route.updated", () => syncOnEvent());
  socket.on("telegram.link.updated", () => syncOnEvent());
  socket.on("desktop.test.alert", () => {
    previewDesktopAlert("desktop");
  });
  socket.on("connect_error", (error) => {
    vault.saveServerConfig({
      connected: false,
      lastError: error.message || "realtime_connect_failed"
    });
    broadcastState();
  });
  socket.on("disconnect", (reason) => {
    if (server.enabled) {
      vault.saveServerConfig({
        connected: false,
        lastError: reason === "io client disconnect" ? undefined : reason
      });
      broadcastState();
    }
  });
};

const refreshRealtimeConnection = async () => {
  const server = vault.getServerConfig();
  if (!server.enabled || !vault.getAuthSession()) {
    disconnectRealtime();
    return;
  }

  try {
    await connectRealtime();
  } catch (error) {
    vault.saveServerConfig({
      connected: false,
      lastError: error instanceof Error ? error.message : "realtime_connect_failed"
    });
    broadcastState();
  }
};

const ensureServerEnabledForRemoteFeatures = async (force = false) => {
  const server = vault.getServerConfig();
  const snapshot = vault.getSnapshot();
  const needsRemoteSync = force || routeRequiresServer(snapshot.currentRoute);
  const session = vault.getAuthSession();

  if (!needsRemoteSync) {
    return false;
  }

  if (!session) {
    vault.saveServerConfig({
      connected: false,
      lastError: AUTH_REQUIRED_ERROR
    });
    broadcastState();
    return false;
  }

  if (server.enabled || !server.baseUrl) {
    return false;
  }

  vault.saveServerConfig({
    enabled: true,
    connected: false,
    lastError: undefined
  });
  broadcastState();
  await refreshRealtimeConnection();
  return true;
};

const storeAuthSession = (payload: unknown) => {
  const parsed = authResponseSchema.parse(payload);
  const session = {
    accessToken: parsed.accessToken,
    refreshToken: parsed.refreshToken,
    user: parsed.user,
    issuedAt: new Date().toISOString()
  };
  vault.saveAuthSession(session);
  void refreshRealtimeConnection();
  broadcastState();
  return session;
};

const clearSession = (lastError?: string) => {
  disconnectRealtime();
  vault.saveAuthSession(undefined);
  vault.saveRemoteStatsOverview(undefined);
  vault.saveServerConfig({
    connected: false,
    lastError
  });
  broadcastState();
};

const updateStoredAuthUser = (patch: Partial<AuthUser>) => {
  const session = vault.getAuthSession();
  if (!session) {
    return undefined;
  }

  const sanitizedPatch = Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined)
  ) as Partial<AuthUser>;

  const next = {
    ...session,
    user: {
      ...session.user,
      ...sanitizedPatch
    }
  };
  vault.saveAuthSession(next);
  broadcastState();
  return next;
};

const refreshAuthSession = async (baseUrl: string) => {
  const session = vault.getAuthSession();
  if (!session) {
    throw new Error(AUTH_REQUIRED_ERROR);
  }
  const response = await fetch(`${baseUrl}/v1/auth/refresh`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({ refreshToken: session.refreshToken })
  });
  if (!response.ok) {
    clearSession(SESSION_EXPIRED_ERROR);
    throw new Error(SESSION_EXPIRED_ERROR);
  }
  return storeAuthSession(await response.json());
};

const createAuthHeaders = async (baseUrl: string) => {
  const session = vault.getAuthSession();
  if (!session) {
    throw new Error(AUTH_REQUIRED_ERROR);
  }
  const activeSession = isTokenExpiringSoon(session.accessToken) ? await refreshAuthSession(baseUrl) : session;
  return {
    authorization: `Bearer ${activeSession.accessToken}`,
    "content-type": "application/json"
  };
};

const authorizedFetch = async (baseUrl: string, pathname: string, init?: RequestInit, retry = true) => {
  const headers = new Headers(init?.headers ?? {});
  const authHeaders = await createAuthHeaders(baseUrl);
  headers.set("authorization", authHeaders.authorization);
  if (init?.body && !headers.has("content-type")) {
    headers.set("content-type", authHeaders["content-type"]);
  }
  const response = await fetch(`${baseUrl}${pathname}`, {
    ...init,
    headers
  });
  if (response.status === 401 && retry) {
    await refreshAuthSession(baseUrl);
    return authorizedFetch(baseUrl, pathname, init, false);
  }
  return response;
};

const syncUserPreferences = async () => {
  const server = vault.getServerConfig();
  if (!server.enabled || !vault.getAuthSession()) {
    return;
  }
  try {
    const response = await authorizedFetch(server.baseUrl, "/v1/users/preferences", {
      method: "PUT",
      body: JSON.stringify({
        language: vault.getLanguage(),
        timezone: vault.getTimezone()
      })
    });
    if (!response.ok) {
      throw new Error(`Preferences sync failed with ${response.status}`);
    }
    vault.saveServerConfig({
      connected: true,
      lastError: undefined
    });
    broadcastState();
  } catch (error) {
    vault.saveServerConfig({
      connected: false,
      lastError: error instanceof Error ? error.message : "language_sync_failed"
    });
    broadcastState();
  }
};

const refreshRemoteStats = async (baseUrl?: string) => {
  const server = vault.getServerConfig();
  const targetBaseUrl = baseUrl ?? server.baseUrl;
  if (!server.enabled || !targetBaseUrl || !vault.getAuthSession()) {
    return undefined;
  }

  const response = await authorizedFetch(targetBaseUrl, "/v1/stats/overview");
  if (!response.ok) {
    throw new Error(`stats_overview_failed_${response.status}`);
  }

  const overview = (await response.json()) as {
    day: ReturnType<LocalVault["getTodaySummary"]>;
    week: ReturnType<LocalVault["getTodaySummary"]>;
    month: ReturnType<LocalVault["getTodaySummary"]>;
  };

  vault.saveRemoteStatsOverview({
    ...overview,
    updatedAt: new Date().toISOString()
  });
  broadcastState();
  return overview;
};

const refreshLiveStats = async () => {
  const openEvent = vault.getOpenEvent();
  if (!openEvent) {
    return;
  }

  const server = vault.getServerConfig();
  if (server.enabled && server.baseUrl && vault.getAuthSession()) {
    try {
      await refreshRemoteStats(server.baseUrl);
      return;
    } catch {
      // Fall back to local projection below.
    }
  }

  broadcastState();
};

const refreshRemoteTrackingState = async (baseUrl: string) => {
  const response = await authorizedFetch(baseUrl, "/v1/tracking/state");
  if (!response.ok) {
    return undefined;
  }

  const payload = (await response.json()) as { snapshot?: EngineSnapshot };
  if (!payload.snapshot) {
    return undefined;
  }

  const currentSnapshot = vault.getSnapshot();
  const nextSnapshot = payload.snapshot;
  if (JSON.stringify(currentSnapshot) === JSON.stringify(nextSnapshot)) {
    return nextSnapshot;
  }

  vault.saveSnapshot(nextSnapshot);
  syncDesktopNotificationForSnapshot(nextSnapshot);
  schedulePhaseAdvanceCheck();
  return nextSnapshot;
};

const updateAccountProfile = async (payload: { displayName: string }) => {
  const server = vault.getServerConfig();
  if (!server.enabled || !vault.getAuthSession()) {
    throw new Error(AUTH_REQUIRED_ERROR);
  }

  const endpoints = await resolveServerEndpoints(server.baseUrl);
  const response = await authorizedFetch(endpoints.apiBaseUrl, "/v1/users/me", {
    method: "PUT",
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    throw new Error(`update_account_failed_${response.status}`);
  }

  const updated = (await response.json()) as { displayName: string; email?: string; roles?: string[]; id?: string };
  updateStoredAuthUser({
    id: updated.id,
    email: updated.email,
    displayName: updated.displayName,
    roles: updated.roles
  });
  return composeState();
};

const updateAccountPassword = async (payload: { currentPassword: string; newPassword: string }) => {
  const server = vault.getServerConfig();
  if (!server.enabled || !vault.getAuthSession()) {
    throw new Error(AUTH_REQUIRED_ERROR);
  }

  const endpoints = await resolveServerEndpoints(server.baseUrl);
  const response = await authorizedFetch(endpoints.apiBaseUrl, "/v1/users/password", {
    method: "PUT",
    body: JSON.stringify(payload)
  });
  if (response.status === 401) {
    throw new Error("invalid_current_password");
  }
  if (response.status === 400) {
    try {
      const body = (await response.json()) as { message?: string | string[] };
      const message = Array.isArray(body.message) ? body.message[0] : body.message;
      throw new Error(typeof message === "string" ? message : "password_payload_invalid");
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error("password_payload_invalid");
    }
  }
  if (!response.ok) {
    throw new Error(`update_password_failed_${response.status}`);
  }

  return composeState();
};

const buildCustomProfilePayload = (draft: CustomProfileDraft) => {
  const t = getTranslate();
  const phases = [
    draft.sittingMinutes > 0
      ? {
          label: t("notificationSitFor", { minutes: draft.sittingMinutes }),
          kind: "sitting" as const,
          durationMinutes: draft.sittingMinutes,
          points: 0
        }
      : undefined,
    draft.standingMinutes > 0
      ? {
          label: t("notificationStandFor", { minutes: draft.standingMinutes }),
          kind: "standing" as const,
          durationMinutes: draft.standingMinutes,
          points: 0
        }
      : undefined,
    draft.movingMinutes > 0
      ? {
          label: t("notificationMoveFor", { minutes: draft.movingMinutes }),
          kind: "moving" as const,
          durationMinutes: draft.movingMinutes,
          points: 0
        }
      : undefined
  ].filter(
    (
      phase
    ): phase is {
      label: string;
      kind: "sitting" | "standing" | "moving";
      durationMinutes: number;
      points: number;
    } => Boolean(phase)
  );

  if (phases.length === 0) {
    throw new Error("custom_profile_requires_duration");
  }

  const summary = [
    draft.sittingMinutes > 0
      ? `${translateState("sitting", t)} ${t("telegramMinutesShort", { minutes: draft.sittingMinutes })}`
      : undefined,
    draft.standingMinutes > 0
      ? `${translateState("standing", t)} ${t("telegramMinutesShort", { minutes: draft.standingMinutes })}`
      : undefined,
    draft.movingMinutes > 0
      ? `${translateState("moving", t)} ${t("telegramMinutesShort", { minutes: draft.movingMinutes })}`
      : undefined
  ]
    .filter(Boolean)
    .join(" | ");

  return {
    name: draft.name.trim(),
    summary,
    stages: [
      {
        name: t("customProfileStageName"),
        description: t("customProfileStageDescription"),
        phases
      }
    ]
  };
};

const createCustomProfile = async (draft: CustomProfileDraft) => {
  if (!draft.name.trim()) {
    throw new Error("custom_profile_name_required");
  }

  const payload = buildCustomProfilePayload({
    name: draft.name,
    sittingMinutes: Math.max(0, Math.round(draft.sittingMinutes)),
    standingMinutes: Math.max(0, Math.round(draft.standingMinutes)),
    movingMinutes: Math.max(0, Math.round(draft.movingMinutes))
  });

  const server = vault.getServerConfig();
  if (server.enabled && vault.getAuthSession()) {
    const endpoints = await resolveServerEndpoints(server.baseUrl);
    const response = await authorizedFetch(endpoints.apiBaseUrl, "/v1/profiles", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    if (!response.ok) {
      throw new Error(`create_custom_profile_failed_${response.status}`);
    }

    const profile = (await response.json()) as CustomProfile;
    vault.saveCustomProfile(profile);
    broadcastState();
    await performSync();
    return profile;
  }

  const profile: CustomProfile = {
    id: ulid(),
    kind: "custom",
    name: payload.name,
    summary: payload.summary,
    readOnly: false,
    tags: ["custom"],
    stages: payload.stages.map((stage) => ({
      ...stage,
      id: ulid(),
      phases: stage.phases.map((phase) => ({
        ...phase,
        id: ulid()
      }))
    }))
  };
  vault.saveCustomProfile(profile);
  broadcastState();
  return profile;
};

const getTelegramStatus = async () => {
  await ensureServerEnabledForRemoteFeatures(true);
  const server = vault.getServerConfig();
  if (!server.enabled || !vault.getAuthSession()) {
    return { enabled: false };
  }
  const endpoints = await resolveServerEndpoints(server.baseUrl);
  const response = await authorizedFetch(endpoints.apiBaseUrl, "/v1/telegram/status");
  if (!response.ok) {
    throw new Error(`telegram_status_failed_${response.status}`);
  }
  return response.json() as Promise<{ enabled: boolean; chatId?: string; telegramUserId?: string }>;
};

const createTelegramLinkCode = async () => {
  await ensureServerEnabledForRemoteFeatures(true);
  const server = vault.getServerConfig();
  if (!server.enabled || !vault.getAuthSession()) {
    throw new Error(AUTH_REQUIRED_ERROR);
  }
  const endpoints = await resolveServerEndpoints(server.baseUrl);
  const response = await authorizedFetch(endpoints.apiBaseUrl, "/v1/telegram/link-code", {
    method: "POST"
  });
  if (!response.ok) {
    throw new Error(`telegram_link_code_failed_${response.status}`);
  }
  return response.json() as Promise<{ code: string; expiresAt: string }>;
};

const unlinkTelegram = async () => {
  await ensureServerEnabledForRemoteFeatures(true);
  const server = vault.getServerConfig();
  if (!server.enabled || !vault.getAuthSession()) {
    throw new Error(AUTH_REQUIRED_ERROR);
  }
  const endpoints = await resolveServerEndpoints(server.baseUrl);
  const response = await authorizedFetch(endpoints.apiBaseUrl, "/v1/telegram/unlink", {
    method: "POST"
  });
  if (!response.ok) {
    throw new Error(`telegram_unlink_failed_${response.status}`);
  }
  return response.json() as Promise<{ enabled: boolean }>;
};

const sendTelegramTestMessage = async () => {
  await ensureServerEnabledForRemoteFeatures(true);
  const server = vault.getServerConfig();
  if (!server.enabled || !vault.getAuthSession()) {
    throw new Error(AUTH_REQUIRED_ERROR);
  }
  const endpoints = await resolveServerEndpoints(server.baseUrl);
  const response = await authorizedFetch(endpoints.apiBaseUrl, "/v1/telegram/test-message", {
    method: "POST"
  });
  if (!response.ok) {
    throw new Error(`telegram_test_message_failed_${response.status}`);
  }
  return response.json() as Promise<{ ok: boolean; jobId: string }>;
};

const exportLocalBackup = async () => {
  const filePath = await pickBackupSavePath("local");
  if (!filePath) {
    return { ok: false, cancelled: true };
  }

  const portable = vault.exportPortableState();
  const archive = await createBackupArchive({
    userId: portable.userId,
    deviceId: portable.deviceId,
    settings: portable.settings,
    profiles: portable.profiles,
    events: portable.events,
    wallet: portable.wallet,
    achievements: portable.achievements,
    statsCache: portable.statsCache
  });

  writeFileSync(filePath, Buffer.from(archive.archive));
  return {
    ok: true,
    scope: "local" as const,
    filePath,
    summary: summarizeBackupArchive({
      payload: {
        manifest: archive.manifest,
        settings: portable.settings,
        profiles: portable.profiles,
        events: portable.events,
        wallet: portable.wallet,
        achievements: portable.achievements,
        statsCache: portable.statsCache
      },
      warnings: [],
      checksums: archive.checksums
    }),
    warnings: [] as string[]
  };
};

const importLocalBackup = async (mode: BackupMode) => {
  const filePath = await pickBackupOpenPath();
  if (!filePath) {
    return { ok: false, cancelled: true };
  }

  const parsed = await parseBackupArchive(readFileSync(filePath));
  const summary = summarizeBackupArchive(parsed);
  const rawSettings = (parsed.payload.settings ?? {}) as Record<string, unknown>;
  vault.importPortableState(mode, {
    settings: {
      snapshot: rawSettings.snapshot as EngineSnapshot | undefined,
      overlay: rawSettings.overlay as OverlaySettings | undefined,
      notificationSettings: rawSettings.notificationSettings as NotificationSettings | undefined,
      language: typeof rawSettings.language === "string" ? resolveLocale(rawSettings.language) : undefined,
      serverConfig: rawSettings.serverConfig as Partial<ServerConfig> | undefined
    },
    profiles: parsed.payload.profiles,
    events: parsed.payload.events
  });
  configureTray();
  broadcastState();
  await ensureServerEnabledForRemoteFeatures();
  if (vault.getServerConfig().enabled && vault.getAuthSession()) {
    await refreshRealtimeConnection();
    await syncUserPreferences();
  }
  return {
    ok: true,
    scope: "local" as const,
    mode,
    filePath,
    summary,
    warnings: parsed.warnings
  };
};

const exportServerBackup = async () => {
  const server = vault.getServerConfig();
  if (!server.enabled || !vault.getAuthSession()) {
    throw new Error(AUTH_REQUIRED_ERROR);
  }

  const filePath = await pickBackupSavePath("server");
  if (!filePath) {
    return { ok: false, cancelled: true };
  }

  const endpoints = await resolveServerEndpoints(server.baseUrl);
  const response = await authorizedFetch(endpoints.apiBaseUrl, "/v1/export");
  if (!response.ok) {
    throw new Error(`server_export_failed_${response.status}`);
  }

  writeFileSync(filePath, Buffer.from(await response.arrayBuffer()));
  return {
    ok: true,
    scope: "server" as const,
    filePath
  };
};

const importServerBackup = async (mode: BackupMode) => {
  const server = vault.getServerConfig();
  if (!server.enabled || !vault.getAuthSession()) {
    throw new Error(AUTH_REQUIRED_ERROR);
  }

  const filePath = await pickBackupOpenPath();
  if (!filePath) {
    return { ok: false, cancelled: true };
  }

  const endpoints = await resolveServerEndpoints(server.baseUrl);
  const archiveBase64 = readFileSync(filePath).toString("base64");
  const response = await authorizedFetch(endpoints.apiBaseUrl, "/v1/import/apply", {
    method: "POST",
    body: JSON.stringify({
      mode,
      archiveBase64
    })
  });

  if (!response.ok) {
    throw new Error(`server_import_failed_${response.status}`);
  }

  const payload = (await response.json()) as Record<string, unknown>;
  await performSync();
  return {
    ok: true,
    scope: "server" as const,
    mode,
    filePath,
    ...payload
  };
};

const authenticateDesktop = async (
  mode: "login" | "register",
  payload: { email: string; password: string; displayName?: string }
) => {
  const server = vault.getServerConfig();
  const endpoints = await resolveServerEndpoints(server.baseUrl);
  const baseUrl = endpoints.apiBaseUrl;
  const response = await fetch(`${baseUrl}/v1/auth/${mode}`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error("invalid_credentials");
    }
    throw new Error(`auth_${mode}_failed_${response.status}`);
  }

  storeAuthSession(await response.json());
  vault.saveServerConfig({
    enabled: true,
    baseUrl,
    connected: true,
    lastError: undefined
  });
  configureTray();
  await refreshRealtimeConnection();
  if (mode === "register") {
    await syncUserPreferences();
  }
  await performSync();
  return composeState();
};

const performSync = async () => {
  await ensureServerEnabledForRemoteFeatures();
  const server = vault.getServerConfig();
  if (!server.enabled || !server.baseUrl) {
    return {
      ok: false,
      reason: "server-disabled"
    };
  }
  if (!vault.getAuthSession()) {
    vault.saveServerConfig({
      connected: false,
      lastError: AUTH_REQUIRED_ERROR
    });
    broadcastState();
    return {
      ok: false,
      reason: AUTH_REQUIRED_ERROR
    };
  }

  try {
    const endpoints = await resolveServerEndpoints(server.baseUrl);
    const normalizedBaseUrl = endpoints.apiBaseUrl;

    const meResponse = await authorizedFetch(normalizedBaseUrl, "/v1/users/me");
    if (meResponse.ok) {
      const me = (await meResponse.json()) as { id?: string; email?: string; displayName?: string; roles?: string[] };
      const session = vault.getAuthSession();
      if (
        session &&
        (
          (me.displayName && me.displayName !== session.user.displayName) ||
          (me.email && me.email !== session.user.email)
        )
      ) {
        updateStoredAuthUser({
          id: me.id,
          email: me.email,
          displayName: me.displayName,
          roles: me.roles
        });
      }
    }

    const preferencesResponse = await authorizedFetch(normalizedBaseUrl, "/v1/users/preferences");
    if (preferencesResponse.ok) {
      const preferences = (await preferencesResponse.json()) as { language?: string; timezone?: string };
      let preferencesChanged = false;
      if (preferences.language && resolveLocale(preferences.language) !== vault.getLanguage()) {
        vault.saveLanguage(resolveLocale(preferences.language));
        preferencesChanged = true;
      }
      if (preferences.timezone && resolveTimeZone(preferences.timezone) !== vault.getTimezone()) {
        vault.saveTimezone(resolveTimeZone(preferences.timezone));
        preferencesChanged = true;
      }
      if (preferencesChanged) {
        configureTray();
        broadcastState();
      }
    }

    try {
      await refreshRemoteStats(normalizedBaseUrl);
    } catch {
      // Keep local stats when the remote overview is temporarily unavailable.
    }

    const sessionResponse = await authorizedFetch(normalizedBaseUrl, "/v1/sync/session", {
      method: "POST"
    });
    if (!sessionResponse.ok) {
      throw new Error(`sync_session_failed_${sessionResponse.status}`);
    }
    const session = (await sessionResponse.json()) as { sessionId: string; cursor: string };
    const pendingOperations = vault.listPendingSyncOperations();

    const exchangeResponse = await authorizedFetch(normalizedBaseUrl, "/v1/sync/exchange", {
      method: "POST",
      body: JSON.stringify({
        sessionId: session.sessionId,
        sinceCursor: server.lastCursor ?? session.cursor,
        operations: pendingOperations
      })
    });
    if (!exchangeResponse.ok) {
      throw new Error(`sync_exchange_failed_${exchangeResponse.status}`);
    }
    const exchange = (await exchangeResponse.json()) as {
      cursor: string;
      applied: string[];
      remoteOperations: Array<{ deviceId: string; entityType: string; payload: unknown }>;
    };

    vault.markSyncOperationsApplied(exchange.applied);

    for (const operation of exchange.remoteOperations) {
      if (operation.deviceId === vault.getDeviceId()) {
        continue;
      }
      if (operation.entityType !== "tracking_command") {
        continue;
      }
      const parsed = trackingCommandSchema.safeParse(operation.payload);
      if (parsed.success) {
        applyCommandLocally(parsed.data, false);
      }
    }

    const profilesResponse = await authorizedFetch(normalizedBaseUrl, "/v1/profiles");
    if (profilesResponse.ok) {
      const profiles = (await profilesResponse.json()) as Profile[];
      vault.replaceProfiles(profiles);
    }

    try {
      await refreshRemoteTrackingState(normalizedBaseUrl);
    } catch {
      // Keep the locally projected snapshot when remote state hydration is temporarily unavailable.
    }

    const currentSession = vault.getAuthSession();
    if (currentSession) {
      vault.saveServerConfig({
        enabled: true,
        baseUrl: normalizedBaseUrl,
        connected: true,
        lastSyncAt: new Date().toISOString(),
        lastCursor: exchange.cursor,
        lastError: undefined
      });
    }
    await refreshRealtimeConnection();
    configureTray();
    schedulePhaseAdvanceCheck();
    broadcastState();

    return {
      ok: true,
      pushed: exchange.applied.length,
      pulled: exchange.remoteOperations.length
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "sync_failed";
    vault.saveServerConfig({
      connected: false,
      lastError: message
    });
    broadcastState();
    return {
      ok: false,
      reason: message
    };
  }
};

const runNotificationAction = async (payload: {
  action:
    | "start_timer"
    | "resume_tracking"
    | "dismiss"
    | "snooze_short"
    | "snooze_long"
    | "skip_phase"
    | "route_phone"
    | "pause_all"
    | "stop_tracking"
    | "manual_state";
  manualState?: TrackingCommand["manualState"];
}) => {
  const settings = vault.getNotificationSettings();
  if (activeNotification?.reason === "test_preview") {
    dismissDesktopNotification();
    return composeState();
  }

  switch (payload.action) {
    case "dismiss":
      suppressNotificationUntil = Date.now() + 1_500;
      dismissDesktopNotification();
      return composeState();
    case "resume_tracking": {
      const currentSnapshot = vault.getSnapshot();
      const remainingMs = currentSnapshot.pausedRemainingMs ?? activeNotification?.pausedRemainingMs;
      suppressNotificationUntil = Date.now() + 1_500;
      dismissDesktopNotification();
      return handleCommand({
        action: "RESUME",
        profileId: currentSnapshot.profileId ?? vault.getProfiles()[0]?.id,
        remainingMs,
        issuedAt: new Date().toISOString()
      });
    }
    case "start_timer":
      suppressNotificationUntil = Date.now() + 1_500;
      dismissDesktopNotification();
      const currentSnapshot = vault.getSnapshot();
      if (
        currentSnapshot.timerEndsAt &&
        new Date(currentSnapshot.timerEndsAt).getTime() <= Date.now() &&
        currentSnapshot.profileId &&
        !currentSnapshot.paused &&
        !currentSnapshot.manualOverride
      ) {
        return handleCommand({
          action: "SKIP_PHASE",
          issuedAt: new Date().toISOString()
        });
      }
      if (currentSnapshot.paused || currentSnapshot.manualOverride) {
        return handleCommand({
          action: "RESUME",
          profileId: currentSnapshot.profileId ?? vault.getProfiles()[0]?.id,
          remainingMs: currentSnapshot.pausedRemainingMs ?? activeNotification?.pausedRemainingMs,
          issuedAt: new Date().toISOString()
        });
      }
      return composeState();
    case "snooze_short":
      return snoozeDesktopNotification(settings.shortSnoozeMinutes);
    case "snooze_long":
      return snoozeDesktopNotification(settings.longSnoozeMinutes);
    case "skip_phase":
      suppressNotificationUntil = Date.now() + 1_500;
      const skipSnapshot = vault.getSnapshot();
      const shouldSkipUpcomingPhase =
        activeNotification?.reason === "phase_transition" &&
        !!skipSnapshot.timerEndsAt &&
        new Date(skipSnapshot.timerEndsAt).getTime() <= Date.now();
      dismissDesktopNotification();
      const firstSkip = handleCommand({
        action: "SKIP_PHASE",
        issuedAt: new Date().toISOString()
      });
      if (shouldSkipUpcomingPhase) {
        return handleCommand({
          action: "SKIP_PHASE",
          issuedAt: new Date().toISOString()
        });
      }
      return firstSkip;
    case "route_phone": {
      suppressNotificationUntil = Date.now() + 1_500;
      dismissDesktopNotification();
      const currentRoute = vault.getSnapshot().currentRoute;
      const route = currentRoute === "desktop" ? "both" : "telegram";
      return handleCommand({
        action: "ROUTE_NOTIFICATIONS",
        route,
        issuedAt: new Date().toISOString()
      });
    }
    case "pause_all":
      dismissDesktopNotification();
      return handleCommand({
        action: "PAUSE_ALL",
        issuedAt: new Date().toISOString()
      });
    case "stop_tracking":
      dismissDesktopNotification();
      return handleCommand({
        action: "STOP",
        issuedAt: new Date().toISOString()
      });
    case "manual_state":
      dismissDesktopNotification();
      return handleCommand({
        action: "SET_MANUAL_STATE",
        manualState: payload.manualState,
        issuedAt: new Date().toISOString()
      });
  }
};

app.on("second-instance", () => {
  focusPrimaryWindow();
});

app.whenReady().then(async () => {
  vault = new LocalVault(path.join(app.getPath("userData"), "standly.sqlite"));
  ipcMain.handle("standly:bootstrap", () => composeState());
  ipcMain.handle("standly:command", (_event, command: TrackingCommand) => handleCommand(command));
  ipcMain.handle("standly:set-language", async (_event, language: string) => {
    vault.saveLanguage(resolveLocale(language));
    configureTray();
    broadcastState();
    await syncUserPreferences();
    return composeState();
  });
  ipcMain.handle("standly:set-timezone", async (_event, timezone: string) => {
    vault.saveTimezone(resolveTimeZone(timezone));
    broadcastState();
    await syncUserPreferences();
    return composeState();
  });
  ipcMain.handle("standly:set-server-config", async (_event, patch: { enabled?: boolean; baseUrl?: string }) => {
    const current = vault.getServerConfig();
    let normalizedBaseUrl = patch.baseUrl ? patch.baseUrl : current.baseUrl;

    if ((patch.enabled ?? current.enabled) && normalizedBaseUrl) {
      normalizedBaseUrl = (await resolveServerEndpoints(normalizedBaseUrl)).apiBaseUrl;
    }

    const next = vault.saveServerConfig({
      ...patch,
      baseUrl: normalizedBaseUrl,
      connected: patch.enabled === false ? false : vault.getServerConfig().connected,
      lastError: undefined
    });
    broadcastState();
    if (next.enabled && vault.getAuthSession()) {
      await refreshRealtimeConnection();
      await syncUserPreferences();
      return performSync();
    }
    if (!next.enabled) {
      disconnectRealtime();
      vault.saveRemoteStatsOverview(undefined);
    }
    if (next.enabled && !vault.getAuthSession()) {
      vault.saveServerConfig({
        connected: false,
        lastError: AUTH_REQUIRED_ERROR
      });
      broadcastState();
    }
    return next;
  });
  ipcMain.handle(
    "standly:login",
    (_event, payload: { email: string; password: string; displayName?: string }) => authenticateDesktop("login", payload)
  );
  ipcMain.handle(
    "standly:register",
    (_event, payload: { email: string; password: string; displayName?: string }) => authenticateDesktop("register", payload)
  );
  ipcMain.handle("standly:update-account", (_event, payload: { displayName: string }) => updateAccountProfile(payload));
  ipcMain.handle(
    "standly:update-password",
    (_event, payload: { currentPassword: string; newPassword: string }) => updateAccountPassword(payload)
  );
  ipcMain.handle("standly:create-custom-profile", (_event, payload: CustomProfileDraft) => createCustomProfile(payload));
  ipcMain.handle("standly:logout", () => {
    clearSession();
    configureTray();
    return composeState();
  });
  ipcMain.handle("standly:sync-now", () => performSync());
  ipcMain.handle("standly:get-telegram-status", () => getTelegramStatus());
  ipcMain.handle("standly:create-telegram-link-code", () => createTelegramLinkCode());
  ipcMain.handle("standly:unlink-telegram", () => unlinkTelegram());
  ipcMain.handle("standly:export-backup", (_event, scope: BackupScope) =>
    scope === "server" ? exportServerBackup() : exportLocalBackup()
  );
  ipcMain.handle("standly:import-backup", (_event, payload: { scope: BackupScope; mode: BackupMode }) =>
    payload.scope === "server" ? importServerBackup(payload.mode) : importLocalBackup(payload.mode)
  );
  ipcMain.handle("standly:toggle-overlay", () => {
    toggleOverlay();
    return vault.getOverlaySettings();
  });
  ipcMain.handle("standly:preview-overlay", () => previewOverlay());
  ipcMain.handle("standly:preview-alert", () => previewDesktopAlert("desktop"));
  ipcMain.handle("standly:open-external", (_event, url: string) => shell.openExternal(url));
  ipcMain.handle("standly:send-telegram-test-message", () => sendTelegramTestMessage());
  ipcMain.handle("standly:set-overlay-bounds", (_event, patch: Partial<import("./local-vault").OverlaySettings>) =>
    setOverlayWindowBounds(patch)
  );
  ipcMain.handle("standly:update-overlay", (_event, patch: Partial<import("./local-vault").OverlaySettings>) => {
    const next = vault.saveOverlaySettings({ ...vault.getOverlaySettings(), ...patch });
    applyOverlayWindowSettings(next);
    broadcastState();
    return next;
  });
  ipcMain.handle("standly:update-notification-settings", (_event, patch: Partial<NotificationSettings>) => {
    const next = vault.saveNotificationSettings(patch);
    applyNotificationWindowSettings(next);
    broadcastState();
    return next;
  });
  ipcMain.handle("standly:choose-notification-sound", async () => {
    const filePath = await pickNotificationSoundPath();
    if (!filePath) {
      return vault.getNotificationSettings();
    }
    const next = vault.saveNotificationSettings({ soundFilePath: filePath, soundPresetId: undefined });
    broadcastState();
    return next;
  });
  ipcMain.handle("standly:clear-notification-sound", () => {
    const next = vault.saveNotificationSettings({ soundFilePath: undefined, soundPresetId: undefined });
    broadcastState();
    return next;
  });
  ipcMain.handle("standly:test-notification-sound", () => {
    playDesktopAlertSound(vault.getNotificationSettings(), { force: true });
    return { ok: true };
  });
  ipcMain.handle("standly:update-shortcuts", (_event, patch: Partial<ShortcutSettings>) => {
    const next = vault.saveShortcutSettings(patch);
    return registerShortcutAccelerators(next);
  });
  ipcMain.handle("standly:update-launch-settings", (_event, patch: Partial<LaunchSettings>) => {
    const next = vault.saveLaunchSettings(patch);
    applyLaunchSettings(next);
    broadcastState();
    return next;
  });
  ipcMain.handle("standly:set-notification-expanded", (_event, expanded: boolean) => {
    notificationExpanded = expanded;
    applyNotificationWindowSettings(vault.getNotificationSettings());
    return { expanded: notificationExpanded };
  });
  ipcMain.handle("standly:notification-action", (_event, payload: Parameters<typeof runNotificationAction>[0]) =>
    runNotificationAction(payload)
  );

  await createMainWindow();
  applyLaunchSettings(vault.getLaunchSettings());
  registerShortcutAccelerators();
  configureTray();

  if (!shouldLaunchMainWindowInBackground()) {
    setTimeout(() => ensurePrimaryWindowVisible(), 150);
    setTimeout(() => ensurePrimaryWindowVisible(), 600);
  }

  setTimeout(async () => {
    try {
      await createOverlayWindow();
    } catch (error) {
      console.error("[standly:overlay] startup disabled after load failure", error);
      overlayWindow = undefined;
    }
  }, 350);

  setTimeout(async () => {
    try {
      await createNotificationWindow();
    } catch (error) {
      console.error("[standly:notification] startup disabled after load failure", error);
      notificationWindow = undefined;
    }
  }, 700);

  setInterval(advanceIfNeeded, 15_000);
  setInterval(() => {
    void refreshLiveStats();
  }, liveStatsRefreshIntervalMs);
  setInterval(() => {
    void performSync();
  }, syncIntervalMs);

  schedulePhaseAdvanceCheck();
  void performSync();
});

app.on("activate", () => {
  focusPrimaryWindow();
});

app.on("window-all-closed", () => {
  // Keep the process alive for tray-first behavior.
});

app.on("will-quit", () => {
  unregisterShortcutAccelerators();
});
