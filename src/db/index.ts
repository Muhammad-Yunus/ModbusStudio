import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { DEFAULT_APP_SETTINGS } from '../lib/modbusTypes';
import { DEMO_PROFILE } from '../lib/demoProfiles';
import * as schema from './schema';

const DEFAULT_DB_FILE = path.resolve(process.cwd(), 'data', 'modbus-studio.db');

export const dbFilePath = process.env.SQLITE_DB_PATH?.trim()
  ? path.resolve(process.env.SQLITE_DB_PATH.trim())
  : DEFAULT_DB_FILE;

fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });

export const sqlite = new Database(dbFilePath);

// Production-grade SQLite pragmas: concurrent readers, atomic durability, enforced FKs
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('synchronous = NORMAL');
sqlite.pragma('foreign_keys = ON');
sqlite.pragma('busy_timeout = 5000');

export const db = drizzle(sqlite, { schema });

// Idempotent schema creation matching src/db/schema.ts exactly
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS app_settings (
    id TEXT PRIMARY KEY NOT NULL,
    default_host TEXT NOT NULL,
    default_port INTEGER NOT NULL,
    default_unit_id INTEGER NOT NULL,
    connection_timeout_ms INTEGER NOT NULL,
    default_poll_interval_ms INTEGER NOT NULL,
    max_read_retries INTEGER NOT NULL,
    retry_delay_ms INTEGER NOT NULL,
    idle_close_sec INTEGER NOT NULL,
    default_scan_fc INTEGER NOT NULL,
    default_scan_qty INTEGER NOT NULL,
    default_byte_order TEXT NOT NULL,
    dark_mode INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS connection_profiles (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    unit_id INTEGER NOT NULL,
    timeout_ms INTEGER NOT NULL,
    poll_interval_ms INTEGER NOT NULL,
    mode TEXT NOT NULL,
    notes TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS profile_registers (
    id TEXT PRIMARY KEY NOT NULL,
    profile_id TEXT NOT NULL,
    reg_id TEXT NOT NULL,
    table_name TEXT NOT NULL,
    address INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    unit TEXT,
    scale REAL NOT NULL DEFAULT 1,
    format TEXT NOT NULL,
    access TEXT NOT NULL,
    min_val REAL,
    max_val REAL,
    auto_mapped INTEGER NOT NULL DEFAULT 0,
    aliases_json TEXT NOT NULL DEFAULT '[]',
    sort_order INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (profile_id) REFERENCES connection_profiles(id) ON DELETE CASCADE
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_profile_reg_unique
    ON profile_registers(profile_id, reg_id);

  CREATE INDEX IF NOT EXISTS idx_profile_reg_profile
    ON profile_registers(profile_id, sort_order);
`);

function seedDefaults() {
  const now = Date.now();

  db.insert(schema.appSettingsTable)
    .values({
      id: 'default',
      defaultHost: DEFAULT_APP_SETTINGS.defaultHost,
      defaultPort: DEFAULT_APP_SETTINGS.defaultPort,
      defaultUnitId: DEFAULT_APP_SETTINGS.defaultUnitId,
      connectionTimeoutMs: DEFAULT_APP_SETTINGS.connectionTimeoutMs,
      defaultPollIntervalMs: DEFAULT_APP_SETTINGS.defaultPollIntervalMs,
      maxReadRetries: DEFAULT_APP_SETTINGS.maxReadRetries,
      retryDelayMs: DEFAULT_APP_SETTINGS.retryDelayMs,
      idleCloseSec: DEFAULT_APP_SETTINGS.idleCloseSec,
      defaultScanFc: DEFAULT_APP_SETTINGS.defaultScanFc,
      defaultScanQty: DEFAULT_APP_SETTINGS.defaultScanQty,
      defaultByteOrder: DEFAULT_APP_SETTINGS.defaultByteOrder,
      darkMode: 0,
      updatedAt: now,
    })
    .onConflictDoNothing()
    .run();

  const existingProfiles = db
    .select({ id: schema.connectionProfilesTable.id })
    .from(schema.connectionProfilesTable)
    .limit(1)
    .all();

  if (existingProfiles.length === 0) {
    db.insert(schema.connectionProfilesTable)
      .values({
        id: DEMO_PROFILE.id,
        name: DEMO_PROFILE.name,
        host: DEMO_PROFILE.host,
        port: DEMO_PROFILE.port,
        unitId: DEMO_PROFILE.unitId,
        timeoutMs: DEMO_PROFILE.timeoutMs,
        pollIntervalMs: DEMO_PROFILE.pollIntervalMs,
        mode: DEMO_PROFILE.mode,
        notes: DEMO_PROFILE.notes ?? null,
        sortOrder: 0,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
  }
}

seedDefaults();

let closed = false;
export function closeDb() {
  if (closed) return;
  closed = true;
  try {
    sqlite.pragma('wal_checkpoint(PASSIVE)');
  } catch {
    // Ignore checkpoint errors during shutdown
  }
  sqlite.close();
}
