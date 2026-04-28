"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/main/main.ts
var import_electron2 = require("electron");
var import_node_fs2 = require("fs");
var import_node_path2 = __toESM(require("path"), 1);
var import_node_url = require("url");
var import_backup = require("@standly/backup");
var import_contracts = require("@standly/contracts");
var import_domain2 = require("@standly/domain");
var import_i18n2 = require("@standly/i18n");
var import_socket = require("socket.io-client");
var import_ulid2 = require("ulid");

// src/main/local-vault.ts
var import_node_fs = require("fs");
var import_node_path = __toESM(require("path"), 1);
var import_electron = require("electron");
var import_domain = require("@standly/domain");
var import_i18n = require("@standly/i18n");
var import_ulid = require("ulid");
var timeZoneFormatterCache = /* @__PURE__ */ new Map();
var isoDateInTimeZone = (value = /* @__PURE__ */ new Date(), timeZone = "UTC") => {
  const formatter = timeZoneFormatterCache.get(timeZone) ?? new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  if (!timeZoneFormatterCache.has(timeZone)) {
    timeZoneFormatterCache.set(timeZone, formatter);
  }
  const parts = formatter.formatToParts(value);
  const year = parts.find((part) => part.type === "year")?.value ?? "0000";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  const day = parts.find((part) => part.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
};
var DEFAULT_USER_ID = "local-user";
var DEFAULT_OVERLAY = {
  visible: true,
  opacity: 0.92,
  width: 320,
  height: 76,
  locked: true
};
var DEFAULT_NOTIFICATIONS = {
  soundEnabled: true,
  volume: 0.8,
  visibleOnFullScreen: true,
  shortSnoozeMinutes: 1,
  longSnoozeMinutes: 5,
  locked: true
};
var DEFAULT_SHORTCUTS = {
  enabled: true,
  playPause: "CommandOrControl+Alt+P",
  stop: "CommandOrControl+Alt+S",
  nextPhase: "CommandOrControl+Alt+N"
};
var DEFAULT_LAUNCH_SETTINGS = {
  launchAtStartup: false,
  openWindowOnStartup: true
};
var DEFAULT_SERVER = {
  enabled: false,
  baseUrl: "http://127.0.0.1:4000",
  connected: false
};
var DEFAULT_TIMEZONE = (0, import_i18n.resolveTimeZone)(Intl.DateTimeFormat().resolvedOptions().timeZone);
var normalizeBaseUrl = (value) => value.trim().replace(/\/+$/, "");
var createEmptyVault = () => ({
  settings: {},
  profiles: {},
  events: {},
  syncOps: {}
});
var LocalVault = class {
  filePath;
  clock;
  data;
  constructor(dbPath) {
    this.filePath = dbPath.endsWith(".sqlite") ? dbPath.replace(/\.sqlite$/i, ".json") : `${dbPath}.json`;
    this.data = this.loadDocument();
    this.seedProfiles();
    this.ensureDefaults();
    this.clock = new import_domain.HybridLogicalClock(this.getDeviceId());
    const lastHlc = this.getSetting("hlc_last");
    if (lastHlc) {
      this.clock.merge(lastHlc);
    }
  }
  loadDocument() {
    if (!(0, import_node_fs.existsSync)(this.filePath)) {
      this.ensureDirectory();
      return createEmptyVault();
    }
    try {
      const raw = (0, import_node_fs.readFileSync)(this.filePath, "utf8");
      const parsed = JSON.parse(raw);
      return {
        settings: parsed.settings ?? {},
        profiles: parsed.profiles ?? {},
        events: parsed.events ?? {},
        syncOps: parsed.syncOps ?? {}
      };
    } catch {
      return createEmptyVault();
    }
  }
  ensureDirectory() {
    (0, import_node_fs.mkdirSync)(import_node_path.default.dirname(this.filePath), { recursive: true });
  }
  persist() {
    this.ensureDirectory();
    (0, import_node_fs.writeFileSync)(this.filePath, JSON.stringify(this.data, null, 2), "utf8");
  }
  ensureDefaults() {
    if (!this.getSetting("device_id")) {
      this.setSetting("device_id", (0, import_ulid.ulid)());
    }
    if (!this.getSetting("engine_snapshot")) {
      this.setSetting("engine_snapshot", (0, import_domain.createIdleSnapshot)());
    }
    if (!this.getSetting("overlay")) {
      this.setSetting("overlay", DEFAULT_OVERLAY);
    }
    if (!this.getSetting("notification_settings")) {
      this.setSetting("notification_settings", DEFAULT_NOTIFICATIONS);
    }
    if (!this.getSetting("shortcut_settings")) {
      this.setSetting("shortcut_settings", DEFAULT_SHORTCUTS);
    }
    if (!this.getSetting("launch_settings")) {
      this.setSetting("launch_settings", DEFAULT_LAUNCH_SETTINGS);
    }
    if (!this.getSetting("server_config")) {
      this.setSetting("server_config", DEFAULT_SERVER);
    }
    if (!this.getSetting("timezone")) {
      this.setSetting("timezone", DEFAULT_TIMEZONE);
    }
  }
  seedProfiles() {
    let changed = false;
    for (const profile of import_domain.scientificProfiles) {
      const current = this.data.profiles[profile.id];
      if (!current || JSON.stringify(current.document) !== JSON.stringify(profile) || !current.readOnly) {
        this.data.profiles[profile.id] = {
          kind: profile.kind,
          readOnly: true,
          document: profile
        };
        changed = true;
      }
    }
    if (changed) {
      this.persist();
    }
  }
  getSetting(key) {
    return this.data.settings[key];
  }
  getSecretSetting(key) {
    const value = this.data.settings[key];
    if (!value) {
      return void 0;
    }
    const parsed = value;
    if (typeof parsed?.value !== "string") {
      return value;
    }
    if (parsed.encrypted) {
      if (!import_electron.safeStorage.isEncryptionAvailable()) {
        return void 0;
      }
      try {
        const decrypted = import_electron.safeStorage.decryptString(Buffer.from(parsed.value, "base64"));
        return JSON.parse(decrypted);
      } catch {
        delete this.data.settings[key];
        this.persist();
        return void 0;
      }
    }
    try {
      return JSON.parse(parsed.value);
    } catch {
      delete this.data.settings[key];
      this.persist();
      return void 0;
    }
  }
  setSetting(key, value) {
    this.data.settings[key] = value;
    this.persist();
  }
  setSecretSetting(key, value) {
    if (value === void 0) {
      delete this.data.settings[key];
      this.persist();
      return;
    }
    const payload = JSON.stringify(value);
    this.setSetting(
      key,
      import_electron.safeStorage.isEncryptionAvailable() ? {
        encrypted: true,
        value: import_electron.safeStorage.encryptString(payload).toString("base64")
      } : {
        encrypted: false,
        value: payload
      }
    );
  }
  nextHlc(issuedAt) {
    const value = this.clock.tick(new Date(issuedAt).getTime());
    this.setSetting("hlc_last", value);
    return value;
  }
  bootstrap() {
    const authSession = this.getAuthSession();
    const remoteStats = this.getRemoteStatsOverview();
    return {
      userId: authSession?.user.id ?? DEFAULT_USER_ID,
      deviceId: this.getDeviceId(),
      profiles: this.getProfiles(),
      snapshot: this.getSnapshot(),
      overlay: this.getOverlaySettings(),
      notificationSettings: this.getNotificationSettings(),
      shortcuts: this.getShortcutSettings(),
      launchSettings: this.getLaunchSettings(),
      language: this.getLanguage(),
      timezone: this.getTimezone(),
      server: this.getServerConfig(),
      auth: {
        authenticated: Boolean(authSession),
        user: authSession?.user,
        issuedAt: authSession?.issuedAt
      },
      summary: this.getServerConfig().enabled && remoteStats?.day ? remoteStats.day : this.getTodaySummary()
    };
  }
  getDeviceId() {
    return this.getSetting("device_id") ?? (0, import_ulid.ulid)();
  }
  getProfiles() {
    return Object.values(this.data.profiles).map((entry) => entry.document);
  }
  saveCustomProfile(profile) {
    this.data.profiles[profile.id] = {
      kind: profile.kind,
      readOnly: false,
      document: profile
    };
    this.persist();
    return profile;
  }
  replaceProfiles(profiles) {
    for (const profile of profiles) {
      this.data.profiles[profile.id] = {
        kind: profile.kind,
        readOnly: Boolean(profile.readOnly),
        document: profile
      };
    }
    this.persist();
  }
  getProfileMap() {
    return new Map(this.getProfiles().map((profile) => [profile.id, profile]));
  }
  getSnapshot() {
    return this.getSetting("engine_snapshot") ?? (0, import_domain.createIdleSnapshot)();
  }
  saveSnapshot(snapshot) {
    this.setSetting("engine_snapshot", snapshot);
  }
  getOverlaySettings() {
    return {
      ...DEFAULT_OVERLAY,
      ...this.getSetting("overlay") ?? {}
    };
  }
  getNotificationSettings() {
    const current = this.getSetting("notification_settings") ?? DEFAULT_NOTIFICATIONS;
    return {
      ...DEFAULT_NOTIFICATIONS,
      ...current,
      volume: Math.max(0, Math.min(1, Number.isFinite(current.volume) ? current.volume : DEFAULT_NOTIFICATIONS.volume)),
      soundPresetId: typeof current.soundPresetId === "string" && current.soundPresetId.trim().length > 0 ? current.soundPresetId.trim() : void 0,
      soundFilePath: typeof current.soundFilePath === "string" && current.soundFilePath.trim().length > 0 ? current.soundFilePath.trim() : void 0,
      shortSnoozeMinutes: Math.max(1, Math.min(60, current.shortSnoozeMinutes ?? DEFAULT_NOTIFICATIONS.shortSnoozeMinutes)),
      longSnoozeMinutes: Math.max(1, Math.min(240, current.longSnoozeMinutes ?? DEFAULT_NOTIFICATIONS.longSnoozeMinutes))
    };
  }
  getLanguage() {
    return (0, import_i18n.resolveLocale)(this.getSetting("language") ?? import_i18n.defaultLocale);
  }
  saveLanguage(language) {
    this.setSetting("language", language);
  }
  getShortcutSettings() {
    const current = this.getSetting("shortcut_settings") ?? DEFAULT_SHORTCUTS;
    return {
      ...DEFAULT_SHORTCUTS,
      ...current
    };
  }
  getLaunchSettings() {
    const current = this.getSetting("launch_settings") ?? DEFAULT_LAUNCH_SETTINGS;
    return {
      ...DEFAULT_LAUNCH_SETTINGS,
      ...current,
      launchAtStartup: Boolean(current.launchAtStartup),
      openWindowOnStartup: current.openWindowOnStartup !== false
    };
  }
  saveShortcutSettings(settings) {
    const next = {
      ...this.getShortcutSettings(),
      ...settings,
      enabled: settings.enabled ?? this.getShortcutSettings().enabled
    };
    this.setSetting("shortcut_settings", next);
    return next;
  }
  getTimezone() {
    return (0, import_i18n.resolveTimeZone)(this.getSetting("timezone"), DEFAULT_TIMEZONE);
  }
  saveTimezone(timezone) {
    this.setSetting("timezone", (0, import_i18n.resolveTimeZone)(timezone, DEFAULT_TIMEZONE));
  }
  getRemoteStatsOverview() {
    return this.getSetting("remote_stats_overview");
  }
  saveRemoteStatsOverview(overview) {
    if (!overview) {
      delete this.data.settings["remote_stats_overview"];
      this.persist();
      return void 0;
    }
    this.setSetting("remote_stats_overview", overview);
    return overview;
  }
  getServerConfig() {
    const current = this.getSetting("server_config") ?? DEFAULT_SERVER;
    return {
      ...DEFAULT_SERVER,
      ...current,
      baseUrl: normalizeBaseUrl(current.baseUrl || DEFAULT_SERVER.baseUrl)
    };
  }
  saveServerConfig(patch) {
    const current = this.getServerConfig();
    const next = {
      ...current,
      ...patch,
      baseUrl: normalizeBaseUrl(patch.baseUrl ?? current.baseUrl)
    };
    this.setSetting("server_config", next);
    return next;
  }
  getAuthSession() {
    return this.getSecretSetting("auth_session");
  }
  saveAuthSession(session) {
    this.setSecretSetting("auth_session", session);
  }
  saveOverlaySettings(settings) {
    this.setSetting("overlay", settings);
    return settings;
  }
  saveNotificationSettings(settings) {
    const next = {
      ...this.getNotificationSettings(),
      ...settings
    };
    next.volume = Math.max(0, Math.min(1, Number.isFinite(next.volume) ? next.volume : DEFAULT_NOTIFICATIONS.volume));
    next.soundPresetId = typeof next.soundPresetId === "string" && next.soundPresetId.trim().length > 0 ? next.soundPresetId.trim() : void 0;
    next.soundFilePath = typeof next.soundFilePath === "string" && next.soundFilePath.trim().length > 0 ? next.soundFilePath.trim() : void 0;
    next.shortSnoozeMinutes = Math.max(1, Math.min(60, Math.round(next.shortSnoozeMinutes)));
    next.longSnoozeMinutes = Math.max(next.shortSnoozeMinutes, Math.min(240, Math.round(next.longSnoozeMinutes)));
    this.setSetting("notification_settings", next);
    return next;
  }
  saveLaunchSettings(settings) {
    const next = {
      ...this.getLaunchSettings(),
      ...settings
    };
    next.launchAtStartup = Boolean(next.launchAtStartup);
    next.openWindowOnStartup = next.openWindowOnStartup !== false;
    this.setSetting("launch_settings", next);
    return next;
  }
  appendEvent(event) {
    const openEvent = Object.values(this.data.events).filter((item) => !item.endedAt).sort((left, right) => right.startedAt.localeCompare(left.startedAt))[0];
    if (openEvent?.id) {
      this.data.events[openEvent.id] = {
        ...openEvent,
        endedAt: event.startedAt
      };
    }
    this.data.events[event.id] = event;
    this.persist();
  }
  listEvents() {
    return Object.values(this.data.events).sort((left, right) => left.startedAt.localeCompare(right.startedAt));
  }
  getOpenEvent() {
    return this.listEvents().filter((event) => !event.endedAt).sort((left, right) => right.startedAt.localeCompare(left.startedAt))[0];
  }
  getTodaySummary() {
    const timeZone = (0, import_i18n.resolveTimeZone)(this.getTimezone());
    const today = isoDateInTimeZone(/* @__PURE__ */ new Date(), timeZone);
    const events = this.listEvents().filter((event) => isoDateInTimeZone(new Date(event.startedAt), timeZone) === today);
    const raw = (0, import_domain.summarizeEvents)(events, today);
    const openEvent = this.getOpenEvent();
    const liveSummary = openEvent && isoDateInTimeZone(new Date(openEvent.startedAt), timeZone) === today ? (0, import_domain.summarizeEvent)(openEvent, today, (0, import_domain.resolveLiveEventEndedAt)(this.getSnapshot(), (/* @__PURE__ */ new Date()).toISOString())) : (0, import_domain.createEmptySummary)(today);
    return (0, import_domain.mergeSummaries)(raw, liveSummary);
  }
  persistCommand(command) {
    const operation = {
      opId: (0, import_ulid.ulid)(),
      deviceId: this.getDeviceId(),
      hlc: this.nextHlc(command.issuedAt),
      entityType: "tracking_command",
      entityId: command.action,
      opType: "dispatch",
      actorType: "manual",
      payload: command,
      createdAt: command.issuedAt
    };
    this.data.syncOps[operation.opId] = {
      payload: operation,
      createdAt: operation.createdAt
    };
    this.persist();
  }
  listPendingSyncOperations() {
    return Object.values(this.data.syncOps).filter((entry) => !entry.ackedAt).sort((left, right) => left.createdAt.localeCompare(right.createdAt)).map((entry) => entry.payload);
  }
  markSyncOperationsApplied(opIds) {
    if (opIds.length === 0) {
      return;
    }
    const ackedAt = (/* @__PURE__ */ new Date()).toISOString();
    for (const opId of opIds) {
      const current = this.data.syncOps[opId];
      if (current) {
        this.data.syncOps[opId] = {
          ...current,
          ackedAt
        };
      }
    }
    this.persist();
  }
  exportPortableState() {
    const authSession = this.getAuthSession();
    return {
      userId: authSession?.user.id ?? DEFAULT_USER_ID,
      deviceId: this.getDeviceId(),
      settings: {
        snapshot: this.getSnapshot(),
        overlay: this.getOverlaySettings(),
        notificationSettings: this.getNotificationSettings(),
        shortcuts: this.getShortcutSettings(),
        launchSettings: this.getLaunchSettings(),
        language: this.getLanguage(),
        timezone: this.getTimezone(),
        serverConfig: {
          enabled: this.getServerConfig().enabled,
          baseUrl: this.getServerConfig().baseUrl
        }
      },
      profiles: this.getProfiles(),
      events: this.listEvents(),
      wallet: [],
      achievements: {},
      statsCache: {
        today: this.getTodaySummary()
      }
    };
  }
  importPortableState(mode, payload) {
    if (mode === "preview") {
      return this.bootstrap();
    }
    const preservedDeviceId = this.data.settings["device_id"];
    const preservedAuthSession = this.data.settings["auth_session"];
    const importedSettings = payload.settings ?? {};
    const importedProfiles = payload.profiles ?? [];
    const importedEvents = payload.events ?? [];
    if (mode === "replace") {
      this.data = createEmptyVault();
      if (preservedDeviceId) {
        this.data.settings["device_id"] = preservedDeviceId;
      }
      if (preservedAuthSession) {
        this.data.settings["auth_session"] = preservedAuthSession;
      }
    }
    if (importedSettings.snapshot) {
      this.data.settings.engine_snapshot = importedSettings.snapshot;
    }
    if (importedSettings.overlay) {
      this.data.settings.overlay = {
        ...DEFAULT_OVERLAY,
        ...importedSettings.overlay
      };
    }
    if (importedSettings.notificationSettings) {
      this.data.settings.notification_settings = {
        ...DEFAULT_NOTIFICATIONS,
        ...importedSettings.notificationSettings
      };
    }
    if (importedSettings.shortcuts) {
      this.data.settings.shortcut_settings = {
        ...DEFAULT_SHORTCUTS,
        ...importedSettings.shortcuts
      };
    }
    if (importedSettings.launchSettings) {
      this.data.settings.launch_settings = {
        ...DEFAULT_LAUNCH_SETTINGS,
        ...importedSettings.launchSettings
      };
    }
    if (importedSettings.language) {
      this.data.settings.language = importedSettings.language;
    }
    if (importedSettings.timezone) {
      this.data.settings.timezone = (0, import_i18n.resolveTimeZone)(importedSettings.timezone, DEFAULT_TIMEZONE);
    }
    if (importedSettings.serverConfig) {
      this.data.settings.server_config = {
        ...DEFAULT_SERVER,
        ...importedSettings.serverConfig,
        connected: false,
        lastError: void 0,
        lastCursor: void 0,
        lastSyncAt: void 0
      };
    }
    if (mode === "replace") {
      this.data.profiles = {};
    }
    for (const profile of importedProfiles) {
      this.data.profiles[profile.id] = {
        kind: profile.kind,
        readOnly: Boolean(profile.readOnly),
        document: profile
      };
    }
    if (mode === "replace") {
      this.data.events = {};
    }
    for (const event of importedEvents) {
      this.data.events[event.id] = event;
    }
    this.seedProfiles();
    this.ensureDefaults();
    this.persist();
    return this.bootstrap();
  }
};

// src/main/notification-reminders.ts
var routeIncludesDesktop = (route) => route === "desktop" || route === "both";
var buildNotificationSnapshotKey = (snapshot) => [
  snapshot.profileId ?? "-",
  snapshot.stageIndex,
  snapshot.phaseIndex,
  snapshot.currentState,
  snapshot.currentRoute,
  snapshot.paused ? 1 : 0,
  snapshot.manualOverride ?? "-",
  snapshot.timerEndsAt ?? "-",
  snapshot.pausedRemainingMs ?? "-"
].join("|");
var shouldReopenReminderForSnapshot = (snapshot, reminder, nowMs = Date.now()) => {
  if (!routeIncludesDesktop(snapshot.currentRoute)) {
    return false;
  }
  if (buildNotificationSnapshotKey(snapshot) !== reminder.snapshotKey) {
    return false;
  }
  switch (reminder.notification.reason) {
    case "tracking_paused":
      return snapshot.paused;
    case "manual_state":
      return Boolean(snapshot.manualOverride);
    case "phase_transition":
      return Boolean(
        snapshot.profileId && !snapshot.paused && !snapshot.manualOverride && snapshot.timerEndsAt && new Date(snapshot.timerEndsAt).getTime() <= nowMs
      );
    case "test_preview":
      return false;
  }
};

// src/main/notification-state.ts
var routeIncludesDesktop2 = (route) => route === "desktop" || route === "both";
var sameNotificationModel = (left, right) => left?.reason === right?.reason && left?.state === right?.state && left?.route === right?.route && left?.timerEndsAt === right?.timerEndsAt && left?.pausedRemainingMs === right?.pausedRemainingMs && left?.phaseLabel === right?.phaseLabel && left?.durationMinutes === right?.durationMinutes && left?.snapshotKey === right?.snapshotKey;
var buildTrackingPausedNotificationModel = (snapshot, preview) => {
  if (!routeIncludesDesktop2(snapshot.currentRoute) || !snapshot.paused) {
    return void 0;
  }
  return {
    reason: "tracking_paused",
    state: snapshot.currentState,
    route: snapshot.currentRoute,
    timerEndsAt: void 0,
    pausedRemainingMs: snapshot.pausedRemainingMs,
    phaseLabel: preview?.phaseLabel,
    durationMinutes: preview?.durationMinutes,
    snapshotKey: buildNotificationSnapshotKey(snapshot)
  };
};
var buildManualNotificationModel = (snapshot, preview) => {
  if (!routeIncludesDesktop2(snapshot.currentRoute) || !snapshot.manualOverride) {
    return void 0;
  }
  return {
    reason: "manual_state",
    state: snapshot.currentState,
    route: snapshot.currentRoute,
    timerEndsAt: snapshot.timerEndsAt,
    pausedRemainingMs: snapshot.pausedRemainingMs,
    phaseLabel: preview?.phaseLabel,
    durationMinutes: preview?.durationMinutes,
    snapshotKey: buildNotificationSnapshotKey(snapshot)
  };
};
var buildPhaseTransitionNotificationModel = (snapshot, preview, nowMs = Date.now()) => {
  if (!routeIncludesDesktop2(snapshot.currentRoute) || !snapshot.profileId || snapshot.paused || Boolean(snapshot.manualOverride) || !snapshot.timerEndsAt || new Date(snapshot.timerEndsAt).getTime() > nowMs) {
    return void 0;
  }
  return {
    reason: "phase_transition",
    state: preview?.state ?? snapshot.currentState,
    route: snapshot.currentRoute,
    timerEndsAt: snapshot.timerEndsAt,
    pausedRemainingMs: void 0,
    phaseLabel: preview?.phaseLabel,
    durationMinutes: preview?.durationMinutes,
    snapshotKey: buildNotificationSnapshotKey(snapshot)
  };
};
var reconcileNotificationModel = (snapshot, current, preview, nowMs = Date.now()) => {
  if (!current || !routeIncludesDesktop2(snapshot.currentRoute)) {
    return void 0;
  }
  switch (current.reason) {
    case "tracking_paused":
      return buildTrackingPausedNotificationModel(snapshot, preview);
    case "manual_state":
      return buildManualNotificationModel(snapshot, preview);
    case "phase_transition":
      return buildPhaseTransitionNotificationModel(snapshot, preview, nowMs);
    case "test_preview":
      return current;
  }
};

// src/main/main.ts
var mainWindow;
var overlayWindow;
var notificationWindow;
var tray;
var vault;
var isQuitting = false;
var realtimeSocket;
var realtimeSocketUrl;
var realtimeSocketToken;
var realtimeSyncTimer;
var phaseAdvanceTimer;
var notificationReminderTimer;
var activeNotification;
var pendingNotificationReminder;
var suppressNotificationUntil = 0;
var reminderSuppressNotificationUntil = 0;
var notificationExpanded = false;
var lastTelegramPhaseAlertAttemptKey;
var overlayBoundsPersistTimer;
var registeredShortcutAccelerators = [];
var windowsLocalAppData = process.env.LOCALAPPDATA;
if (process.platform === "win32" && windowsLocalAppData) {
  const sessionDataPath = import_node_path2.default.join(windowsLocalAppData, "Standly", "session-data");
  import_electron2.app.setPath("sessionData", sessionDataPath);
}
var hasSingleInstanceLock = import_electron2.app.requestSingleInstanceLock();
import_electron2.app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
var useDevServer = !import_electron2.app.isPackaged && process.env.STANDLY_USE_DEV_SERVER === "true";
var rendererUrl = useDevServer ? "http://127.0.0.1:5173" : void 0;
var rendererHtmlPath = import_node_path2.default.join(__dirname, "../dist/index.html");
var syncIntervalMs = 3e4;
var liveStatsRefreshIntervalMs = 5e3;
var AUTH_REQUIRED_ERROR = "auth_required";
var SESSION_EXPIRED_ERROR = "session_expired";
var AUTO_START_ARG = "--standly-auto-start";
var BACKGROUND_STARTUP_ARG = "--standly-background-startup";
var DEFAULT_ALERT_SOUND_PRESET_ID = "chord";
var STANDLY_APP_ID = "com.standly.desktop";
var NOTIFICATION_WINDOW_WIDTH = 320;
var NOTIFICATION_WINDOW_HEIGHT_COLLAPSED = 272;
var NOTIFICATION_WINDOW_HEIGHT_EXPANDED = 370;
var STANDLY_LOGO_SVG = `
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
  import_electron2.app.setAppUserModelId(STANDLY_APP_ID);
}
if (!hasSingleInstanceLock) {
  import_electron2.app.quit();
}
var getRendererEntry = (route = "", baseUrl = rendererUrl ?? "") => {
  const normalized = route.startsWith("#") ? route : route ? `#${route}` : "";
  return `${baseUrl}${normalized}`;
};
var loadRendererWindow = async (window, route = "", name = "window") => {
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
    await window.loadFile(rendererHtmlPath, hash ? { hash } : void 0);
    console.log(`[standly:${name}] loadFile ok`, rendererHtmlPath, hash ? `#${hash}` : "");
  } catch (error) {
    console.error(`[standly:${name}] loadFile failed`, rendererHtmlPath, hash ? `#${hash}` : "", error);
    throw error;
  }
};
var createStandlyNativeIcon = (size = 96) => {
  const svg = STANDLY_LOGO_SVG.replace('width="96"', `width="${size}"`).replace('height="96"', `height="${size}"`);
  return import_electron2.nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
};
var resolveDesktopIconAsset = (fileName) => {
  if (import_electron2.app.isPackaged) {
    return import_node_path2.default.join(process.resourcesPath, "build-resources", fileName);
  }
  return import_node_path2.default.join(__dirname, "../build-resources", fileName);
};
var getStandlyWindowIcon = (size = 128) => {
  const pngPath = resolveDesktopIconAsset("icon.png");
  if ((0, import_node_fs2.existsSync)(pngPath)) {
    const icon = import_electron2.nativeImage.createFromPath(pngPath);
    if (!icon.isEmpty()) {
      return icon.resize({ width: size, height: size });
    }
  }
  return createStandlyNativeIcon(size);
};
var getStandlyTrayIcon = () => {
  if (process.platform === "win32") {
    const icoPath = resolveDesktopIconAsset("icon.ico");
    if ((0, import_node_fs2.existsSync)(icoPath)) {
      return icoPath;
    }
  }
  const pngPath = resolveDesktopIconAsset("icon.png");
  if ((0, import_node_fs2.existsSync)(pngPath)) {
    const icon = import_electron2.nativeImage.createFromPath(pngPath);
    if (!icon.isEmpty()) {
      return icon.resize({ width: 20, height: 20 });
    }
  }
  return createStandlyNativeIcon(20);
};
var attachWindowDiagnostics = (window, name) => {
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
var getTranslate = () => (0, import_i18n2.createTranslator)(vault?.getLanguage?.() ?? import_i18n2.defaultLocale);
var composeState = () => ({
  ...vault.bootstrap(),
  notification: activeNotification ?? null
});
var routeIncludesDesktop3 = (route) => route === "desktop" || route === "both";
var routeRequiresServer = (route) => route === "telegram" || route === "both";
var addMinutesToNow = (minutes) => new Date(Date.now() + minutes * 6e4).toISOString();
var resolveOverlayPlacement = (settings) => {
  const workArea = import_electron2.screen.getPrimaryDisplay().workArea;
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
    x: hasStoredPosition ? Math.min(Math.max(settings.x, workArea.x), maxX) : defaultX,
    y: hasStoredPosition ? Math.min(Math.max(settings.y, workArea.y), maxY) : defaultY
  };
};
var resolveNotificationPlacement = (settings) => {
  const workArea = import_electron2.screen.getPrimaryDisplay().workArea;
  const height = notificationExpanded ? NOTIFICATION_WINDOW_HEIGHT_EXPANDED : NOTIFICATION_WINDOW_HEIGHT_COLLAPSED;
  const defaultX = workArea.x + Math.max(16, workArea.width - NOTIFICATION_WINDOW_WIDTH - 28);
  const defaultY = workArea.y + 96;
  const maxX = workArea.x + Math.max(0, workArea.width - NOTIFICATION_WINDOW_WIDTH);
  const maxY = workArea.y + Math.max(0, workArea.height - height);
  const hasStoredPosition = typeof settings.x === "number" && typeof settings.y === "number";
  return {
    width: NOTIFICATION_WINDOW_WIDTH,
    height,
    x: hasStoredPosition ? Math.min(Math.max(settings.x, workArea.x), maxX) : defaultX,
    y: hasStoredPosition ? Math.min(Math.max(settings.y, workArea.y), maxY) : defaultY
  };
};
var buildBackupFilename = (scope) => {
  const userId = vault?.bootstrap().auth.user?.id ?? vault?.bootstrap().userId ?? "local-user";
  return `standly-${scope}-${userId}-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}${import_backup.backupArchiveExtension}`;
};
var pickBackupSavePath = async (scope) => {
  const result = await import_electron2.dialog.showSaveDialog({
    defaultPath: import_node_path2.default.join(import_electron2.app.getPath("downloads"), buildBackupFilename(scope)),
    filters: [{ name: "Standly Backup", extensions: ["zip"] }]
  });
  if (result.canceled || !result.filePath) {
    return void 0;
  }
  return result.filePath.endsWith(import_backup.backupArchiveExtension) ? result.filePath : `${result.filePath}${import_backup.backupArchiveExtension}`;
};
var pickBackupOpenPath = async () => {
  const result = await import_electron2.dialog.showOpenDialog({
    title: "Import Standly backup",
    defaultPath: import_electron2.app.getPath("downloads"),
    filters: [{ name: "Standly Backup", extensions: ["zip"] }],
    properties: ["openFile"]
  });
  if (result.canceled || result.filePaths.length === 0) {
    return void 0;
  }
  return result.filePaths[0];
};
var pickNotificationSoundPath = async () => {
  const result = await import_electron2.dialog.showOpenDialog({
    title: "Choose alert sound",
    defaultPath: import_electron2.app.getPath("music"),
    filters: [
      { name: "Audio", extensions: ["mp3", "wav", "ogg", "m4a", "aac", "flac"] },
      { name: "All files", extensions: ["*"] }
    ],
    properties: ["openFile"]
  });
  if (result.canceled || result.filePaths.length === 0) {
    return void 0;
  }
  return result.filePaths[0];
};
var broadcastState = () => {
  const payload = composeState();
  mainWindow?.webContents.send("standly:state", payload);
  overlayWindow?.webContents.send("standly:state", payload);
  notificationWindow?.webContents.send("standly:state", payload);
};
var playDesktopAlertSound = (settings = vault.getNotificationSettings(), options) => {
  if (!settings.soundEnabled && !options?.force) {
    return;
  }
  const targetWindow = (mainWindow && !mainWindow.isDestroyed() ? mainWindow : void 0) ?? (notificationWindow && !notificationWindow.isDestroyed() ? notificationWindow : void 0) ?? (overlayWindow && !overlayWindow.isDestroyed() ? overlayWindow : void 0);
  if (!targetWindow) {
    return;
  }
  const customSoundPath = settings.soundFilePath;
  if (customSoundPath && (0, import_node_fs2.existsSync)(customSoundPath)) {
    targetWindow.webContents.send("standly:play-alert-sound", {
      url: (0, import_node_url.pathToFileURL)(customSoundPath).toString(),
      volume: settings.volume
    });
    return;
  }
  targetWindow.webContents.send("standly:play-alert-sound", {
    presetId: settings.soundPresetId ?? DEFAULT_ALERT_SOUND_PRESET_ID,
    volume: settings.volume
  });
};
var supportsNativeAutoLaunch = () => process.platform === "win32" || process.platform === "darwin";
var getWindowsAutoLaunchDescriptor = (settings) => {
  const args = [AUTO_START_ARG];
  if (!settings.openWindowOnStartup) {
    args.push(BACKGROUND_STARTUP_ARG);
  }
  if (process.defaultApp) {
    return {
      path: process.execPath,
      args: [import_electron2.app.getAppPath(), ...args],
      enabled: true,
      name: import_electron2.app.getName()
    };
  }
  return {
    args,
    enabled: true,
    name: import_electron2.app.getName()
  };
};
var applyLaunchSettings = (settings = vault.getLaunchSettings()) => {
  if (!supportsNativeAutoLaunch()) {
    return settings;
  }
  if (process.platform === "win32") {
    const descriptor = getWindowsAutoLaunchDescriptor(settings);
    import_electron2.app.setLoginItemSettings({
      openAtLogin: settings.launchAtStartup,
      ...descriptor
    });
    return settings;
  }
  import_electron2.app.setLoginItemSettings({
    openAtLogin: settings.launchAtStartup,
    openAsHidden: !settings.openWindowOnStartup
  });
  return settings;
};
var shouldLaunchMainWindowInBackground = () => {
  const explicitBackgroundArg = process.argv.includes(BACKGROUND_STARTUP_ARG) || import_electron2.app.commandLine.hasSwitch("standly-background-startup");
  if (explicitBackgroundArg) {
    return true;
  }
  if (process.platform !== "darwin") {
    return false;
  }
  try {
    const loginItemState = import_electron2.app.getLoginItemSettings();
    return Boolean(loginItemState.wasOpenedAsHidden);
  } catch {
    return false;
  }
};
var persistOverlayBounds = () => {
  if (!overlayWindow) {
    return;
  }
  const [x, y] = overlayWindow.getPosition();
  const [width, height] = overlayWindow.getSize();
  vault.saveOverlaySettings({
    ...vault.getOverlaySettings(),
    x,
    y,
    width,
    height
  });
  broadcastState();
};
var scheduleOverlayBoundsPersist = () => {
  if (overlayBoundsPersistTimer) {
    clearTimeout(overlayBoundsPersistTimer);
  }
  overlayBoundsPersistTimer = setTimeout(() => {
    overlayBoundsPersistTimer = void 0;
    persistOverlayBounds();
  }, 50);
};
var setOverlayWindowBounds = (patch) => {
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
var focusPrimaryWindow = () => {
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
var ensurePrimaryWindowVisible = () => {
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
var focusNotificationWindow = (retry = true) => {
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
var applyOverlayWindowSettings = (settings = vault.getOverlaySettings()) => {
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
  if (settings.width !== placement.width || settings.height !== placement.height || settings.x !== placement.x || settings.y !== placement.y) {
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
var applyNotificationWindowSettings = (settings = vault.getNotificationSettings()) => {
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
var dismissDesktopNotification = () => {
  activeNotification = void 0;
  notificationExpanded = false;
  notificationWindow?.hide();
  broadcastState();
};
var clearNotificationReminder = () => {
  if (notificationReminderTimer) {
    clearTimeout(notificationReminderTimer);
    notificationReminderTimer = void 0;
  }
  pendingNotificationReminder = void 0;
  reminderSuppressNotificationUntil = 0;
};
var scheduleNotificationReminder = (reminder) => {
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
var snoozeDesktopNotification = (snoozeMinutes) => {
  const snapshot = vault.getSnapshot();
  if (!activeNotification) {
    return handleCommand({
      action: "SNOOZE",
      snoozeMinutes,
      issuedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
  }
  const reminder = {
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
var clearPhaseAdvanceTimer = () => {
  if (phaseAdvanceTimer) {
    clearTimeout(phaseAdvanceTimer);
    phaseAdvanceTimer = void 0;
  }
};
var isPhaseDue = (snapshot) => Boolean(
  snapshot.profileId && !snapshot.paused && !snapshot.manualOverride && snapshot.timerEndsAt && new Date(snapshot.timerEndsAt).getTime() <= Date.now()
);
var getNextPhaseForSnapshot = (snapshot) => {
  if (!snapshot.profileId) {
    return void 0;
  }
  const profile = vault.getProfileMap().get(snapshot.profileId);
  if (!profile) {
    return void 0;
  }
  const stage = profile.stages[Math.min(snapshot.stageIndex, profile.stages.length - 1)];
  if (!stage || stage.phases.length === 0) {
    return void 0;
  }
  const nextPhaseIndex = (snapshot.phaseIndex + 1) % stage.phases.length;
  const cycled = nextPhaseIndex === 0;
  const nextStageIndex = cycled && snapshot.stageIndex < profile.stages.length - 1 ? snapshot.stageIndex + 1 : snapshot.stageIndex;
  const nextStage = profile.stages[Math.min(nextStageIndex, profile.stages.length - 1)];
  const nextPhase = nextStage?.phases[nextPhaseIndex];
  return nextPhase ? {
    state: nextPhase.kind,
    phaseLabel: nextPhase.label,
    durationMinutes: nextPhase.durationMinutes
  } : void 0;
};
var buildTelegramPhaseAlertAttemptKey = (snapshot, preview) => `${buildNotificationSnapshotKey(snapshot)}|${preview?.state ?? snapshot.currentState}|${preview?.durationMinutes ?? 0}`;
var toDesktopNotificationModel = (state, route, reason, timerEndsAt, options) => ({
  reason,
  state,
  route,
  timerEndsAt,
  pausedRemainingMs: options?.pausedRemainingMs,
  phaseLabel: options?.phaseLabel,
  durationMinutes: options?.durationMinutes,
  snapshotKey: options?.snapshotKey ?? buildNotificationSnapshotKey(vault.getSnapshot())
});
var syncDesktopNotificationForSnapshot = (snapshot) => {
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
  if (sameNotificationModel(nextModel, {
    reason: activeNotification.reason,
    state: activeNotification.state,
    route: activeNotification.route,
    timerEndsAt: activeNotification.timerEndsAt,
    pausedRemainingMs: activeNotification.pausedRemainingMs,
    phaseLabel: activeNotification.phaseLabel,
    durationMinutes: activeNotification.durationMinutes,
    snapshotKey: activeNotification.snapshotKey
  })) {
    return;
  }
  openDesktopNotification(nextModel.state, nextModel.route, nextModel.reason, nextModel.timerEndsAt, {
    pausedRemainingMs: nextModel.pausedRemainingMs,
    phaseLabel: nextModel.phaseLabel,
    durationMinutes: nextModel.durationMinutes,
    snapshotKey: nextModel.snapshotKey
  });
};
var openDesktopNotification = (state, route, reason, timerEndsAt, options) => {
  const nextModel = toDesktopNotificationModel(state, route, reason, timerEndsAt, options);
  const currentModel = activeNotification ? {
    reason: activeNotification.reason,
    state: activeNotification.state,
    route: activeNotification.route,
    timerEndsAt: activeNotification.timerEndsAt,
    pausedRemainingMs: activeNotification.pausedRemainingMs,
    phaseLabel: activeNotification.phaseLabel,
    durationMinutes: activeNotification.durationMinutes,
    snapshotKey: activeNotification.snapshotKey
  } : void 0;
  if (!routeIncludesDesktop3(route) || Date.now() < suppressNotificationUntil || Date.now() < reminderSuppressNotificationUntil) {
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
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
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
var createMainWindow = async () => {
  mainWindow = new import_electron2.BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1100,
    minHeight: 720,
    show: false,
    autoHideMenuBar: true,
    icon: getStandlyWindowIcon(256),
    webPreferences: {
      preload: import_node_path2.default.join(__dirname, "preload.cjs")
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
var createOverlayWindow = async () => {
  const overlay = vault.getOverlaySettings();
  const placement = resolveOverlayPlacement(overlay);
  overlayWindow = new import_electron2.BrowserWindow({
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
      preload: import_node_path2.default.join(__dirname, "preload.cjs")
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
var createNotificationWindow = async () => {
  notificationWindow = new import_electron2.BrowserWindow({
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
      preload: import_node_path2.default.join(__dirname, "preload.cjs")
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
var configureTray = () => {
  tray?.destroy();
  const t = getTranslate();
  tray = new import_electron2.Tray(getStandlyTrayIcon());
  const menu = import_electron2.Menu.buildFromTemplate([
    {
      label: t("showStandly"),
      click: () => mainWindow?.show()
    },
    {
      label: t("startTracking"),
      click: () => handleCommand({
        action: "START",
        profileId: vault.getProfiles()[0]?.id,
        issuedAt: (/* @__PURE__ */ new Date()).toISOString()
      })
    },
    {
      label: t("pauseAll"),
      click: () => handleCommand({
        action: "PAUSE_ALL",
        issuedAt: (/* @__PURE__ */ new Date()).toISOString()
      })
    },
    {
      label: t("stopTracking"),
      click: () => handleCommand({
        action: "STOP",
        issuedAt: (/* @__PURE__ */ new Date()).toISOString()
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
        import_electron2.app.quit();
      }
    }
  ]);
  tray.setToolTip(t("appName"));
  tray.setContextMenu(menu);
  tray.on("click", () => mainWindow?.show());
};
var toggleOverlay = () => {
  if (!overlayWindow) {
    return;
  }
  const nextVisible = !overlayWindow.isVisible();
  const next = vault.saveOverlaySettings({ ...vault.getOverlaySettings(), visible: nextVisible });
  applyOverlayWindowSettings(next);
  broadcastState();
};
var previewOverlay = () => {
  const settings = vault.getOverlaySettings();
  const next = settings.visible ? settings : vault.saveOverlaySettings({ ...settings, visible: true });
  applyOverlayWindowSettings(next);
  overlayWindow?.moveTop();
  overlayWindow?.showInactive();
  broadcastState();
  return next;
};
var previewDesktopAlert = (forcedRoute) => {
  const snapshot = vault.getSnapshot();
  const nextPhase = getNextPhaseForSnapshot(snapshot);
  const route = forcedRoute ?? snapshot.currentRoute;
  openDesktopNotification(snapshot.currentState, route, "test_preview", snapshot.paused ? void 0 : snapshot.timerEndsAt, {
    pausedRemainingMs: snapshot.paused ? snapshot.pausedRemainingMs : void 0,
    phaseLabel: nextPhase?.phaseLabel,
    durationMinutes: nextPhase?.durationMinutes
  });
  notificationWindow?.moveTop();
  return composeState();
};
var sendTelegramPhaseAlert = async (snapshot, preview) => {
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
var applyCommandLocally = (command, persistSyncOperation) => {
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
  const result = (0, import_domain2.applyTrackingCommand)(current, command, vault.getProfileMap());
  vault.saveSnapshot(result.snapshot);
  if (!isPhaseDue(result.snapshot)) {
    lastTelegramPhaseAlertAttemptKey = void 0;
  }
  schedulePhaseAdvanceCheck();
  for (const event of result.emittedEvents) {
    vault.appendEvent(event);
  }
  const nextPhase = getNextPhaseForSnapshot(result.snapshot);
  if (!routeIncludesDesktop3(result.snapshot.currentRoute)) {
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
    const model = buildManualNotificationModel(result.snapshot, nextPhase) ?? (command.action === "SKIP_PHASE" || command.action === "START" || command.action === "RESUME" ? buildPhaseTransitionNotificationModel(result.snapshot, nextPhase) : void 0);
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
var handleCommand = (command) => applyCommandLocally(
  {
    ...command,
    issuedAt: (/* @__PURE__ */ new Date()).toISOString()
  },
  true
);
var unregisterShortcutAccelerators = () => {
  for (const accelerator of registeredShortcutAccelerators) {
    try {
      import_electron2.globalShortcut.unregister(accelerator);
    } catch {
    }
  }
  registeredShortcutAccelerators = [];
};
var resolvePrimaryShortcutAction = () => {
  if (activeNotification) {
    if (activeNotification.reason === "test_preview") {
      return runNotificationAction({ action: "dismiss" });
    }
    return runNotificationAction({
      action: activeNotification.reason === "tracking_paused" || vault.getSnapshot().paused ? "resume_tracking" : "start_timer"
    });
  }
  const snapshot = vault.getSnapshot();
  if (snapshot.paused) {
    return handleCommand({
      action: "RESUME",
      profileId: snapshot.profileId ?? vault.getProfiles()[0]?.id,
      remainingMs: snapshot.pausedRemainingMs,
      issuedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
  }
  return handleCommand({
    action: "PAUSE_ALL",
    issuedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
};
var runShortcutAction = (action) => {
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
      issuedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
  }
  if (activeNotification?.reason === "test_preview") {
    return runNotificationAction({ action: "dismiss" });
  }
  return handleCommand({
    action: "SKIP_PHASE",
    issuedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
};
var registerShortcutAccelerators = (settings = vault.getShortcutSettings()) => {
  if (!import_electron2.app.isReady()) {
    return settings;
  }
  unregisterShortcutAccelerators();
  const nextSettings = {
    ...settings,
    lastError: void 0
  };
  if (!settings.enabled) {
    vault.saveShortcutSettings(nextSettings);
    return nextSettings;
  }
  const shortcutEntries = [
    ["playPause", settings.playPause],
    ["stop", settings.stop],
    ["nextPhase", settings.nextPhase]
  ];
  const failures = [];
  for (const [action, accelerator] of shortcutEntries) {
    const normalized = accelerator.trim();
    if (!normalized) {
      continue;
    }
    try {
      const registered = import_electron2.globalShortcut.register(normalized, () => {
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
  nextSettings.lastError = failures.length > 0 ? failures.join(", ") : void 0;
  vault.saveShortcutSettings(nextSettings);
  broadcastState();
  return nextSettings;
};
var advanceIfNeeded = () => {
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
var schedulePhaseAdvanceCheck = () => {
  clearPhaseAdvanceTimer();
  const snapshot = vault.getSnapshot();
  if (!snapshot.profileId || snapshot.paused || snapshot.manualOverride || !snapshot.timerEndsAt || !routeIncludesDesktop3(snapshot.currentRoute) && !routeRequiresServer(snapshot.currentRoute)) {
    return;
  }
  const nextPhase = getNextPhaseForSnapshot(snapshot);
  const attemptKey = buildTelegramPhaseAlertAttemptKey(snapshot, nextPhase);
  const overdueAndHandled = isPhaseDue(snapshot) && (routeIncludesDesktop3(snapshot.currentRoute) && activeNotification?.reason === "phase_transition" && activeNotification.snapshotKey === buildNotificationSnapshotKey(snapshot) || routeRequiresServer(snapshot.currentRoute) && lastTelegramPhaseAlertAttemptKey === attemptKey);
  if (overdueAndHandled) {
    return;
  }
  const delayMs = Math.max(200, new Date(snapshot.timerEndsAt).getTime() - Date.now() + 200);
  phaseAdvanceTimer = setTimeout(() => {
    phaseAdvanceTimer = void 0;
    advanceIfNeeded();
    schedulePhaseAdvanceCheck();
  }, delayMs);
};
var decodeJwtPayload = (token) => {
  try {
    const segment = token.split(".")[1];
    if (!segment) {
      return void 0;
    }
    const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(normalized.length + (4 - normalized.length % 4) % 4, "=");
    return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
  } catch {
    return void 0;
  }
};
var isTokenExpiringSoon = (token) => {
  const exp = decodeJwtPayload(token)?.exp;
  if (!exp) {
    return false;
  }
  return Date.now() >= exp * 1e3 - 6e4;
};
var resolveServerEndpoints = async (baseUrl) => {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  const discoveryResponse = await fetch(`${normalized}/v1/discovery`);
  if (!discoveryResponse.ok) {
    throw new Error(`Discovery failed with ${discoveryResponse.status}`);
  }
  const discovery = await discoveryResponse.json();
  return {
    apiBaseUrl: discovery.apiBaseUrl.replace(/\/v1$/, ""),
    wsUrl: discovery.wsUrl
  };
};
var disconnectRealtime = () => {
  clearTimeout(realtimeSyncTimer);
  realtimeSyncTimer = void 0;
  realtimeSocket?.removeAllListeners();
  realtimeSocket?.disconnect();
  realtimeSocket = void 0;
  realtimeSocketUrl = void 0;
  realtimeSocketToken = void 0;
};
var scheduleRealtimeSync = (delayMs = 500) => {
  clearTimeout(realtimeSyncTimer);
  realtimeSyncTimer = setTimeout(() => {
    void performSync();
  }, delayMs);
};
var connectRealtime = async () => {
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
  const socket = (0, import_socket.io)(endpoints.wsUrl, {
    transports: ["websocket"],
    auth: {
      token: session.accessToken,
      deviceId: vault.getDeviceId()
    },
    reconnection: true,
    reconnectionDelay: 1e3,
    reconnectionDelayMax: 5e3
  });
  realtimeSocket = socket;
  const syncOnEvent = (payload) => {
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
      lastError: void 0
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
        lastError: reason === "io client disconnect" ? void 0 : reason
      });
      broadcastState();
    }
  });
};
var refreshRealtimeConnection = async () => {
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
var ensureServerEnabledForRemoteFeatures = async (force = false) => {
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
    lastError: void 0
  });
  broadcastState();
  await refreshRealtimeConnection();
  return true;
};
var storeAuthSession = (payload) => {
  const parsed = import_contracts.authResponseSchema.parse(payload);
  const session = {
    accessToken: parsed.accessToken,
    refreshToken: parsed.refreshToken,
    user: parsed.user,
    issuedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  vault.saveAuthSession(session);
  void refreshRealtimeConnection();
  broadcastState();
  return session;
};
var clearSession = (lastError) => {
  disconnectRealtime();
  vault.saveAuthSession(void 0);
  vault.saveRemoteStatsOverview(void 0);
  vault.saveServerConfig({
    connected: false,
    lastError
  });
  broadcastState();
};
var updateStoredAuthUser = (patch) => {
  const session = vault.getAuthSession();
  if (!session) {
    return void 0;
  }
  const sanitizedPatch = Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== void 0)
  );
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
var refreshAuthSession = async (baseUrl) => {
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
var createAuthHeaders = async (baseUrl) => {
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
var authorizedFetch = async (baseUrl, pathname, init, retry = true) => {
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
var syncUserPreferences = async () => {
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
      lastError: void 0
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
var refreshRemoteStats = async (baseUrl) => {
  const server = vault.getServerConfig();
  const targetBaseUrl = baseUrl ?? server.baseUrl;
  if (!server.enabled || !targetBaseUrl || !vault.getAuthSession()) {
    return void 0;
  }
  const response = await authorizedFetch(targetBaseUrl, "/v1/stats/overview");
  if (!response.ok) {
    throw new Error(`stats_overview_failed_${response.status}`);
  }
  const overview = await response.json();
  vault.saveRemoteStatsOverview({
    ...overview,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  broadcastState();
  return overview;
};
var refreshLiveStats = async () => {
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
    }
  }
  broadcastState();
};
var refreshRemoteTrackingState = async (baseUrl) => {
  const response = await authorizedFetch(baseUrl, "/v1/tracking/state");
  if (!response.ok) {
    return void 0;
  }
  const payload = await response.json();
  if (!payload.snapshot) {
    return void 0;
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
var updateAccountProfile = async (payload) => {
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
  const updated = await response.json();
  updateStoredAuthUser({
    id: updated.id,
    email: updated.email,
    displayName: updated.displayName,
    roles: updated.roles
  });
  return composeState();
};
var updateAccountPassword = async (payload) => {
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
      const body = await response.json();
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
var buildCustomProfilePayload = (draft) => {
  const t = getTranslate();
  const phases = [
    draft.sittingMinutes > 0 ? {
      label: t("notificationSitFor", { minutes: draft.sittingMinutes }),
      kind: "sitting",
      durationMinutes: draft.sittingMinutes,
      points: 0
    } : void 0,
    draft.standingMinutes > 0 ? {
      label: t("notificationStandFor", { minutes: draft.standingMinutes }),
      kind: "standing",
      durationMinutes: draft.standingMinutes,
      points: 0
    } : void 0,
    draft.movingMinutes > 0 ? {
      label: t("notificationMoveFor", { minutes: draft.movingMinutes }),
      kind: "moving",
      durationMinutes: draft.movingMinutes,
      points: 0
    } : void 0
  ].filter(
    (phase) => Boolean(phase)
  );
  if (phases.length === 0) {
    throw new Error("custom_profile_requires_duration");
  }
  const summary = [
    draft.sittingMinutes > 0 ? `${(0, import_i18n2.translateState)("sitting", t)} ${t("telegramMinutesShort", { minutes: draft.sittingMinutes })}` : void 0,
    draft.standingMinutes > 0 ? `${(0, import_i18n2.translateState)("standing", t)} ${t("telegramMinutesShort", { minutes: draft.standingMinutes })}` : void 0,
    draft.movingMinutes > 0 ? `${(0, import_i18n2.translateState)("moving", t)} ${t("telegramMinutesShort", { minutes: draft.movingMinutes })}` : void 0
  ].filter(Boolean).join(" | ");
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
var createCustomProfile = async (draft) => {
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
    const profile2 = await response.json();
    vault.saveCustomProfile(profile2);
    broadcastState();
    await performSync();
    return profile2;
  }
  const profile = {
    id: (0, import_ulid2.ulid)(),
    kind: "custom",
    name: payload.name,
    summary: payload.summary,
    readOnly: false,
    tags: ["custom"],
    stages: payload.stages.map((stage) => ({
      ...stage,
      id: (0, import_ulid2.ulid)(),
      phases: stage.phases.map((phase) => ({
        ...phase,
        id: (0, import_ulid2.ulid)()
      }))
    }))
  };
  vault.saveCustomProfile(profile);
  broadcastState();
  return profile;
};
var getTelegramStatus = async () => {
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
  return response.json();
};
var createTelegramLinkCode = async () => {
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
  return response.json();
};
var unlinkTelegram = async () => {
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
  return response.json();
};
var sendTelegramTestMessage = async () => {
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
  return response.json();
};
var exportLocalBackup = async () => {
  const filePath = await pickBackupSavePath("local");
  if (!filePath) {
    return { ok: false, cancelled: true };
  }
  const portable = vault.exportPortableState();
  const archive = await (0, import_backup.createBackupArchive)({
    userId: portable.userId,
    deviceId: portable.deviceId,
    settings: portable.settings,
    profiles: portable.profiles,
    events: portable.events,
    wallet: portable.wallet,
    achievements: portable.achievements,
    statsCache: portable.statsCache
  });
  (0, import_node_fs2.writeFileSync)(filePath, Buffer.from(archive.archive));
  return {
    ok: true,
    scope: "local",
    filePath,
    summary: (0, import_backup.summarizeBackupArchive)({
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
    warnings: []
  };
};
var importLocalBackup = async (mode) => {
  const filePath = await pickBackupOpenPath();
  if (!filePath) {
    return { ok: false, cancelled: true };
  }
  const parsed = await (0, import_backup.parseBackupArchive)((0, import_node_fs2.readFileSync)(filePath));
  const summary = (0, import_backup.summarizeBackupArchive)(parsed);
  const rawSettings = parsed.payload.settings ?? {};
  vault.importPortableState(mode, {
    settings: {
      snapshot: rawSettings.snapshot,
      overlay: rawSettings.overlay,
      notificationSettings: rawSettings.notificationSettings,
      language: typeof rawSettings.language === "string" ? (0, import_i18n2.resolveLocale)(rawSettings.language) : void 0,
      serverConfig: rawSettings.serverConfig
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
    scope: "local",
    mode,
    filePath,
    summary,
    warnings: parsed.warnings
  };
};
var exportServerBackup = async () => {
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
  (0, import_node_fs2.writeFileSync)(filePath, Buffer.from(await response.arrayBuffer()));
  return {
    ok: true,
    scope: "server",
    filePath
  };
};
var importServerBackup = async (mode) => {
  const server = vault.getServerConfig();
  if (!server.enabled || !vault.getAuthSession()) {
    throw new Error(AUTH_REQUIRED_ERROR);
  }
  const filePath = await pickBackupOpenPath();
  if (!filePath) {
    return { ok: false, cancelled: true };
  }
  const endpoints = await resolveServerEndpoints(server.baseUrl);
  const archiveBase64 = (0, import_node_fs2.readFileSync)(filePath).toString("base64");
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
  const payload = await response.json();
  await performSync();
  return {
    ok: true,
    scope: "server",
    mode,
    filePath,
    ...payload
  };
};
var authenticateDesktop = async (mode, payload) => {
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
    lastError: void 0
  });
  configureTray();
  await refreshRealtimeConnection();
  if (mode === "register") {
    await syncUserPreferences();
  }
  await performSync();
  return composeState();
};
var performSync = async () => {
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
      const me = await meResponse.json();
      const session2 = vault.getAuthSession();
      if (session2 && (me.displayName && me.displayName !== session2.user.displayName || me.email && me.email !== session2.user.email)) {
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
      const preferences = await preferencesResponse.json();
      let preferencesChanged = false;
      if (preferences.language && (0, import_i18n2.resolveLocale)(preferences.language) !== vault.getLanguage()) {
        vault.saveLanguage((0, import_i18n2.resolveLocale)(preferences.language));
        preferencesChanged = true;
      }
      if (preferences.timezone && (0, import_i18n2.resolveTimeZone)(preferences.timezone) !== vault.getTimezone()) {
        vault.saveTimezone((0, import_i18n2.resolveTimeZone)(preferences.timezone));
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
    }
    const sessionResponse = await authorizedFetch(normalizedBaseUrl, "/v1/sync/session", {
      method: "POST"
    });
    if (!sessionResponse.ok) {
      throw new Error(`sync_session_failed_${sessionResponse.status}`);
    }
    const session = await sessionResponse.json();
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
    const exchange = await exchangeResponse.json();
    vault.markSyncOperationsApplied(exchange.applied);
    for (const operation of exchange.remoteOperations) {
      if (operation.deviceId === vault.getDeviceId()) {
        continue;
      }
      if (operation.entityType !== "tracking_command") {
        continue;
      }
      const parsed = import_contracts.trackingCommandSchema.safeParse(operation.payload);
      if (parsed.success) {
        applyCommandLocally(parsed.data, false);
      }
    }
    const profilesResponse = await authorizedFetch(normalizedBaseUrl, "/v1/profiles");
    if (profilesResponse.ok) {
      const profiles = await profilesResponse.json();
      vault.replaceProfiles(profiles);
    }
    try {
      await refreshRemoteTrackingState(normalizedBaseUrl);
    } catch {
    }
    const currentSession = vault.getAuthSession();
    if (currentSession) {
      vault.saveServerConfig({
        enabled: true,
        baseUrl: normalizedBaseUrl,
        connected: true,
        lastSyncAt: (/* @__PURE__ */ new Date()).toISOString(),
        lastCursor: exchange.cursor,
        lastError: void 0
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
var runNotificationAction = async (payload) => {
  const settings = vault.getNotificationSettings();
  if (activeNotification?.reason === "test_preview") {
    dismissDesktopNotification();
    return composeState();
  }
  switch (payload.action) {
    case "dismiss":
      suppressNotificationUntil = Date.now() + 1500;
      dismissDesktopNotification();
      return composeState();
    case "resume_tracking": {
      const currentSnapshot2 = vault.getSnapshot();
      const remainingMs = currentSnapshot2.pausedRemainingMs ?? activeNotification?.pausedRemainingMs;
      suppressNotificationUntil = Date.now() + 1500;
      dismissDesktopNotification();
      return handleCommand({
        action: "RESUME",
        profileId: currentSnapshot2.profileId ?? vault.getProfiles()[0]?.id,
        remainingMs,
        issuedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
    }
    case "start_timer":
      suppressNotificationUntil = Date.now() + 1500;
      dismissDesktopNotification();
      const currentSnapshot = vault.getSnapshot();
      if (currentSnapshot.timerEndsAt && new Date(currentSnapshot.timerEndsAt).getTime() <= Date.now() && currentSnapshot.profileId && !currentSnapshot.paused && !currentSnapshot.manualOverride) {
        return handleCommand({
          action: "SKIP_PHASE",
          issuedAt: (/* @__PURE__ */ new Date()).toISOString()
        });
      }
      if (currentSnapshot.paused || currentSnapshot.manualOverride) {
        return handleCommand({
          action: "RESUME",
          profileId: currentSnapshot.profileId ?? vault.getProfiles()[0]?.id,
          remainingMs: currentSnapshot.pausedRemainingMs ?? activeNotification?.pausedRemainingMs,
          issuedAt: (/* @__PURE__ */ new Date()).toISOString()
        });
      }
      return composeState();
    case "snooze_short":
      return snoozeDesktopNotification(settings.shortSnoozeMinutes);
    case "snooze_long":
      return snoozeDesktopNotification(settings.longSnoozeMinutes);
    case "skip_phase":
      suppressNotificationUntil = Date.now() + 1500;
      const skipSnapshot = vault.getSnapshot();
      const shouldSkipUpcomingPhase = activeNotification?.reason === "phase_transition" && !!skipSnapshot.timerEndsAt && new Date(skipSnapshot.timerEndsAt).getTime() <= Date.now();
      dismissDesktopNotification();
      const firstSkip = handleCommand({
        action: "SKIP_PHASE",
        issuedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      if (shouldSkipUpcomingPhase) {
        return handleCommand({
          action: "SKIP_PHASE",
          issuedAt: (/* @__PURE__ */ new Date()).toISOString()
        });
      }
      return firstSkip;
    case "route_phone": {
      suppressNotificationUntil = Date.now() + 1500;
      dismissDesktopNotification();
      const currentRoute = vault.getSnapshot().currentRoute;
      const route = currentRoute === "desktop" ? "both" : "telegram";
      return handleCommand({
        action: "ROUTE_NOTIFICATIONS",
        route,
        issuedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
    }
    case "pause_all":
      dismissDesktopNotification();
      return handleCommand({
        action: "PAUSE_ALL",
        issuedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
    case "stop_tracking":
      dismissDesktopNotification();
      return handleCommand({
        action: "STOP",
        issuedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
    case "manual_state":
      dismissDesktopNotification();
      return handleCommand({
        action: "SET_MANUAL_STATE",
        manualState: payload.manualState,
        issuedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
  }
};
import_electron2.app.on("second-instance", () => {
  focusPrimaryWindow();
});
import_electron2.app.whenReady().then(async () => {
  vault = new LocalVault(import_node_path2.default.join(import_electron2.app.getPath("userData"), "standly.sqlite"));
  import_electron2.ipcMain.handle("standly:bootstrap", () => composeState());
  import_electron2.ipcMain.handle("standly:command", (_event, command) => handleCommand(command));
  import_electron2.ipcMain.handle("standly:set-language", async (_event, language) => {
    vault.saveLanguage((0, import_i18n2.resolveLocale)(language));
    configureTray();
    broadcastState();
    await syncUserPreferences();
    return composeState();
  });
  import_electron2.ipcMain.handle("standly:set-timezone", async (_event, timezone) => {
    vault.saveTimezone((0, import_i18n2.resolveTimeZone)(timezone));
    broadcastState();
    await syncUserPreferences();
    return composeState();
  });
  import_electron2.ipcMain.handle("standly:set-server-config", async (_event, patch) => {
    const current = vault.getServerConfig();
    let normalizedBaseUrl = patch.baseUrl ? patch.baseUrl : current.baseUrl;
    if ((patch.enabled ?? current.enabled) && normalizedBaseUrl) {
      normalizedBaseUrl = (await resolveServerEndpoints(normalizedBaseUrl)).apiBaseUrl;
    }
    const next = vault.saveServerConfig({
      ...patch,
      baseUrl: normalizedBaseUrl,
      connected: patch.enabled === false ? false : vault.getServerConfig().connected,
      lastError: void 0
    });
    broadcastState();
    if (next.enabled && vault.getAuthSession()) {
      await refreshRealtimeConnection();
      await syncUserPreferences();
      return performSync();
    }
    if (!next.enabled) {
      disconnectRealtime();
      vault.saveRemoteStatsOverview(void 0);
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
  import_electron2.ipcMain.handle(
    "standly:login",
    (_event, payload) => authenticateDesktop("login", payload)
  );
  import_electron2.ipcMain.handle(
    "standly:register",
    (_event, payload) => authenticateDesktop("register", payload)
  );
  import_electron2.ipcMain.handle("standly:update-account", (_event, payload) => updateAccountProfile(payload));
  import_electron2.ipcMain.handle(
    "standly:update-password",
    (_event, payload) => updateAccountPassword(payload)
  );
  import_electron2.ipcMain.handle("standly:create-custom-profile", (_event, payload) => createCustomProfile(payload));
  import_electron2.ipcMain.handle("standly:logout", () => {
    clearSession();
    configureTray();
    return composeState();
  });
  import_electron2.ipcMain.handle("standly:sync-now", () => performSync());
  import_electron2.ipcMain.handle("standly:get-telegram-status", () => getTelegramStatus());
  import_electron2.ipcMain.handle("standly:create-telegram-link-code", () => createTelegramLinkCode());
  import_electron2.ipcMain.handle("standly:unlink-telegram", () => unlinkTelegram());
  import_electron2.ipcMain.handle(
    "standly:export-backup",
    (_event, scope) => scope === "server" ? exportServerBackup() : exportLocalBackup()
  );
  import_electron2.ipcMain.handle(
    "standly:import-backup",
    (_event, payload) => payload.scope === "server" ? importServerBackup(payload.mode) : importLocalBackup(payload.mode)
  );
  import_electron2.ipcMain.handle("standly:toggle-overlay", () => {
    toggleOverlay();
    return vault.getOverlaySettings();
  });
  import_electron2.ipcMain.handle("standly:preview-overlay", () => previewOverlay());
  import_electron2.ipcMain.handle("standly:preview-alert", () => previewDesktopAlert("desktop"));
  import_electron2.ipcMain.handle("standly:open-external", (_event, url) => import_electron2.shell.openExternal(url));
  import_electron2.ipcMain.handle("standly:send-telegram-test-message", () => sendTelegramTestMessage());
  import_electron2.ipcMain.handle(
    "standly:set-overlay-bounds",
    (_event, patch) => setOverlayWindowBounds(patch)
  );
  import_electron2.ipcMain.handle("standly:update-overlay", (_event, patch) => {
    const next = vault.saveOverlaySettings({ ...vault.getOverlaySettings(), ...patch });
    applyOverlayWindowSettings(next);
    broadcastState();
    return next;
  });
  import_electron2.ipcMain.handle("standly:update-notification-settings", (_event, patch) => {
    const next = vault.saveNotificationSettings(patch);
    applyNotificationWindowSettings(next);
    broadcastState();
    return next;
  });
  import_electron2.ipcMain.handle("standly:choose-notification-sound", async () => {
    const filePath = await pickNotificationSoundPath();
    if (!filePath) {
      return vault.getNotificationSettings();
    }
    const next = vault.saveNotificationSettings({ soundFilePath: filePath, soundPresetId: void 0 });
    broadcastState();
    return next;
  });
  import_electron2.ipcMain.handle("standly:clear-notification-sound", () => {
    const next = vault.saveNotificationSettings({ soundFilePath: void 0, soundPresetId: void 0 });
    broadcastState();
    return next;
  });
  import_electron2.ipcMain.handle("standly:test-notification-sound", () => {
    playDesktopAlertSound(vault.getNotificationSettings(), { force: true });
    return { ok: true };
  });
  import_electron2.ipcMain.handle("standly:update-shortcuts", (_event, patch) => {
    const next = vault.saveShortcutSettings(patch);
    return registerShortcutAccelerators(next);
  });
  import_electron2.ipcMain.handle("standly:update-launch-settings", (_event, patch) => {
    const next = vault.saveLaunchSettings(patch);
    applyLaunchSettings(next);
    broadcastState();
    return next;
  });
  import_electron2.ipcMain.handle("standly:set-notification-expanded", (_event, expanded) => {
    notificationExpanded = expanded;
    applyNotificationWindowSettings(vault.getNotificationSettings());
    return { expanded: notificationExpanded };
  });
  import_electron2.ipcMain.handle(
    "standly:notification-action",
    (_event, payload) => runNotificationAction(payload)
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
      overlayWindow = void 0;
    }
  }, 350);
  setTimeout(async () => {
    try {
      await createNotificationWindow();
    } catch (error) {
      console.error("[standly:notification] startup disabled after load failure", error);
      notificationWindow = void 0;
    }
  }, 700);
  setInterval(advanceIfNeeded, 15e3);
  setInterval(() => {
    void refreshLiveStats();
  }, liveStatsRefreshIntervalMs);
  setInterval(() => {
    void performSync();
  }, syncIntervalMs);
  schedulePhaseAdvanceCheck();
  void performSync();
});
import_electron2.app.on("activate", () => {
  focusPrimaryWindow();
});
import_electron2.app.on("window-all-closed", () => {
});
import_electron2.app.on("will-quit", () => {
  unregisterShortcutAccelerators();
});
