import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type ByteOrder,
  type ConnectionProfile,
  type DataFormat,
  type RegisterItem,
  type RegisterTable,
} from '../lib/modbusTypes';
import { TABLE_META } from '../lib/modbusFormat';
import { db } from './index';
import {
  appSettingsTable,
  connectionProfilesTable,
  profileRegistersTable,
} from './schema';

const VALID_BYTE_ORDERS = new Set<ByteOrder>(['AB CD', 'CD AB', 'BA DC', 'DC BA']);
const VALID_SCAN_FCS = new Set<1 | 2 | 3 | 4>([1, 2, 3, 4]);
const VALID_TABLES = new Set<RegisterTable>(['coil', 'discrete', 'input', 'holding']);
const VALID_FORMATS = new Set<DataFormat>([
  'UINT16',
  'INT16',
  'HEX',
  'BIN',
  'FLOAT32',
  'UINT32',
]);
const VALID_MODES = new Set<'demo' | 'tcp'>(['demo', 'tcp']);

const MAX_PROFILES = 100;
const MAX_REGISTERS_PER_PROFILE = 5000;
const HOST_REGEX = /^[a-zA-Z0-9._:-]+$/;

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const num = Number(val);
  if (!Number.isFinite(num) || !Number.isInteger(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function cleanStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function rowToSettings(row: typeof appSettingsTable.$inferSelect): {
  settings: AppSettings;
  darkMode: boolean;
} {
  const defaultScanFc = VALID_SCAN_FCS.has(row.defaultScanFc as 1 | 2 | 3 | 4)
    ? (row.defaultScanFc as 1 | 2 | 3 | 4)
    : DEFAULT_APP_SETTINGS.defaultScanFc;
  const maxScanQty = defaultScanFc === 1 || defaultScanFc === 2 ? 2000 : 125;

  return {
    settings: {
      defaultHost: row.defaultHost || DEFAULT_APP_SETTINGS.defaultHost,
      defaultPort: clampInt(row.defaultPort, DEFAULT_APP_SETTINGS.defaultPort, 1, 65535),
      defaultUnitId: clampInt(row.defaultUnitId, DEFAULT_APP_SETTINGS.defaultUnitId, 0, 247),
      connectionTimeoutMs: clampInt(
        row.connectionTimeoutMs,
        DEFAULT_APP_SETTINGS.connectionTimeoutMs,
        300,
        10000
      ),
      defaultPollIntervalMs: clampInt(
        row.defaultPollIntervalMs,
        DEFAULT_APP_SETTINGS.defaultPollIntervalMs,
        250,
        10000
      ),
      maxReadRetries: clampInt(row.maxReadRetries, DEFAULT_APP_SETTINGS.maxReadRetries, 0, 5),
      retryDelayMs: clampInt(row.retryDelayMs, DEFAULT_APP_SETTINGS.retryDelayMs, 0, 3000),
      idleCloseSec: clampInt(row.idleCloseSec, DEFAULT_APP_SETTINGS.idleCloseSec, 10, 600),
      defaultScanFc,
      defaultScanQty: clampInt(row.defaultScanQty, DEFAULT_APP_SETTINGS.defaultScanQty, 1, maxScanQty),
      defaultByteOrder: VALID_BYTE_ORDERS.has(row.defaultByteOrder as ByteOrder)
        ? (row.defaultByteOrder as ByteOrder)
        : DEFAULT_APP_SETTINGS.defaultByteOrder,
    },
    darkMode: row.darkMode === 1,
  };
}

function rowToProfile(row: typeof connectionProfilesTable.$inferSelect): ConnectionProfile {
  return {
    id: row.id,
    name: row.name,
    host: row.host,
    port: row.port,
    unitId: row.unitId,
    timeoutMs: row.timeoutMs,
    pollIntervalMs: row.pollIntervalMs,
    mode: row.mode === 'demo' ? 'demo' : 'tcp',
    notes: row.notes ?? undefined,
  };
}

export function getSettingsState(): { settings: AppSettings; darkMode: boolean } {
  const row = db
    .select()
    .from(appSettingsTable)
    .where(eq(appSettingsTable.id, 'default'))
    .get();
  if (!row) {
    return { settings: { ...DEFAULT_APP_SETTINGS }, darkMode: false };
  }
  return rowToSettings(row);
}

export function updateSettingsState(input: Record<string, unknown>): {
  settings: AppSettings;
  darkMode: boolean;
  profiles: ConnectionProfile[];
} {
  const current = getSettingsState();
  const nextHost = cleanStr(input.defaultHost, 253, current.settings.defaultHost);
  const defaultHost =
    nextHost.length > 0 && HOST_REGEX.test(nextHost)
      ? nextHost
      : current.settings.defaultHost;

  const defaultByteOrder =
    typeof input.defaultByteOrder === 'string' &&
    VALID_BYTE_ORDERS.has(input.defaultByteOrder as ByteOrder)
      ? (input.defaultByteOrder as ByteOrder)
      : current.settings.defaultByteOrder;

  const scanFcNum = Number(input.defaultScanFc);
  const defaultScanFc =
    Number.isInteger(scanFcNum) && VALID_SCAN_FCS.has(scanFcNum as 1 | 2 | 3 | 4)
      ? (scanFcNum as 1 | 2 | 3 | 4)
      : current.settings.defaultScanFc;

  const maxScanQty = defaultScanFc === 1 || defaultScanFc === 2 ? 2000 : 125;

  const nextSettings: AppSettings = {
    defaultHost,
    defaultPort:
      input.defaultPort !== undefined
        ? clampInt(input.defaultPort, current.settings.defaultPort, 1, 65535)
        : current.settings.defaultPort,
    defaultUnitId:
      input.defaultUnitId !== undefined
        ? clampInt(input.defaultUnitId, current.settings.defaultUnitId, 0, 247)
        : current.settings.defaultUnitId,
    connectionTimeoutMs:
      input.connectionTimeoutMs !== undefined
        ? clampInt(input.connectionTimeoutMs, current.settings.connectionTimeoutMs, 300, 10000)
        : current.settings.connectionTimeoutMs,
    defaultPollIntervalMs:
      input.defaultPollIntervalMs !== undefined
        ? clampInt(input.defaultPollIntervalMs, current.settings.defaultPollIntervalMs, 250, 10000)
        : current.settings.defaultPollIntervalMs,
    maxReadRetries:
      input.maxReadRetries !== undefined
        ? clampInt(input.maxReadRetries, current.settings.maxReadRetries, 0, 5)
        : current.settings.maxReadRetries,
    retryDelayMs:
      input.retryDelayMs !== undefined
        ? clampInt(input.retryDelayMs, current.settings.retryDelayMs, 0, 3000)
        : current.settings.retryDelayMs,
    idleCloseSec:
      input.idleCloseSec !== undefined
        ? clampInt(input.idleCloseSec, current.settings.idleCloseSec, 10, 600)
        : current.settings.idleCloseSec,
    defaultScanFc,
    defaultScanQty:
      input.defaultScanQty !== undefined
        ? clampInt(input.defaultScanQty, current.settings.defaultScanQty, 1, maxScanQty)
        : Math.min(current.settings.defaultScanQty, maxScanQty),
    defaultByteOrder,
  };

  const darkMode =
    typeof input.darkMode === 'boolean' ? input.darkMode : current.darkMode;
  const applyToProfiles = input.applyToProfiles === true;
  const hasTimingUpdate =
    input.connectionTimeoutMs !== undefined || input.defaultPollIntervalMs !== undefined;
  const now = Date.now();

  db.transaction((tx) => {
    tx.insert(appSettingsTable)
      .values({
        id: 'default',
        ...nextSettings,
        darkMode: darkMode ? 1 : 0,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: appSettingsTable.id,
        set: {
          ...nextSettings,
          darkMode: darkMode ? 1 : 0,
          updatedAt: now,
        },
      })
      .run();

    // Always keep Demo PLC synced with global timeout/poll defaults when timing settings are saved
    if (hasTimingUpdate) {
      if (applyToProfiles) {
        tx.update(connectionProfilesTable)
          .set({
            timeoutMs: nextSettings.connectionTimeoutMs,
            pollIntervalMs: nextSettings.defaultPollIntervalMs,
            updatedAt: now,
          })
          .run();
      } else {
        tx.update(connectionProfilesTable)
          .set({
            timeoutMs: nextSettings.connectionTimeoutMs,
            pollIntervalMs: nextSettings.defaultPollIntervalMs,
            updatedAt: now,
          })
          .where(eq(connectionProfilesTable.mode, 'demo'))
          .run();
      }
    }
  });

  return { settings: nextSettings, darkMode, profiles: listProfiles() };
}

export function listProfiles(): ConnectionProfile[] {
  const rows = db
    .select()
    .from(connectionProfilesTable)
    .orderBy(asc(connectionProfilesTable.sortOrder), desc(connectionProfilesTable.updatedAt))
    .limit(MAX_PROFILES)
    .all();
  return rows.map(rowToProfile);
}

export function validateProfilePayload(
  profileId: string,
  input: Record<string, unknown>
): { ok: true; value: ConnectionProfile } | { ok: false; error: string } {
  const id = cleanStr(profileId, 128);
  if (!id || !/^[a-zA-Z0-9._:-]+$/.test(id)) {
    return { ok: false, error: 'Invalid profile ID format.' };
  }
  const name = cleanStr(input.name, 120);
  if (!name) {
    return { ok: false, error: 'Profile name is required.' };
  }
  const host = cleanStr(input.host, 253);
  if (!host || (!host.startsWith('demo://') && !HOST_REGEX.test(host))) {
    return { ok: false, error: 'Invalid profile host address.' };
  }
  const mode = input.mode === 'demo' || host.startsWith('demo://') ? 'demo' : 'tcp';
  if (!VALID_MODES.has(mode)) {
    return { ok: false, error: 'Invalid profile mode.' };
  }
  const port = Number(input.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, error: 'TCP port must be an integer between 1 and 65535.' };
  }
  const unitId = Number(input.unitId);
  if (!Number.isInteger(unitId) || unitId < 0 || unitId > 247) {
    return { ok: false, error: 'Unit ID must be an integer between 0 and 247.' };
  }
  const timeoutMs = clampInt(input.timeoutMs, DEFAULT_APP_SETTINGS.connectionTimeoutMs, 300, 10000);
  const pollIntervalMs = clampInt(
    input.pollIntervalMs,
    DEFAULT_APP_SETTINGS.defaultPollIntervalMs,
    250,
    10000
  );
  const notes = typeof input.notes === 'string' ? input.notes.trim().slice(0, 500) : undefined;

  return {
    ok: true,
    value: {
      id,
      name,
      host,
      port,
      unitId,
      timeoutMs,
      pollIntervalMs,
      mode,
      notes: notes || undefined,
    },
  };
}

export function upsertProfile(profile: ConnectionProfile): ConnectionProfile {
  return db.transaction((tx) => {
    const now = Date.now();
    // Deduplicate TCP profiles targeting the same (host, port, unitId)
    let targetId = profile.id;
    if (profile.mode === 'tcp') {
      const existingByAddr = tx
        .select()
        .from(connectionProfilesTable)
        .where(
          and(
            eq(connectionProfilesTable.mode, 'tcp'),
            eq(connectionProfilesTable.host, profile.host),
            eq(connectionProfilesTable.port, profile.port),
            eq(connectionProfilesTable.unitId, profile.unitId),
            ne(connectionProfilesTable.id, profile.id)
          )
        )
        .get();
      if (existingByAddr) {
        targetId = existingByAddr.id;
      }
    }

    const existing = tx
      .select()
      .from(connectionProfilesTable)
      .where(eq(connectionProfilesTable.id, targetId))
      .get();

    if (existing) {
      tx.update(connectionProfilesTable)
        .set({
          name: profile.name,
          host: profile.host,
          port: profile.port,
          unitId: profile.unitId,
          timeoutMs: profile.timeoutMs,
          pollIntervalMs: profile.pollIntervalMs,
          mode: profile.mode,
          notes: profile.notes ?? null,
          updatedAt: now,
        })
        .where(eq(connectionProfilesTable.id, targetId))
        .run();
    } else {
      const countRow = tx
        .select({ count: sql<number>`count(*)` })
        .from(connectionProfilesTable)
        .get();
      if ((countRow?.count ?? 0) >= MAX_PROFILES) {
        throw new Error(`Maximum saved profile limit (${MAX_PROFILES}) reached.`);
      }
      tx.insert(connectionProfilesTable)
        .values({
          id: targetId,
          name: profile.name,
          host: profile.host,
          port: profile.port,
          unitId: profile.unitId,
          timeoutMs: profile.timeoutMs,
          pollIntervalMs: profile.pollIntervalMs,
          mode: profile.mode,
          notes: profile.notes ?? null,
          sortOrder: 0,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    }

    const saved = tx
      .select()
      .from(connectionProfilesTable)
      .where(eq(connectionProfilesTable.id, targetId))
      .get();
    return rowToProfile(saved!);
  });
}

export function deleteProfile(profileId: string): boolean {
  const res = db
    .delete(connectionProfilesTable)
    .where(eq(connectionProfilesTable.id, profileId))
    .run();
  return res.changes > 0;
}

export function getProfileRegisters(profileId: string): RegisterItem[] {
  const rows = db
    .select()
    .from(profileRegistersTable)
    .where(eq(profileRegistersTable.profileId, profileId))
    .orderBy(asc(profileRegistersTable.sortOrder))
    .all();

  return rows.map((row) => {
    let aliases: string[] = [];
    try {
      const parsed = JSON.parse(row.aliasesJson);
      if (Array.isArray(parsed)) {
        aliases = parsed.filter((a): a is string => typeof a === 'string').slice(0, 12);
      }
    } catch {
      aliases = [];
    }
    const table = VALID_TABLES.has(row.tableName as RegisterTable)
      ? (row.tableName as RegisterTable)
      : 'holding';
    const format = VALID_FORMATS.has(row.format as DataFormat)
      ? (row.format as DataFormat)
      : 'UINT16';
    return {
      id: row.regId,
      table,
      address: row.address,
      name: row.name,
      description: row.description,
      unit: row.unit ?? undefined,
      scale: Number.isFinite(row.scale) && row.scale !== 0 ? row.scale : 1,
      format,
      access: TABLE_META[table].access,
      rawValue: 0,
      hasValue: false,
      samples: [],
      min: row.minVal ?? undefined,
      max: row.maxVal ?? undefined,
      updatedAt: null,
      autoMapped: row.autoMapped === 1,
      aliases,
    };
  });
}

export function validateRegistersPayload(
  rawList: unknown
): { ok: true; value: RegisterItem[] } | { ok: false; error: string } {
  if (!Array.isArray(rawList)) {
    return { ok: false, error: 'Registers payload must be an array.' };
  }
  if (rawList.length > MAX_REGISTERS_PER_PROFILE) {
    return {
      ok: false,
      error: `Too many registers (${rawList.length}). Max allowed per profile is ${MAX_REGISTERS_PER_PROFILE}.`,
    };
  }

  const seenIds = new Set<string>();
  const cleaned: RegisterItem[] = [];

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') {
      return { ok: false, error: `Invalid register entry at index ${i}.` };
    }
    const table = item.table as RegisterTable;
    if (!VALID_TABLES.has(table)) {
      return { ok: false, error: `Invalid register table at index ${i}.` };
    }
    const address = Number(item.address);
    if (!Number.isInteger(address) || address < 0 || address > 65535) {
      return { ok: false, error: `Invalid register address at index ${i}.` };
    }
    const format = (item.format as DataFormat) || 'UINT16';
    if (!VALID_FORMATS.has(format)) {
      return { ok: false, error: `Invalid data format at index ${i}.` };
    }
    const regId = cleanStr(item.id, 128) || `${table}-${address}`;
    if (seenIds.has(regId)) {
      continue;
    }
    seenIds.add(regId);

    const scaleNum = Number(item.scale ?? 1);
    const scale = Number.isFinite(scaleNum) && scaleNum !== 0 ? scaleNum : 1;
    const minVal =
      typeof item.min === 'number' && Number.isFinite(item.min) ? item.min : undefined;
    const maxVal =
      typeof item.max === 'number' && Number.isFinite(item.max) ? item.max : undefined;
    const aliases = Array.isArray(item.aliases)
      ? item.aliases
          .filter((a): a is string => typeof a === 'string')
          .map((a) => a.trim().slice(0, 64))
          .filter(Boolean)
          .slice(0, 12)
      : [];

    cleaned.push({
      id: regId,
      table,
      address,
      name: cleanStr(item.name, 120, `Reg_${address}`),
      description: cleanStr(item.description, 500, ''),
      unit: typeof item.unit === 'string' && item.unit.trim() ? item.unit.trim().slice(0, 32) : undefined,
      scale,
      format,
      access: TABLE_META[table].access,
      rawValue: 0,
      hasValue: false,
      samples: [],
      min: minVal,
      max: maxVal,
      updatedAt: null,
      autoMapped: Boolean(item.autoMapped),
      aliases,
    });
  }

  return { ok: true, value: cleaned };
}

export function replaceProfileRegisters(profileId: string, regs: RegisterItem[]): number {
  return db.transaction((tx) => {
    const profileExists = tx
      .select({ id: connectionProfilesTable.id })
      .from(connectionProfilesTable)
      .where(eq(connectionProfilesTable.id, profileId))
      .get();

    if (!profileExists) {
      return -1;
    }

    tx.delete(profileRegistersTable)
      .where(eq(profileRegistersTable.profileId, profileId))
      .run();

    const now = Date.now();
    if (regs.length > 0) {
      const rows = regs.map((r, idx) => ({
        id: `${profileId}::${r.id}`,
        profileId,
        regId: r.id,
        tableName: r.table,
        address: r.address,
        name: r.name,
        description: r.description ?? '',
        unit: r.unit ?? null,
        scale: r.scale ?? 1,
        format: r.format,
        access: TABLE_META[r.table].access,
        minVal: typeof r.min === 'number' && Number.isFinite(r.min) ? r.min : null,
        maxVal: typeof r.max === 'number' && Number.isFinite(r.max) ? r.max : null,
        autoMapped: r.autoMapped ? 1 : 0,
        aliasesJson: JSON.stringify(Array.isArray(r.aliases) ? r.aliases.slice(0, 12) : []),
        sortOrder: idx,
        updatedAt: now,
      }));
      // Insert in batches to stay well within SQLite variable limit
      const batchSize = 50;
      for (let i = 0; i < rows.length; i += batchSize) {
        tx.insert(profileRegistersTable).values(rows.slice(i, i + batchSize)).run();
      }
    }
    return regs.length;
  });
}

export function getBootstrapState() {
  const { settings, darkMode } = getSettingsState();
  const profiles = listProfiles();
  const countsRows = db
    .select({
      profileId: profileRegistersTable.profileId,
      count: sql<number>`count(*)`,
    })
    .from(profileRegistersTable)
    .groupBy(profileRegistersTable.profileId)
    .all();

  const registerCounts: Record<string, number> = {};
  for (const row of countsRows) {
    registerCounts[row.profileId] = row.count;
  }

  return {
    settings,
    darkMode,
    profiles,
    registerCounts,
  };
}
