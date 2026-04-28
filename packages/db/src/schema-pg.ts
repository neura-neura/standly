import {
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar
} from "drizzle-orm/pg-core";

export const pgUsers = pgTable("users", {
  id: text("id").primaryKey(),
  email: varchar("email", { length: 320 }).notNull(),
  displayName: varchar("display_name", { length: 160 }).notNull(),
  passwordHash: text("password_hash"),
  roles: jsonb("roles").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
}, (table) => [uniqueIndex("users_email_idx").on(table.email)]);

export const pgDevices = pgTable("devices", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  deviceName: varchar("device_name", { length: 120 }).notNull(),
  platform: varchar("platform", { length: 40 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull()
});

export const pgProfiles = pgTable("profiles", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  kind: varchar("kind", { length: 24 }).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  summary: text("summary").notNull(),
  activeRevisionId: text("active_revision_id"),
  readOnly: boolean("read_only").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
});

export const pgProfileRevisions = pgTable("profile_revisions", {
  id: text("id").primaryKey(),
  profileId: text("profile_id").notNull(),
  versionHlc: varchar("version_hlc", { length: 64 }).notNull(),
  document: jsonb("document").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull()
});

export const pgSettings = pgTable("settings", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  payload: jsonb("payload").notNull(),
  fieldHlc: jsonb("field_hlc").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
});

export const pgEngineSnapshots = pgTable("engine_snapshots", {
  userId: text("user_id").primaryKey(),
  payload: jsonb("payload").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
});

export const pgUserPreferences = pgTable("user_preferences", {
  userId: text("user_id").primaryKey(),
  payload: jsonb("payload").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
});

export const pgTrackingEvents = pgTable("tracking_events", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  profileId: text("profile_id"),
  state: varchar("state", { length: 40 }).notNull(),
  actorType: varchar("actor_type", { length: 24 }).notNull(),
  route: varchar("route", { length: 24 }),
  metadata: jsonb("metadata").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true })
});

export const pgSyncOperations = pgTable("sync_operations", {
  id: text("id").primaryKey(),
  opId: varchar("op_id", { length: 64 }).notNull(),
  userId: text("user_id"),
  deviceId: text("device_id").notNull(),
  hlc: varchar("hlc", { length: 64 }).notNull(),
  entityType: varchar("entity_type", { length: 64 }).notNull(),
  entityId: varchar("entity_id", { length: 64 }).notNull(),
  opType: varchar("op_type", { length: 64 }).notNull(),
  actorType: varchar("actor_type", { length: 24 }).notNull(),
  baseRevision: varchar("base_revision", { length: 64 }),
  payload: jsonb("payload").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull()
}, (table) => [uniqueIndex("sync_operations_op_id_idx").on(table.opId)]);

export const pgWalletTransactions = pgTable("wallet_transactions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  amount: integer("amount").notNull(),
  reason: varchar("reason", { length: 80 }).notNull(),
  metadata: jsonb("metadata").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull()
});

export const pgTelegramLinks = pgTable("telegram_links", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  telegramUserId: varchar("telegram_user_id", { length: 64 }).notNull(),
  chatId: varchar("chat_id", { length: 64 }).notNull(),
  enabled: boolean("enabled").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull()
});

export const pgTelegramOutbox = pgTable("telegram_outbox", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  chatId: varchar("chat_id", { length: 64 }).notNull(),
  locale: varchar("locale", { length: 8 }).notNull(),
  type: varchar("type", { length: 24 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  status: varchar("status", { length: 24 }).notNull(),
  state: varchar("state", { length: 40 }),
  route: varchar("route", { length: 24 }),
  profileId: text("profile_id"),
  durationMinutes: integer("duration_minutes"),
  reason: varchar("reason", { length: 80 }),
  actorType: varchar("actor_type", { length: 24 }),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  error: text("error")
});

export const pgAdminModules = pgTable("admin_modules", {
  module: varchar("module", { length: 120 }).primaryKey(),
  enabled: boolean("enabled").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
});

export const pgAdminAuditLogs = pgTable("admin_audit_logs", {
  id: text("id").primaryKey(),
  actorId: text("actor_id"),
  action: varchar("action", { length: 120 }).notNull(),
  payload: jsonb("payload").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull()
});
