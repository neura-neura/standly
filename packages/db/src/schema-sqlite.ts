import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const sqliteUsers = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export const sqliteProfiles = sqliteTable("profiles", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  summary: text("summary").notNull(),
  activeRevisionId: text("active_revision_id"),
  readOnly: integer("read_only", { mode: "boolean" }).notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export const sqliteProfileRevisions = sqliteTable("profile_revisions", {
  id: text("id").primaryKey(),
  profileId: text("profile_id").notNull(),
  versionHlc: text("version_hlc").notNull(),
  document: text("document", { mode: "json" }).notNull(),
  createdAt: text("created_at").notNull()
});

export const sqliteSettings = sqliteTable("settings", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  payload: text("payload", { mode: "json" }).notNull(),
  fieldHlc: text("field_hlc", { mode: "json" }).notNull(),
  updatedAt: text("updated_at").notNull()
});

export const sqliteTrackingEvents = sqliteTable("tracking_events", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  profileId: text("profile_id"),
  state: text("state").notNull(),
  actorType: text("actor_type").notNull(),
  route: text("route"),
  metadata: text("metadata", { mode: "json" }).notNull(),
  startedAt: text("started_at").notNull(),
  endedAt: text("ended_at")
});

export const sqliteSyncOperations = sqliteTable("sync_operations", {
  id: text("id").primaryKey(),
  opId: text("op_id").notNull(),
  userId: text("user_id"),
  deviceId: text("device_id").notNull(),
  hlc: text("hlc").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  opType: text("op_type").notNull(),
  actorType: text("actor_type").notNull(),
  baseRevision: text("base_revision"),
  payload: text("payload", { mode: "json" }).notNull(),
  createdAt: text("created_at").notNull()
});
