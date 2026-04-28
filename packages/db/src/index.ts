import Database from "better-sqlite3";
import { sql } from "drizzle-orm";
import { drizzle as drizzleSqlite } from "drizzle-orm/better-sqlite3";
import postgres from "postgres";
import { drizzle as drizzlePg } from "drizzle-orm/postgres-js";

export * from "./schema-pg";
export * from "./schema-sqlite";

export const createSqliteDatabase = (path: string) => {
  const sqlite = new Database(path);
  sqlite.pragma("journal_mode = WAL");
  return drizzleSqlite(sqlite);
};

export const createPgDatabase = (url: string) => {
  const client = postgres(url, { prepare: false });
  return drizzlePg(client);
};

export const ensurePgStoreSchema = async (db: ReturnType<typeof createPgDatabase>) => {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS users (
      id text PRIMARY KEY,
      email varchar(320) NOT NULL UNIQUE,
      display_name varchar(160) NOT NULL,
      password_hash text,
      roles jsonb NOT NULL,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS profiles (
      id text PRIMARY KEY,
      user_id text,
      kind varchar(24) NOT NULL,
      name varchar(160) NOT NULL,
      summary text NOT NULL,
      active_revision_id text,
      read_only boolean NOT NULL,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS profile_revisions (
      id text PRIMARY KEY,
      profile_id text NOT NULL,
      version_hlc varchar(64) NOT NULL,
      document jsonb NOT NULL,
      created_at timestamptz NOT NULL
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS engine_snapshots (
      user_id text PRIMARY KEY,
      payload jsonb NOT NULL,
      updated_at timestamptz NOT NULL
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id text PRIMARY KEY,
      payload jsonb NOT NULL,
      updated_at timestamptz NOT NULL
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tracking_events (
      id text PRIMARY KEY,
      user_id text NOT NULL,
      profile_id text,
      state varchar(40) NOT NULL,
      actor_type varchar(24) NOT NULL,
      route varchar(24),
      metadata jsonb NOT NULL,
      started_at timestamptz NOT NULL,
      ended_at timestamptz
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS sync_operations (
      id text PRIMARY KEY,
      op_id varchar(64) NOT NULL UNIQUE,
      user_id text,
      device_id text NOT NULL,
      hlc varchar(64) NOT NULL,
      entity_type varchar(64) NOT NULL,
      entity_id varchar(64) NOT NULL,
      op_type varchar(64) NOT NULL,
      actor_type varchar(24) NOT NULL,
      base_revision varchar(64),
      payload jsonb NOT NULL,
      created_at timestamptz NOT NULL
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS telegram_links (
      id text PRIMARY KEY,
      user_id text NOT NULL,
      telegram_user_id varchar(64) NOT NULL,
      chat_id varchar(64) NOT NULL,
      enabled boolean NOT NULL,
      created_at timestamptz NOT NULL
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS telegram_outbox (
      id text PRIMARY KEY,
      user_id text NOT NULL,
      chat_id varchar(64) NOT NULL,
      locale varchar(8) NOT NULL,
      type varchar(24) NOT NULL,
      created_at timestamptz NOT NULL,
      status varchar(24) NOT NULL,
      state varchar(40),
      route varchar(24),
      profile_id text,
      duration_minutes integer,
      reason varchar(80),
      actor_type varchar(24),
      claimed_at timestamptz,
      sent_at timestamptz,
      error text
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS admin_modules (
      module varchar(120) PRIMARY KEY,
      enabled boolean NOT NULL,
      updated_at timestamptz NOT NULL
    )
  `);
};
