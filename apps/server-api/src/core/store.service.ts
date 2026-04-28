import { Injectable } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import type {
  ActorType,
  CustomProfile,
  NotificationRoute,
  Profile,
  StatsSummary,
  SyncOperation,
  TrackingEvent,
  UserPreferences
} from "@standly/contracts";
import {
  compareOperations,
  createEmptySummary,
  mergeSummaries,
  resolveLiveEventEndedAt,
  scientificProfiles,
  summarizeEvent,
  summarizeEvents
} from "@standly/domain";
import type { EngineSnapshot } from "@standly/domain";
import { defaultLocale, defaultTimeZone, localizeProfile, resolveLocale, resolveTimeZone, type SupportedLocale } from "@standly/i18n";
import { ulid } from "ulid";

export interface StoredUser {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  roles: string[];
  createdAt: string;
  updatedAt: string;
}

interface PersistenceObserver {
  schedulePersist(): void;
}

export type StatsPeriod = "day" | "week" | "month";

export interface AdminStatAdjustment {
  period: StatsPeriod;
  bucket: string;
  sittingMinutes: number;
  standingMinutes: number;
  movingMinutes: number;
  pausedMinutes: number;
  mode?: "offset";
  updatedAt: string;
  updatedBy: string;
}

const timeZoneFormatterCache = new Map<string, Intl.DateTimeFormat>();

const getTimeZoneDateParts = (value: Date, timeZone: string) => {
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
  const read = (type: "year" | "month" | "day") => parts.find((part) => part.type === type)?.value ?? "00";
  return {
    year: Number(read("year")),
    month: Number(read("month")),
    day: Number(read("day"))
  };
};

const isoDate = (value = new Date(), timeZone = defaultTimeZone) => {
  const parts = getTimeZoneDateParts(value, timeZone);
  return `${parts.year.toString().padStart(4, "0")}-${parts.month.toString().padStart(2, "0")}-${parts.day.toString().padStart(2, "0")}`;
};
const monthBucket = (value = new Date(), timeZone = defaultTimeZone) => isoDate(value, timeZone).slice(0, 7);

const weekBucket = (value = new Date(), timeZone = defaultTimeZone) => {
  const parts = getTimeZoneDateParts(value, timeZone);
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((date.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  return `${date.getUTCFullYear()}-W${week.toString().padStart(2, "0")}`;
};

const resolveStatsBucket = (period: StatsPeriod, bucket?: string, timeZone = defaultTimeZone) =>
  bucket ??
  (period === "day" ? isoDate(new Date(), timeZone) : period === "week" ? weekBucket(new Date(), timeZone) : monthBucket(new Date(), timeZone));

const adjustmentKey = (period: StatsPeriod, bucket: string) => `${period}:${bucket}`;

const eventMatchesPeriod = (event: TrackingEvent, period: StatsPeriod, bucket: string, timeZone = defaultTimeZone) => {
  if (period === "day") {
    return isoDate(new Date(event.startedAt), timeZone) === bucket;
  }
  if (period === "month") {
    return monthBucket(new Date(event.startedAt), timeZone) === bucket;
  }
  return weekBucket(new Date(event.startedAt), timeZone) === bucket;
};

export interface PersistedStoreState {
  users: StoredUser[];
  customProfiles: Record<string, CustomProfile[]>;
  profileRevisions: Record<string, unknown[]>;
  snapshots: Record<string, EngineSnapshot>;
  events: Record<string, TrackingEvent[]>;
  syncOps: Record<string, SyncOperation[]>;
  telegramLinks: Record<string, { enabled: boolean; chatId?: string; telegramUserId?: string }>;
  telegramOutbox: Record<string, TelegramNotificationJob[]>;
  adminModules: Record<string, boolean>;
  preferences: Record<string, UserPreferences>;
  adminStatAdjustments: Record<string, AdminStatAdjustment[]>;
}

export interface TelegramNotificationJob {
  id: string;
  userId: string;
  chatId: string;
  locale: SupportedLocale;
  type: "state" | "route" | "test";
  createdAt: string;
  status: "pending" | "claimed" | "sent" | "failed";
  state?: TrackingEvent["state"];
  route?: NotificationRoute;
  profileId?: string;
  durationMinutes?: number;
  reason?: string;
  actorType?: ActorType;
  claimedAt?: string;
  sentAt?: string;
  error?: string;
}

interface TelegramPhaseAlertPayload {
  state: TrackingEvent["state"];
  profileId?: string;
  durationMinutes?: number;
  actorType?: ActorType;
}

@Injectable()
export class StoreService {
  private persistenceObserver?: PersistenceObserver;
  public readonly users = new Map<string, StoredUser>();
  public readonly customProfiles = new Map<string, Map<string, CustomProfile>>();
  public readonly profileRevisions = new Map<string, unknown[]>();
  public readonly snapshots = new Map<string, EngineSnapshot>();
  public readonly events = new Map<string, TrackingEvent[]>();
  public readonly syncOps = new Map<string, SyncOperation[]>();
  public readonly syncSessions = new Map<string, { id: string; userId: string; createdAt: string; updatedAt: string }>();
  public readonly telegramLinks = new Map<string, { enabled: boolean; chatId?: string; telegramUserId?: string }>();
  public readonly telegramOutbox = new Map<string, TelegramNotificationJob[]>();
  public readonly telegramLinkCodes = new Map<string, { userId: string; expiresAt: string }>();
  public readonly preferences = new Map<string, UserPreferences>();
  public readonly adminStatAdjustments = new Map<string, Map<string, AdminStatAdjustment>>();
  public readonly adminModules = new Map<string, boolean>([
    ["science", true],
    ["telegram", true],
    ["gamification", true],
    ["overlay", true],
    ["sync", true]
  ]);

  constructor() {
    this.seedDefaults();
  }

  public registerPersistenceObserver(observer: PersistenceObserver) {
    this.persistenceObserver = observer;
  }

  public notifyChanged() {
    this.persistenceObserver?.schedulePersist();
  }

  public exportState(): PersistedStoreState {
    return {
      users: [...this.users.values()],
      customProfiles: Object.fromEntries(
        [...this.customProfiles.entries()].map(([userId, profiles]) => [userId, [...profiles.values()]])
      ),
      profileRevisions: Object.fromEntries(this.profileRevisions.entries()),
      snapshots: Object.fromEntries(this.snapshots.entries()),
      events: Object.fromEntries(this.events.entries()),
      syncOps: Object.fromEntries(this.syncOps.entries()),
      telegramLinks: Object.fromEntries(this.telegramLinks.entries()),
      telegramOutbox: Object.fromEntries(this.telegramOutbox.entries()),
      adminModules: Object.fromEntries(this.adminModules.entries()),
      preferences: Object.fromEntries(this.preferences.entries()),
      adminStatAdjustments: Object.fromEntries(
        [...this.adminStatAdjustments.entries()].map(([userId, adjustments]) => [userId, [...adjustments.values()]])
      )
    };
  }

  public restoreState(state: PersistedStoreState) {
    this.users.clear();
    for (const user of state.users ?? []) {
      this.users.set(user.id, {
        ...user,
        updatedAt: user.updatedAt ?? user.createdAt
      });
    }

    this.customProfiles.clear();
    for (const [userId, profiles] of Object.entries(state.customProfiles ?? {})) {
      this.customProfiles.set(userId, new Map(profiles.map((profile) => [profile.id, profile])));
    }

    this.profileRevisions.clear();
    for (const [profileId, revisions] of Object.entries(state.profileRevisions ?? {})) {
      this.profileRevisions.set(profileId, revisions);
    }

    this.snapshots.clear();
    for (const [userId, snapshot] of Object.entries(state.snapshots ?? {})) {
      this.snapshots.set(userId, snapshot);
    }

    this.events.clear();
    for (const [userId, events] of Object.entries(state.events ?? {})) {
      this.events.set(userId, events);
    }

    this.syncOps.clear();
    for (const [userId, ops] of Object.entries(state.syncOps ?? {})) {
      this.syncOps.set(userId, [...ops].sort(compareOperations));
    }

    this.syncSessions.clear();

    this.telegramLinks.clear();
    for (const [userId, link] of Object.entries(state.telegramLinks ?? {})) {
      this.telegramLinks.set(userId, link);
    }

    this.telegramOutbox.clear();
    for (const [userId, jobs] of Object.entries(state.telegramOutbox ?? {})) {
      this.telegramOutbox.set(
        userId,
        [...jobs].sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      );
    }

    this.adminModules.clear();
    for (const [module, enabled] of Object.entries(state.adminModules ?? {})) {
      this.adminModules.set(module, enabled);
    }

    this.preferences.clear();
    for (const [userId, preferences] of Object.entries(state.preferences ?? {})) {
      this.preferences.set(userId, {
        language: resolveLocale(preferences.language),
        timezone: resolveTimeZone(preferences.timezone)
      });
    }

    this.adminStatAdjustments.clear();
    for (const [userId, adjustments] of Object.entries(state.adminStatAdjustments ?? {})) {
      this.adminStatAdjustments.set(
        userId,
        new Map(
          adjustments.map((adjustment) => {
            const normalized = adjustment.mode === "offset" ? adjustment : this.convertLegacyAdjustmentToOffset(userId, adjustment);
            return [adjustmentKey(normalized.period, normalized.bucket), normalized];
          })
        )
      );
    }

    this.seedDefaults();
  }

  public getUserByEmail(email: string) {
    return [...this.users.values()].find((user) => user.email === email.toLowerCase());
  }

  public getUserById(userId: string) {
    return this.users.get(userId);
  }

  public createUser(email: string, displayName: string, passwordHash: string) {
    const now = new Date().toISOString();
    const user: StoredUser = {
      id: ulid(),
      email: email.toLowerCase(),
      displayName,
      passwordHash,
      roles: ["user"],
      createdAt: now,
      updatedAt: now
    };
    this.users.set(user.id, user);
    this.ensureUserState(user.id);
    this.notifyChanged();
    return user;
  }

  public updateUserDisplayName(userId: string, displayName: string) {
    const user = this.users.get(userId);
    if (!user) {
      return undefined;
    }

    const next = {
      ...user,
      displayName,
      updatedAt: new Date().toISOString()
    };
    this.users.set(userId, next);
    this.notifyChanged();
    return next;
  }

  public updateUserAccount(userId: string, patch: { email?: string; displayName?: string }) {
    const user = this.users.get(userId);
    if (!user) {
      return { user: undefined, reason: "not_found" as const };
    }

    const normalizedEmail = patch.email?.trim().toLowerCase();
    if (normalizedEmail) {
      const existing = this.getUserByEmail(normalizedEmail);
      if (existing && existing.id !== userId) {
        return { user: undefined, reason: "email_conflict" as const };
      }
    }

    const next = {
      ...user,
      email: normalizedEmail ?? user.email,
      displayName: patch.displayName?.trim() || user.displayName,
      updatedAt: new Date().toISOString()
    };
    this.users.set(userId, next);
    this.notifyChanged();
    return { user: next, reason: "updated" as const };
  }

  public updateUserPasswordHash(userId: string, passwordHash: string) {
    const user = this.users.get(userId);
    if (!user) {
      return undefined;
    }

    const next = {
      ...user,
      passwordHash,
      updatedAt: new Date().toISOString()
    };
    this.users.set(userId, next);
    this.notifyChanged();
    return next;
  }

  public listAdminUsers(summaryTimeZone?: string) {
    const resolvedSummaryTimeZone = summaryTimeZone ? resolveTimeZone(summaryTimeZone, defaultTimeZone) : undefined;
    return [...this.users.values()]
      .sort((left, right) => left.displayName.localeCompare(right.displayName))
      .map((user) => ({
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        roles: user.roles,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        preferences: this.getPreferences(user.id),
        snapshot: this.snapshots.get(user.id),
        telegram: this.telegramLinks.get(user.id) ?? { enabled: false },
        stats: {
          day: this.getSummaryForPeriod(user.id, "day", undefined, resolvedSummaryTimeZone),
          week: this.getSummaryForPeriod(user.id, "week", undefined, resolvedSummaryTimeZone),
          month: this.getSummaryForPeriod(user.id, "month", undefined, resolvedSummaryTimeZone)
        }
      }));
  }

  public getProfiles(userId: string, locale?: SupportedLocale): Profile[] {
    const custom = [...(this.customProfiles.get(userId)?.values() ?? [])];
    const profiles = [...scientificProfiles, ...custom];
    return locale ? profiles.map((profile) => localizeProfile(profile, locale)) : profiles;
  }

  public getProfileMap(userId: string, locale?: SupportedLocale): Map<string, Profile> {
    return new Map(this.getProfiles(userId, locale).map((profile) => [profile.id, profile]));
  }

  public saveCustomProfile(userId: string, profile: CustomProfile) {
    this.ensureUserState(userId);
    const scoped = this.customProfiles.get(userId) ?? new Map<string, CustomProfile>();
    scoped.set(profile.id, profile);
    this.customProfiles.set(userId, scoped);
    const revisions = this.profileRevisions.get(profile.id) ?? [];
    revisions.push({
      savedAt: new Date().toISOString(),
      document: profile
    });
    this.profileRevisions.set(profile.id, revisions);
    this.notifyChanged();
  }

  public appendEvent(userId: string, event: TrackingEvent) {
    this.ensureUserState(userId);
    const events = this.events.get(userId) ?? [];
    const last = events.at(-1);
    if (last && !last.endedAt) {
      last.endedAt = event.startedAt;
    }
    events.push(event);
    this.events.set(userId, events);
    this.notifyChanged();
  }

  public replaceEvents(userId: string, events: TrackingEvent[]) {
    this.ensureUserState(userId);
    this.events.set(
      userId,
      [...events]
        .sort((left, right) => left.startedAt.localeCompare(right.startedAt))
        .map((event) => ({ ...event }))
    );
    this.notifyChanged();
  }

  public mergeEvents(userId: string, events: TrackingEvent[]) {
    this.ensureUserState(userId);
    const current = this.events.get(userId) ?? [];
    const merged = new Map(current.map((event) => [event.id, event]));
    for (const event of events) {
      merged.set(event.id, event);
    }
    this.events.set(
      userId,
      [...merged.values()].sort((left, right) => left.startedAt.localeCompare(right.startedAt))
    );
    this.notifyChanged();
  }

  public getOpenEvent(userId: string) {
    const events = this.events.get(userId) ?? [];
    return [...events].reverse().find((event) => !event.endedAt);
  }

  public closeOpenEvent(userId: string, endedAt: string) {
    const last = this.getOpenEvent(userId);
    if (last) {
      last.endedAt = endedAt;
    }
  }

  public createSyncSession(userId: string) {
    this.ensureUserState(userId);
    const now = new Date().toISOString();
    const session = {
      id: ulid(),
      userId,
      createdAt: now,
      updatedAt: now
    };
    this.syncSessions.set(session.id, session);
    return {
      sessionId: session.id,
      cursor: this.getLatestSyncCursor(userId)
    };
  }

  public pushSyncOperations(userId: string, operations: SyncOperation[]) {
    this.ensureUserState(userId);
    const current = this.syncOps.get(userId) ?? [];
    const seen = new Set(current.map((operation) => operation.opId));
    const applied: string[] = [];
    const rejected: { opId: string; reason: string }[] = [];

    for (const operation of [...operations].sort(compareOperations)) {
      if (operation.userId && operation.userId !== userId) {
        rejected.push({
          opId: operation.opId,
          reason: "user_mismatch"
        });
        continue;
      }
      if (seen.has(operation.opId)) {
        continue;
      }
      current.push(operation);
      seen.add(operation.opId);
      applied.push(operation.opId);
    }

    current.sort(compareOperations);
    this.syncOps.set(userId, current);
    if (applied.length > 0) {
      this.notifyChanged();
    }
    return { applied, rejected };
  }

  public getSyncOperationsSince(userId: string, sinceCursor?: string) {
    const current = [...(this.syncOps.get(userId) ?? [])].sort(compareOperations);
    if (!sinceCursor || sinceCursor === "0") {
      return current;
    }
    const index = current.findIndex((operation) => operation.opId === sinceCursor);
    return index === -1 ? current : current.slice(index + 1);
  }

  public getLatestSyncCursor(userId: string) {
    return [...(this.syncOps.get(userId) ?? [])].sort(compareOperations).at(-1)?.opId ?? "0";
  }

  public getRoutes(userId: string): NotificationRoute {
    return this.snapshots.get(userId)?.currentRoute ?? "desktop";
  }

  public getStatsTimeZone(userId: string) {
    return resolveTimeZone(this.getPreferences(userId).timezone, defaultTimeZone);
  }

  private getRawSummaryForPeriod(userId: string, period: StatsPeriod, bucket: string, timeZone: string) {
    const matchingEvents = (this.events.get(userId) ?? []).filter((event) => eventMatchesPeriod(event, period, bucket, timeZone));
    const raw = summarizeEvents(matchingEvents, bucket);
    const openEvent = this.getOpenEvent(userId);
    const liveSummary =
      openEvent && eventMatchesPeriod(openEvent, period, bucket, timeZone)
        ? summarizeEvent(
            openEvent,
            bucket,
            resolveLiveEventEndedAt(this.snapshots.get(userId), new Date().toISOString())
          )
        : createEmptySummary(bucket);
    return mergeSummaries(raw, liveSummary);
  }

  private convertLegacyAdjustmentToOffset(userId: string, adjustment: AdminStatAdjustment) {
    const raw = this.getRawSummaryForPeriod(userId, adjustment.period, adjustment.bucket, this.getStatsTimeZone(userId));
    return {
      ...adjustment,
      mode: "offset" as const,
      sittingMinutes: adjustment.sittingMinutes - raw.sittingMinutes,
      standingMinutes: adjustment.standingMinutes - raw.standingMinutes,
      movingMinutes: adjustment.movingMinutes - raw.movingMinutes,
      pausedMinutes: adjustment.pausedMinutes - raw.pausedMinutes
    };
  }

  public setSnapshot(userId: string, snapshot: EngineSnapshot) {
    this.ensureUserState(userId);
    this.snapshots.set(userId, snapshot);
    this.notifyChanged();
  }

  public getSummaryForPeriod(userId: string, period: StatsPeriod, bucket?: string, timeZoneOverride?: string): StatsSummary & {
    period: StatsPeriod;
    bucket: string;
    updatedAt?: string;
    updatedBy?: string;
  } {
    this.ensureUserState(userId);
    const timeZone = timeZoneOverride ? resolveTimeZone(timeZoneOverride, defaultTimeZone) : this.getStatsTimeZone(userId);
    const resolvedBucket = resolveStatsBucket(period, bucket, timeZone);
    const raw = this.getRawSummaryForPeriod(userId, period, resolvedBucket, timeZone);
    const adjustment = this.adminStatAdjustments.get(userId)?.get(adjustmentKey(period, resolvedBucket));
    if (!adjustment) {
      return {
        ...raw,
        period,
        bucket: resolvedBucket
      };
    }
    return {
      ...raw,
      period,
      bucket: resolvedBucket,
      sittingMinutes: Math.max(0, raw.sittingMinutes + adjustment.sittingMinutes),
      standingMinutes: Math.max(0, raw.standingMinutes + adjustment.standingMinutes),
      movingMinutes: Math.max(0, raw.movingMinutes + adjustment.movingMinutes),
      pausedMinutes: Math.max(0, raw.pausedMinutes + adjustment.pausedMinutes),
      updatedAt: adjustment.updatedAt,
      updatedBy: adjustment.updatedBy
    };
  }

  public updateAdminStatAdjustment(
    userId: string,
    payload: {
      period: StatsPeriod;
      bucket?: string;
      sittingMinutes: number;
      standingMinutes: number;
      movingMinutes: number;
      pausedMinutes: number;
      updatedBy: string;
    }
  ) {
    this.ensureUserState(userId);
    const bucket = resolveStatsBucket(payload.period, payload.bucket, this.getStatsTimeZone(userId));
    const raw = this.getRawSummaryForPeriod(userId, payload.period, bucket, this.getStatsTimeZone(userId));
    const scoped = this.adminStatAdjustments.get(userId) ?? new Map<string, AdminStatAdjustment>();
    const adjustment: AdminStatAdjustment = {
      period: payload.period,
      bucket,
      sittingMinutes: Math.round(payload.sittingMinutes) - raw.sittingMinutes,
      standingMinutes: Math.round(payload.standingMinutes) - raw.standingMinutes,
      movingMinutes: Math.round(payload.movingMinutes) - raw.movingMinutes,
      pausedMinutes: Math.round(payload.pausedMinutes) - raw.pausedMinutes,
      mode: "offset",
      updatedAt: new Date().toISOString(),
      updatedBy: payload.updatedBy
    };
    scoped.set(adjustmentKey(payload.period, bucket), adjustment);
    this.adminStatAdjustments.set(userId, scoped);
    this.notifyChanged();
    return this.getSummaryForPeriod(userId, payload.period, bucket);
  }

  public replaceCustomProfiles(userId: string, profiles: CustomProfile[]) {
    this.ensureUserState(userId);
    this.customProfiles.set(userId, new Map(profiles.map((profile) => [profile.id, profile])));
    this.notifyChanged();
  }

  public enqueueTelegramNotification(
    userId: string,
    payload: Omit<TelegramNotificationJob, "id" | "userId" | "chatId" | "locale" | "createdAt" | "status">
  ) {
    this.ensureUserState(userId);
    const link = this.telegramLinks.get(userId);
    if (!link?.enabled || !link.chatId) {
      return undefined;
    }
    const preferences = this.getPreferences(userId);
    const jobs = this.telegramOutbox.get(userId) ?? [];
    const job: TelegramNotificationJob = {
      id: ulid(),
      userId,
      chatId: link.chatId,
      locale: resolveLocale(preferences.language),
      createdAt: new Date().toISOString(),
      status: "pending",
      ...payload
    };
    jobs.push(job);
    this.telegramOutbox.set(
      userId,
      jobs.sort((left, right) => left.createdAt.localeCompare(right.createdAt))
    );
    this.notifyChanged();
    return job;
  }

  public enqueueTelegramPhaseAlert(userId: string, payload: TelegramPhaseAlertPayload) {
    this.ensureUserState(userId);
    const jobs = this.telegramOutbox.get(userId) ?? [];
    const nowMs = Date.now();
    const existing = [...jobs]
      .reverse()
      .find(
        (job) =>
          job.type === "state" &&
          job.reason === "phase_transition" &&
          job.state === payload.state &&
          job.profileId === payload.profileId &&
          job.durationMinutes === payload.durationMinutes &&
          job.status !== "failed" &&
          nowMs - new Date(job.createdAt).getTime() <= 2 * 60_000
      );

    if (existing) {
      return existing;
    }

    return this.enqueueTelegramNotification(userId, {
      type: "state",
      state: payload.state,
      profileId: payload.profileId,
      durationMinutes: payload.durationMinutes,
      reason: "phase_transition",
      actorType: payload.actorType ?? "scheduled"
    });
  }

  public claimTelegramNotifications(limit = 20) {
    const now = Date.now();
    const jobs = [...this.telegramOutbox.values()]
      .flat()
      .filter(
        (job) =>
          job.status === "pending" ||
          (job.status === "claimed" && job.claimedAt && now - new Date(job.claimedAt).getTime() > 60_000)
      )
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .slice(0, limit);

    const claimedAt = new Date().toISOString();
    for (const job of jobs) {
      const scoped = this.telegramOutbox.get(job.userId) ?? [];
      const target = scoped.find((item) => item.id === job.id);
      if (target) {
        target.status = "claimed";
        target.claimedAt = claimedAt;
      }
    }
    if (jobs.length > 0) {
      this.notifyChanged();
    }
    return jobs.map((job) => ({
      ...job,
      status: "claimed" as const,
      claimedAt
    }));
  }

  public completeTelegramNotification(jobId: string) {
    for (const [userId, jobs] of this.telegramOutbox.entries()) {
      const job = jobs.find((item) => item.id === jobId);
      if (!job) {
        continue;
      }
      job.status = "sent";
      job.sentAt = new Date().toISOString();
      job.error = undefined;
      this.telegramOutbox.set(userId, jobs);
      this.notifyChanged();
      return job;
    }
    return undefined;
  }

  public failTelegramNotification(jobId: string, error: string) {
    for (const [userId, jobs] of this.telegramOutbox.entries()) {
      const job = jobs.find((item) => item.id === jobId);
      if (!job) {
        continue;
      }
      job.status = "failed";
      job.error = error;
      this.telegramOutbox.set(userId, jobs);
      this.notifyChanged();
      return job;
    }
    return undefined;
  }

  public setTelegramLink(userId: string, payload: { enabled: boolean; chatId?: string; telegramUserId?: string }) {
    this.ensureUserState(userId);
    this.telegramLinks.set(userId, payload);
    this.notifyChanged();
  }

  public createTelegramLinkCode(userId: string) {
    this.ensureUserState(userId);
    const now = Date.now();
    const expiresAt = new Date(now + 10 * 60_000).toISOString();
    const code = randomBytes(3).toString("hex").toUpperCase();
    this.telegramLinkCodes.set(code, { userId, expiresAt });
    return { code, expiresAt };
  }

  public consumeTelegramLinkCode(code: string, payload: { chatId: string; telegramUserId: string }) {
    this.cleanupExpiredTelegramLinkCodes();
    const normalizedCode = code.trim().toUpperCase();
    const linkCode = this.telegramLinkCodes.get(normalizedCode);
    if (!linkCode) {
      return undefined;
    }
    this.telegramLinkCodes.delete(normalizedCode);
    this.setTelegramLink(linkCode.userId, {
      enabled: true,
      chatId: payload.chatId,
      telegramUserId: payload.telegramUserId
    });
    return {
      userId: linkCode.userId,
      link: this.telegramLinks.get(linkCode.userId)
    };
  }

  public findTelegramUserByChat(chatId: string, telegramUserId?: string) {
    this.cleanupExpiredTelegramLinkCodes();
    for (const [userId, link] of this.telegramLinks.entries()) {
      if (!link.enabled || link.chatId !== chatId) {
        continue;
      }
      if (telegramUserId && link.telegramUserId && link.telegramUserId !== telegramUserId) {
        continue;
      }
      return {
        userId,
        link
      };
    }
    return undefined;
  }

  public unlinkTelegram(userId: string) {
    this.ensureUserState(userId);
    this.telegramLinks.set(userId, { enabled: false });
    this.notifyChanged();
    return this.telegramLinks.get(userId)!;
  }

  public setAdminModuleState(module: string, enabled: boolean) {
    this.adminModules.set(module, enabled);
    this.notifyChanged();
  }

  public getPreferences(userId: string): UserPreferences {
    return this.preferences.get(userId) ?? { language: defaultLocale, timezone: defaultTimeZone };
  }

  public setPreferences(userId: string, patch: Partial<UserPreferences>) {
    this.ensureUserState(userId);
    const current = this.getPreferences(userId);
    const next = {
      ...current,
      ...patch,
      language: resolveLocale(patch.language ?? current.language),
      timezone: resolveTimeZone(patch.timezone ?? current.timezone)
    } satisfies UserPreferences;
    this.preferences.set(userId, next);
    this.notifyChanged();
    return next;
  }

  private seedDefaults() {
    for (const [module, enabled] of [
      ["science", true],
      ["telegram", true],
      ["gamification", true],
      ["overlay", true],
      ["sync", true]
    ] as const) {
      if (!this.adminModules.has(module)) {
        this.adminModules.set(module, enabled);
      }
    }

    const now = new Date().toISOString();
    if (!this.users.has("user-dev-1")) {
      this.users.set("user-dev-1", {
        id: "user-dev-1",
        email: "admin@standly.local",
        displayName: "Standly Admin",
        passwordHash: "",
        roles: ["user", "admin"],
        createdAt: now,
        updatedAt: now
      });
    }

    for (const userId of this.users.keys()) {
      this.ensureUserState(userId);
    }
  }

  private ensureUserState(userId: string) {
    if (!this.customProfiles.has(userId)) {
      this.customProfiles.set(userId, new Map());
    }
    if (!this.events.has(userId)) {
      this.events.set(userId, []);
    }
    if (!this.syncOps.has(userId)) {
      this.syncOps.set(userId, []);
    }
    if (!this.preferences.has(userId)) {
      this.preferences.set(userId, { language: defaultLocale, timezone: defaultTimeZone });
    }
    if (!this.telegramOutbox.has(userId)) {
      this.telegramOutbox.set(userId, []);
    }
    if (!this.snapshots.has(userId)) {
      this.snapshots.set(userId, {
        stageIndex: 0,
        phaseIndex: 0,
        currentState: "paused",
        currentRoute: "desktop",
        paused: true
      });
    }
    if (!this.adminStatAdjustments.has(userId)) {
      this.adminStatAdjustments.set(userId, new Map());
    }
  }

  private cleanupExpiredTelegramLinkCodes() {
    const now = Date.now();
    for (const [code, entry] of this.telegramLinkCodes.entries()) {
      if (new Date(entry.expiresAt).getTime() <= now) {
        this.telegramLinkCodes.delete(code);
      }
    }
  }
}
