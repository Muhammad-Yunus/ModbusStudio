import {
  sqliteTable,
  text,
  integer,
  real,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core';

export const appSettingsTable = sqliteTable('app_settings', {
  id: text('id').primaryKey(),
  defaultHost: text('default_host').notNull(),
  defaultPort: integer('default_port').notNull(),
  defaultUnitId: integer('default_unit_id').notNull(),
  connectionTimeoutMs: integer('connection_timeout_ms').notNull(),
  defaultPollIntervalMs: integer('default_poll_interval_ms').notNull(),
  maxReadRetries: integer('max_read_retries').notNull(),
  retryDelayMs: integer('retry_delay_ms').notNull(),
  idleCloseSec: integer('idle_close_sec').notNull(),
  defaultScanFc: integer('default_scan_fc').notNull(),
  defaultScanQty: integer('default_scan_qty').notNull(),
  defaultByteOrder: text('default_byte_order').notNull(),
  darkMode: integer('dark_mode').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

export const connectionProfilesTable = sqliteTable('connection_profiles', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  host: text('host').notNull(),
  port: integer('port').notNull(),
  unitId: integer('unit_id').notNull(),
  timeoutMs: integer('timeout_ms').notNull(),
  pollIntervalMs: integer('poll_interval_ms').notNull(),
  mode: text('mode').notNull(), // 'demo' | 'tcp'
  notes: text('notes'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const profileRegistersTable = sqliteTable(
  'profile_registers',
  {
    id: text('id').primaryKey(),
    profileId: text('profile_id')
      .notNull()
      .references(() => connectionProfilesTable.id, { onDelete: 'cascade' }),
    regId: text('reg_id').notNull(),
    tableName: text('table_name').notNull(), // 'coil' | 'discrete' | 'input' | 'holding'
    address: integer('address').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    unit: text('unit'),
    scale: real('scale').notNull().default(1),
    format: text('format').notNull(),
    access: text('access').notNull(),
    minVal: real('min_val'),
    maxVal: real('max_val'),
    autoMapped: integer('auto_mapped').notNull().default(0),
    aliasesJson: text('aliases_json').notNull().default('[]'),
    sortOrder: integer('sort_order').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_profile_reg_unique').on(table.profileId, table.regId),
    index('idx_profile_reg_profile').on(table.profileId, table.sortOrder),
  ]
);
