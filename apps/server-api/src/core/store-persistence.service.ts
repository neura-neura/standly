import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import {
  createPgDatabase,
  ensurePgStoreSchema,
  pgAdminModules,
  pgEngineSnapshots,
  pgProfileRevisions,
  pgProfiles,
  pgSyncOperations,
  pgTelegramLinks,
  pgTelegramOutbox,
  pgTrackingEvents,
  pgUserPreferences,
  pgUsers
} from "@standly/db";
import type { SyncOperation, TrackingEvent } from "@standly/contracts";
import { resolveLocale, resolveTimeZone } from "@standly/i18n";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PersistedStoreState } from "./store.service.js";
import { StoreService } from "./store.service.js";

@Injectable()
export class StorePersistenceService implements OnModuleInit, OnModuleDestroy {
  private timeout?: NodeJS.Timeout;
  private readonly storePath = process.env.STORE_PATH ?? path.join(process.cwd(), "data", "server-store.json");
  private readonly databaseUrl = process.env.DATABASE_URL?.trim();
  private readonly db = this.databaseUrl ? createPgDatabase(this.databaseUrl) : undefined;

  constructor(private readonly store: StoreService) {}

  async onModuleInit() {
    this.store.registerPersistenceObserver(this);
    const loaded = await this.load();
    if (!loaded) {
      this.schedulePersist();
    }
  }

  async onModuleDestroy() {
    await this.persistNow();
  }

  public schedulePersist() {
    clearTimeout(this.timeout);
    this.timeout = setTimeout(() => {
      void this.persistNow();
    }, 200);
  }

  public async persistNow() {
    clearTimeout(this.timeout);
    const snapshot = this.store.exportState();

    if (this.db) {
      try {
        await this.persistToDatabase(snapshot);
        this.writeFileBackup(snapshot);
        return;
      } catch (error) {
        console.error("Store persistence to PostgreSQL failed. Falling back to file snapshot.", error);
      }
    }

    this.writeFileBackup(snapshot);
  }

  private async load() {
    if (this.db) {
      try {
        await ensurePgStoreSchema(this.db);
        const snapshot = await this.loadFromDatabase();
        if (snapshot) {
          this.store.restoreState(snapshot);
          return true;
        }
      } catch (error) {
        console.error("Store hydration from PostgreSQL failed. Falling back to file snapshot.", error);
      }
    }

    const fileSnapshot = this.loadFromFile();
    if (fileSnapshot) {
      this.store.restoreState(fileSnapshot);
      return true;
    }

    return false;
  }

  private writeFileBackup(snapshot: PersistedStoreState) {
    mkdirSync(path.dirname(this.storePath), { recursive: true });
    writeFileSync(this.storePath, JSON.stringify(snapshot, null, 2), "utf8");
  }

  private loadFromFile() {
    try {
      const raw = readFileSync(this.storePath, "utf8");
      return JSON.parse(raw) as PersistedStoreState;
    } catch {
      return undefined;
    }
  }

  private async loadFromDatabase() {
    if (!this.db) {
      return undefined;
    }

    const [
      users,
      profiles,
      revisions,
      snapshots,
      events,
      syncOps,
      telegramLinks,
      telegramOutbox,
      adminModules,
      preferences
    ] = await Promise.all([
      this.db.select().from(pgUsers),
      this.db.select().from(pgProfiles),
      this.db.select().from(pgProfileRevisions),
      this.db.select().from(pgEngineSnapshots),
      this.db.select().from(pgTrackingEvents),
      this.db.select().from(pgSyncOperations),
      this.db.select().from(pgTelegramLinks),
      this.db.select().from(pgTelegramOutbox),
      this.db.select().from(pgAdminModules),
      this.db.select().from(pgUserPreferences)
    ]);

    if (
      users.length === 0 &&
      profiles.length === 0 &&
      revisions.length === 0 &&
      snapshots.length === 0 &&
      events.length === 0 &&
      syncOps.length === 0 &&
      telegramLinks.length === 0 &&
      telegramOutbox.length === 0 &&
      preferences.length === 0
    ) {
      return undefined;
    }

    const fileSnapshot = this.loadFromFile();

    return {
      users: users.map((user) => ({
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        passwordHash: user.passwordHash ?? "",
        roles: Array.isArray(user.roles) ? user.roles.map((role) => String(role)) : [],
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString()
      })),
      customProfiles: Object.fromEntries(
        profiles.reduce<Array<[string, PersistedStoreState["customProfiles"][string]]>>((accumulator, profileRow) => {
          if (!profileRow.userId || profileRow.kind !== "custom") {
            return accumulator;
          }
          const document = revisions
            .filter((revision) => revision.profileId === profileRow.id)
            .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime())
            .at(-1)?.document;
          if (!document) {
            return accumulator;
          }
          const current = accumulator.find(([userId]) => userId === profileRow.userId);
          if (current) {
            current[1].push(document as PersistedStoreState["customProfiles"][string][number]);
          } else {
            accumulator.push([
              profileRow.userId,
              [document as PersistedStoreState["customProfiles"][string][number]]
            ]);
          }
          return accumulator;
        }, [])
      ),
      profileRevisions: Object.fromEntries(
        revisions.reduce<Array<[string, unknown[]]>>((accumulator, revision) => {
          const current = accumulator.find(([profileId]) => profileId === revision.profileId);
          const restored = {
            savedAt: revision.createdAt.toISOString(),
            document: revision.document
          };
          if (current) {
            current[1].push(restored);
          } else {
            accumulator.push([revision.profileId, [restored]]);
          }
          return accumulator;
        }, [])
      ),
      snapshots: Object.fromEntries(
        snapshots.map((snapshot) => [snapshot.userId, snapshot.payload as PersistedStoreState["snapshots"][string]])
      ),
      events: Object.fromEntries(
        events.reduce<Array<[string, PersistedStoreState["events"][string]]>>((accumulator, event) => {
          const current = accumulator.find(([userId]) => userId === event.userId);
          const restored: TrackingEvent = {
            id: event.id,
            userId: event.userId,
            profileId: event.profileId ?? undefined,
            state: event.state as TrackingEvent["state"],
            startedAt: event.startedAt.toISOString(),
            endedAt: event.endedAt?.toISOString(),
            actorType: event.actorType as TrackingEvent["actorType"],
            route: (event.route ?? undefined) as TrackingEvent["route"],
            metadata: (event.metadata ?? {}) as Record<string, unknown>
          };
          if (current) {
            current[1].push(restored);
          } else {
            accumulator.push([event.userId, [restored]]);
          }
          return accumulator;
        }, [])
      ),
      syncOps: Object.fromEntries(
        syncOps.reduce<Array<[string, PersistedStoreState["syncOps"][string]]>>((accumulator, operation) => {
          const userId = operation.userId ?? "server";
          const current = accumulator.find(([key]) => key === userId);
          const restored: SyncOperation = {
            opId: operation.opId,
            userId: operation.userId ?? undefined,
            deviceId: operation.deviceId,
            hlc: operation.hlc,
            entityType: operation.entityType,
            entityId: operation.entityId,
            opType: operation.opType,
            actorType: operation.actorType as SyncOperation["actorType"],
            baseRevision: operation.baseRevision ?? undefined,
            payload: operation.payload as Record<string, unknown>,
            createdAt: operation.createdAt.toISOString()
          };
          if (current) {
            current[1].push(restored);
          } else {
            accumulator.push([userId, [restored]]);
          }
          return accumulator;
        }, [])
      ),
      telegramLinks: Object.fromEntries(
        telegramLinks.map((link) => [
          link.userId,
          {
            enabled: link.enabled,
            chatId: link.chatId,
            telegramUserId: link.telegramUserId
          }
        ])
      ),
      telegramOutbox:
        telegramOutbox.length > 0
          ? Object.fromEntries(
              telegramOutbox.reduce<Array<[string, PersistedStoreState["telegramOutbox"][string]]>>((accumulator, job) => {
                const current = accumulator.find(([userId]) => userId === job.userId);
                const restored = {
                  id: job.id,
                  userId: job.userId,
                  chatId: job.chatId,
                  locale: resolveLocale(job.locale),
                  type: job.type as PersistedStoreState["telegramOutbox"][string][number]["type"],
                  createdAt: job.createdAt.toISOString(),
                  status: job.status as PersistedStoreState["telegramOutbox"][string][number]["status"],
                  state: (job.state ?? undefined) as PersistedStoreState["telegramOutbox"][string][number]["state"],
                  route: (job.route ?? undefined) as PersistedStoreState["telegramOutbox"][string][number]["route"],
                  profileId: job.profileId ?? undefined,
                  durationMinutes: job.durationMinutes ?? undefined,
                  reason: job.reason ?? undefined,
                  actorType:
                    (job.actorType ?? undefined) as PersistedStoreState["telegramOutbox"][string][number]["actorType"],
                  claimedAt: job.claimedAt?.toISOString(),
                  sentAt: job.sentAt?.toISOString(),
                  error: job.error ?? undefined
                };
                if (current) {
                  current[1].push(restored);
                } else {
                  accumulator.push([job.userId, [restored]]);
                }
                return accumulator;
              }, [])
            )
          : fileSnapshot?.telegramOutbox ?? {},
      adminModules: Object.fromEntries(adminModules.map((item) => [item.module, item.enabled])),
      preferences: Object.fromEntries(
        preferences.map((preference) => {
          const payload = (preference.payload ?? {}) as PersistedStoreState["preferences"][string];
          return [
            preference.userId,
            {
              ...payload,
              language: resolveLocale(payload.language),
              timezone: resolveTimeZone(payload.timezone)
            }
          ];
        })
      ),
      adminStatAdjustments: fileSnapshot?.adminStatAdjustments ?? {}
    } satisfies PersistedStoreState;
  }

  private async persistToDatabase(snapshot: PersistedStoreState) {
    if (!this.db) {
      return;
    }

    const now = new Date();
    const profileRows = Object.entries(snapshot.customProfiles).flatMap(([userId, profiles]) =>
      profiles.map((profile) => {
        const revisions = snapshot.profileRevisions[profile.id] ?? [];
        const latestRevision = revisions.at(-1) as { savedAt?: string } | undefined;
        return {
          id: profile.id,
          userId,
          kind: profile.kind,
          name: profile.name,
          summary: profile.summary,
          activeRevisionId: revisions.length ? `${profile.id}:${revisions.length - 1}` : null,
          readOnly: profile.readOnly,
          createdAt: new Date(latestRevision?.savedAt ?? now.toISOString()),
          updatedAt: new Date(latestRevision?.savedAt ?? now.toISOString())
        };
      })
    );
    const revisionRows = Object.entries(snapshot.profileRevisions).flatMap(([profileId, revisions]) =>
      revisions.map((revision, index) => {
        const record = revision as { savedAt?: string; document?: unknown };
        const createdAt = new Date(record.savedAt ?? now.toISOString());
        return {
          id: `${profileId}:${index}`,
          profileId,
          versionHlc: record.savedAt ?? `${profileId}:${index}`,
          document: (record.document ?? revision) as Record<string, unknown>,
          createdAt
        };
      })
    );
    const eventRows = Object.entries(snapshot.events).flatMap(([userId, events]) =>
      events.map((event) => ({
        id: event.id,
        userId,
        profileId: event.profileId ?? null,
        state: event.state,
        actorType: event.actorType,
        route: event.route ?? null,
        metadata: event.metadata ?? {},
        startedAt: new Date(event.startedAt),
        endedAt: event.endedAt ? new Date(event.endedAt) : null
      }))
    );
    const syncRows = Object.entries(snapshot.syncOps).flatMap(([userId, operations]) =>
      operations.map((operation) => ({
        id: operation.opId,
        opId: operation.opId,
        userId: operation.userId ?? userId,
        deviceId: operation.deviceId,
        hlc: operation.hlc,
        entityType: operation.entityType,
        entityId: operation.entityId,
        opType: operation.opType,
        actorType: operation.actorType,
        baseRevision: operation.baseRevision ?? null,
        payload: operation.payload,
        createdAt: new Date(operation.createdAt)
      }))
    );
    const telegramRows = Object.entries(snapshot.telegramLinks)
      .filter(([, link]) => link.chatId && link.telegramUserId)
      .map(([userId, link]) => ({
        id: userId,
        userId,
        telegramUserId: link.telegramUserId!,
        chatId: link.chatId!,
        enabled: link.enabled,
        createdAt: now
      }));
    const telegramOutboxRows = Object.entries(snapshot.telegramOutbox).flatMap(([userId, jobs]) =>
      jobs.map((job) => ({
        id: job.id,
        userId,
        chatId: job.chatId,
        locale: job.locale,
        type: job.type,
        createdAt: new Date(job.createdAt),
        status: job.status,
        state: job.state ?? null,
        route: job.route ?? null,
        profileId: job.profileId ?? null,
        durationMinutes: job.durationMinutes ?? null,
        reason: job.reason ?? null,
        actorType: job.actorType ?? null,
        claimedAt: job.claimedAt ? new Date(job.claimedAt) : null,
        sentAt: job.sentAt ? new Date(job.sentAt) : null,
        error: job.error ?? null
      }))
    );
    const adminRows = Object.entries(snapshot.adminModules).map(([module, enabled]) => ({
      module,
      enabled,
      updatedAt: now
    }));
    const preferenceRows = Object.entries(snapshot.preferences).map(([userId, payload]) => ({
      userId,
      payload,
      updatedAt: now
    }));
    const snapshotRows = Object.entries(snapshot.snapshots).map(([userId, payload]) => ({
      userId,
      payload,
      updatedAt: now
    }));

    await this.db.transaction(async (tx) => {
      await tx.delete(pgProfileRevisions);
      await tx.delete(pgProfiles);
      await tx.delete(pgTrackingEvents);
      await tx.delete(pgSyncOperations);
      await tx.delete(pgTelegramLinks);
      await tx.delete(pgTelegramOutbox);
      await tx.delete(pgEngineSnapshots);
      await tx.delete(pgUserPreferences);
      await tx.delete(pgAdminModules);
      await tx.delete(pgUsers);

      if (snapshot.users.length > 0) {
        await tx.insert(pgUsers).values(
          snapshot.users.map((user) => ({
            id: user.id,
            email: user.email,
            displayName: user.displayName,
            passwordHash: user.passwordHash,
            roles: user.roles,
            createdAt: new Date(user.createdAt),
            updatedAt: new Date(user.updatedAt)
          }))
        );
      }
      if (profileRows.length > 0) {
        await tx.insert(pgProfiles).values(profileRows);
      }
      if (revisionRows.length > 0) {
        await tx.insert(pgProfileRevisions).values(revisionRows);
      }
      if (snapshotRows.length > 0) {
        await tx.insert(pgEngineSnapshots).values(snapshotRows);
      }
      if (preferenceRows.length > 0) {
        await tx.insert(pgUserPreferences).values(preferenceRows);
      }
      if (eventRows.length > 0) {
        await tx.insert(pgTrackingEvents).values(eventRows);
      }
      if (syncRows.length > 0) {
        await tx.insert(pgSyncOperations).values(syncRows);
      }
      if (telegramRows.length > 0) {
        await tx.insert(pgTelegramLinks).values(telegramRows);
      }
      if (telegramOutboxRows.length > 0) {
        await tx.insert(pgTelegramOutbox).values(telegramOutboxRows);
      }
      if (adminRows.length > 0) {
        await tx.insert(pgAdminModules).values(adminRows);
      }
    });
  }
}
