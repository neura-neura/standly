import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { safeStorage } from "electron";
import type {
  AuthUser,
  CustomProfile,
  NotificationRoute,
  Profile,
  StatsSummary,
  SyncOperation,
  TrackingCommand,
  TrackingEvent
} from "@standly/contracts";
import {
  createEmptySummary,
  createIdleSnapshot,
  HybridLogicalClock,
  mergeSummaries,
  resolveLiveEventEndedAt,
  scientificProfiles,
  summarizeEvent,
  summarizeEvents,
  type EngineSnapshot
} from "@standly/domain";
import { defaultLocale, resolveLocale, resolveTimeZone, type SupportedLocale } from "@standly/i18n";
import { ulid } from "ulid";

const timeZoneFormatterCache = new Map<string, Intl.DateTimeFormat>();

const isoDateInTimeZone = (value = new Date(), timeZone = "UTC") => {
  const formatter =
    timeZoneFormatterCache.get(timeZone) ??
    new Intl.DateTimeFormat("en-CA", {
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

export interface OverlaySettings {
  visible: boolean;
  opacity: number;
  width: number;
  height: number;
  locked: boolean;
  x?: number;
  y?: number;
}

export interface NotificationSettings {
  soundEnabled: boolean;
  volume: number;
  soundPresetId?: string;
  soundFilePath?: string;
  visibleOnFullScreen: boolean;
  shortSnoozeMinutes: number;
  longSnoozeMinutes: number;
  locked: boolean;
  x?: number;
  y?: number;
}

export interface ShortcutSettings {
  enabled: boolean;
  playPause: string;
  stop: string;
  nextPhase: string;
  lastError?: string;
}

export interface LaunchSettings {
  launchAtStartup: boolean;
  openWindowOnStartup: boolean;
}

export interface ServerConfig {
  enabled: boolean;
  baseUrl: string;
  connected: boolean;
  lastSyncAt?: string;
  lastCursor?: string;
  lastError?: string;
}

export interface DesktopAuthSession {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
  issuedAt: string;
}

export interface DesktopBootstrap {
  userId: string;
  deviceId: string;
  profiles: Profile[];
  snapshot: EngineSnapshot;
  overlay: OverlaySettings;
  notificationSettings: NotificationSettings;
  shortcuts: ShortcutSettings;
  launchSettings: LaunchSettings;
  language: SupportedLocale;
  timezone: string;
  server: ServerConfig;
  auth: {
    authenticated: boolean;
    user?: AuthUser;
    issuedAt?: string;
  };
  summary: ReturnType<typeof summarizeEvents>;
}

export interface RemoteStatsOverview {
  day: StatsSummary;
  week: StatsSummary;
  month: StatsSummary;
  updatedAt: string;
}

interface VaultDocument {
  settings: Record<string, unknown>;
  profiles: Record<string, { kind: string; readOnly: boolean; document: Profile }>;
  events: Record<string, TrackingEvent>;
  syncOps: Record<string, { payload: SyncOperation; createdAt: string; ackedAt?: string }>;
}

interface PortableLocalSettings {
  snapshot?: EngineSnapshot;
  overlay?: OverlaySettings;
  notificationSettings?: NotificationSettings;
  shortcuts?: ShortcutSettings;
  launchSettings?: LaunchSettings;
  language?: SupportedLocale;
  timezone?: string;
  serverConfig?: Partial<ServerConfig>;
}

const DEFAULT_USER_ID = "local-user";
const DEFAULT_OVERLAY: OverlaySettings = {
  visible: true,
  opacity: 0.92,
  width: 320,
  height: 76,
  locked: true
};
const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  soundEnabled: true,
  volume: 0.8,
  visibleOnFullScreen: true,
  shortSnoozeMinutes: 1,
  longSnoozeMinutes: 5,
  locked: true
};
const DEFAULT_SHORTCUTS: ShortcutSettings = {
  enabled: true,
  playPause: "CommandOrControl+Alt+P",
  stop: "CommandOrControl+Alt+S",
  nextPhase: "CommandOrControl+Alt+N"
};
const DEFAULT_LAUNCH_SETTINGS: LaunchSettings = {
  launchAtStartup: false,
  openWindowOnStartup: true
};
const DEFAULT_SERVER: ServerConfig = {
  enabled: false,
  baseUrl: "http://127.0.0.1:4000",
  connected: false
};
const DEFAULT_TIMEZONE = resolveTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);

const normalizeBaseUrl = (value: string) => value.trim().replace(/\/+$/, "");

const createEmptyVault = (): VaultDocument => ({
  settings: {},
  profiles: {},
  events: {},
  syncOps: {}
});

export class LocalVault {
  private readonly filePath: string;
  private readonly clock: HybridLogicalClock;
  private data: VaultDocument;

  constructor(dbPath: string) {
    this.filePath = dbPath.endsWith(".sqlite") ? dbPath.replace(/\.sqlite$/i, ".json") : `${dbPath}.json`;
    this.data = this.loadDocument();
    this.seedProfiles();
    this.ensureDefaults();
    this.clock = new HybridLogicalClock(this.getDeviceId());
    const lastHlc = this.getSetting<string>("hlc_last");
    if (lastHlc) {
      this.clock.merge(lastHlc);
    }
  }

  private loadDocument() {
    if (!existsSync(this.filePath)) {
      this.ensureDirectory();
      return createEmptyVault();
    }

    try {
      const raw = readFileSync(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<VaultDocument>;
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

  private ensureDirectory() {
    mkdirSync(path.dirname(this.filePath), { recursive: true });
  }

  private persist() {
    this.ensureDirectory();
    writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), "utf8");
  }

  private ensureDefaults() {
    if (!this.getSetting("device_id")) {
      this.setSetting("device_id", ulid());
    }

    if (!this.getSetting("engine_snapshot")) {
      this.setSetting("engine_snapshot", createIdleSnapshot());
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

  private seedProfiles() {
    let changed = false;
    for (const profile of scientificProfiles) {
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

  private getSetting<T>(key: string): T | undefined {
    return this.data.settings[key] as T | undefined;
  }

  private getSecretSetting<T>(key: string): T | undefined {
    const value = this.data.settings[key];
    if (!value) {
      return undefined;
    }
    const parsed = value as { encrypted?: boolean; value?: string };
    if (typeof parsed?.value !== "string") {
      return value as T;
    }
    if (parsed.encrypted) {
      if (!safeStorage.isEncryptionAvailable()) {
        return undefined;
      }
      try {
        const decrypted = safeStorage.decryptString(Buffer.from(parsed.value, "base64"));
        return JSON.parse(decrypted) as T;
      } catch {
        delete this.data.settings[key];
        this.persist();
        return undefined;
      }
    }
    try {
      return JSON.parse(parsed.value) as T;
    } catch {
      delete this.data.settings[key];
      this.persist();
      return undefined;
    }
  }

  private setSetting(key: string, value: unknown) {
    this.data.settings[key] = value;
    this.persist();
  }

  private setSecretSetting(key: string, value: unknown) {
    if (value === undefined) {
      delete this.data.settings[key];
      this.persist();
      return;
    }
    const payload = JSON.stringify(value);
    this.setSetting(
      key,
      safeStorage.isEncryptionAvailable()
        ? {
            encrypted: true,
            value: safeStorage.encryptString(payload).toString("base64")
          }
        : {
            encrypted: false,
            value: payload
          }
    );
  }

  private nextHlc(issuedAt: string) {
    const value = this.clock.tick(new Date(issuedAt).getTime());
    this.setSetting("hlc_last", value);
    return value;
  }

  public bootstrap(): DesktopBootstrap {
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

  public getDeviceId() {
    return this.getSetting<string>("device_id") ?? ulid();
  }

  public getProfiles(): Profile[] {
    return Object.values(this.data.profiles).map((entry) => entry.document);
  }

  public saveCustomProfile(profile: CustomProfile) {
    this.data.profiles[profile.id] = {
      kind: profile.kind,
      readOnly: false,
      document: profile
    };
    this.persist();
    return profile;
  }

  public replaceProfiles(profiles: Profile[]) {
    for (const profile of profiles) {
      this.data.profiles[profile.id] = {
        kind: profile.kind,
        readOnly: Boolean(profile.readOnly),
        document: profile
      };
    }
    this.persist();
  }

  public getProfileMap() {
    return new Map(this.getProfiles().map((profile) => [profile.id, profile]));
  }

  public getSnapshot(): EngineSnapshot {
    return this.getSetting<EngineSnapshot>("engine_snapshot") ?? createIdleSnapshot();
  }

  public saveSnapshot(snapshot: EngineSnapshot) {
    this.setSetting("engine_snapshot", snapshot);
  }

  public getOverlaySettings(): OverlaySettings {
    return {
      ...DEFAULT_OVERLAY,
      ...(this.getSetting<OverlaySettings>("overlay") ?? {})
    };
  }

  public getNotificationSettings(): NotificationSettings {
    const current = this.getSetting<NotificationSettings>("notification_settings") ?? DEFAULT_NOTIFICATIONS;
    return {
      ...DEFAULT_NOTIFICATIONS,
      ...current,
      volume: Math.max(0, Math.min(1, Number.isFinite(current.volume) ? current.volume : DEFAULT_NOTIFICATIONS.volume)),
      soundPresetId: typeof current.soundPresetId === "string" && current.soundPresetId.trim().length > 0 ? current.soundPresetId.trim() : undefined,
      soundFilePath: typeof current.soundFilePath === "string" && current.soundFilePath.trim().length > 0 ? current.soundFilePath.trim() : undefined,
      shortSnoozeMinutes: Math.max(1, Math.min(60, current.shortSnoozeMinutes ?? DEFAULT_NOTIFICATIONS.shortSnoozeMinutes)),
      longSnoozeMinutes: Math.max(1, Math.min(240, current.longSnoozeMinutes ?? DEFAULT_NOTIFICATIONS.longSnoozeMinutes))
    };
  }

  public getLanguage(): SupportedLocale {
    return resolveLocale(this.getSetting<string>("language") ?? defaultLocale);
  }

  public saveLanguage(language: SupportedLocale) {
    this.setSetting("language", language);
  }

  public getShortcutSettings(): ShortcutSettings {
    const current = this.getSetting<ShortcutSettings>("shortcut_settings") ?? DEFAULT_SHORTCUTS;
    return {
      ...DEFAULT_SHORTCUTS,
      ...current
    };
  }

  public getLaunchSettings(): LaunchSettings {
    const current = this.getSetting<LaunchSettings>("launch_settings") ?? DEFAULT_LAUNCH_SETTINGS;
    return {
      ...DEFAULT_LAUNCH_SETTINGS,
      ...current,
      launchAtStartup: Boolean(current.launchAtStartup),
      openWindowOnStartup: current.openWindowOnStartup !== false
    };
  }

  public saveShortcutSettings(settings: Partial<ShortcutSettings>) {
    const next = {
      ...this.getShortcutSettings(),
      ...settings,
      enabled: settings.enabled ?? this.getShortcutSettings().enabled
    };
    this.setSetting("shortcut_settings", next);
    return next;
  }

  public getTimezone() {
    return resolveTimeZone(this.getSetting<string>("timezone"), DEFAULT_TIMEZONE);
  }

  public saveTimezone(timezone: string) {
    this.setSetting("timezone", resolveTimeZone(timezone, DEFAULT_TIMEZONE));
  }

  public getRemoteStatsOverview() {
    return this.getSetting<RemoteStatsOverview>("remote_stats_overview");
  }

  public saveRemoteStatsOverview(overview?: RemoteStatsOverview) {
    if (!overview) {
      delete this.data.settings["remote_stats_overview"];
      this.persist();
      return undefined;
    }
    this.setSetting("remote_stats_overview", overview);
    return overview;
  }

  public getServerConfig(): ServerConfig {
    const current = this.getSetting<ServerConfig>("server_config") ?? DEFAULT_SERVER;
    return {
      ...DEFAULT_SERVER,
      ...current,
      baseUrl: normalizeBaseUrl(current.baseUrl || DEFAULT_SERVER.baseUrl)
    };
  }

  public saveServerConfig(patch: Partial<ServerConfig>) {
    const current = this.getServerConfig();
    const next: ServerConfig = {
      ...current,
      ...patch,
      baseUrl: normalizeBaseUrl(patch.baseUrl ?? current.baseUrl)
    };
    this.setSetting("server_config", next);
    return next;
  }

  public getAuthSession() {
    return this.getSecretSetting<DesktopAuthSession>("auth_session");
  }

  public saveAuthSession(session?: DesktopAuthSession) {
    this.setSecretSetting("auth_session", session);
  }

  public saveOverlaySettings(settings: OverlaySettings) {
    this.setSetting("overlay", settings);
    return settings;
  }

  public saveNotificationSettings(settings: Partial<NotificationSettings>) {
    const next = {
      ...this.getNotificationSettings(),
      ...settings
    };
    next.volume = Math.max(0, Math.min(1, Number.isFinite(next.volume) ? next.volume : DEFAULT_NOTIFICATIONS.volume));
    next.soundPresetId = typeof next.soundPresetId === "string" && next.soundPresetId.trim().length > 0 ? next.soundPresetId.trim() : undefined;
    next.soundFilePath = typeof next.soundFilePath === "string" && next.soundFilePath.trim().length > 0 ? next.soundFilePath.trim() : undefined;
    next.shortSnoozeMinutes = Math.max(1, Math.min(60, Math.round(next.shortSnoozeMinutes)));
    next.longSnoozeMinutes = Math.max(next.shortSnoozeMinutes, Math.min(240, Math.round(next.longSnoozeMinutes)));
    this.setSetting("notification_settings", next);
    return next;
  }

  public saveLaunchSettings(settings: Partial<LaunchSettings>) {
    const next = {
      ...this.getLaunchSettings(),
      ...settings
    };
    next.launchAtStartup = Boolean(next.launchAtStartup);
    next.openWindowOnStartup = next.openWindowOnStartup !== false;
    this.setSetting("launch_settings", next);
    return next;
  }

  public appendEvent(event: TrackingEvent) {
    const openEvent = Object.values(this.data.events)
      .filter((item) => !item.endedAt)
      .sort((left, right) => right.startedAt.localeCompare(left.startedAt))[0];
    if (openEvent?.id) {
      this.data.events[openEvent.id] = {
        ...openEvent,
        endedAt: event.startedAt
      };
    }
    this.data.events[event.id] = event;
    this.persist();
  }

  public listEvents() {
    return Object.values(this.data.events).sort((left, right) => left.startedAt.localeCompare(right.startedAt));
  }

  public getOpenEvent() {
    return this.listEvents()
      .filter((event) => !event.endedAt)
      .sort((left, right) => right.startedAt.localeCompare(left.startedAt))[0];
  }

  public getTodaySummary() {
    const timeZone = resolveTimeZone(this.getTimezone());
    const today = isoDateInTimeZone(new Date(), timeZone);
    const events = this.listEvents().filter((event) => isoDateInTimeZone(new Date(event.startedAt), timeZone) === today);
    const raw = summarizeEvents(events, today);
    const openEvent = this.getOpenEvent();
    const liveSummary =
      openEvent && isoDateInTimeZone(new Date(openEvent.startedAt), timeZone) === today
        ? summarizeEvent(openEvent, today, resolveLiveEventEndedAt(this.getSnapshot(), new Date().toISOString()))
        : createEmptySummary(today);
    return mergeSummaries(raw, liveSummary);
  }

  public persistCommand(command: TrackingCommand) {
    const operation: SyncOperation = {
      opId: ulid(),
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

  public listPendingSyncOperations() {
    return Object.values(this.data.syncOps)
      .filter((entry) => !entry.ackedAt)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map((entry) => entry.payload);
  }

  public markSyncOperationsApplied(opIds: string[]) {
    if (opIds.length === 0) {
      return;
    }
    const ackedAt = new Date().toISOString();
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

  public exportPortableState() {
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
      wallet: [] as Array<Record<string, unknown>>,
      achievements: {},
      statsCache: {
        today: this.getTodaySummary()
      }
    };
  }

  public importPortableState(
    mode: "preview" | "merge" | "replace",
    payload: {
      settings?: PortableLocalSettings;
      profiles?: Profile[];
      events?: TrackingEvent[];
    }
  ) {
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
      this.data.settings.timezone = resolveTimeZone(importedSettings.timezone, DEFAULT_TIMEZONE);
    }
    if (importedSettings.serverConfig) {
      this.data.settings.server_config = {
        ...DEFAULT_SERVER,
        ...importedSettings.serverConfig,
        connected: false,
        lastError: undefined,
        lastCursor: undefined,
        lastSyncAt: undefined
      } satisfies ServerConfig;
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
}
