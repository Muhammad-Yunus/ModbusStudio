import type { DataFormat, RegisterItem, RegisterTable } from './modbusTypes';
import { TABLE_META } from './modbusFormat';

export type PlcModbusType =
  | 'DISCRETE_INPUT'
  | 'COIL'
  | 'HOLDING_REGISTER'
  | 'INPUT_REGISTER';

export type PlcCategory =
  | 'GPIO_INPUT'
  | 'GPIO_OUTPUT'
  | 'MEMORY_COIL'
  | 'HOLDING_REG'
  | 'INPUT_REG';

export type PlcDataType =
  | 'BOOL'
  | 'UINT16'
  | 'INT16'
  | 'FLOAT32'
  | 'UINT32'
  | 'HEX'
  | 'BIN';

export type PlcPermission = 'RO' | 'RW';

export interface PlcProfileEntry {
  plcId: string;
  tag: string;
  label: string;
  description: string;
  category: PlcCategory;
  modbusType: PlcModbusType;
  functionCode: string;
  address: number;
  modbusAddress: number;
  dataType: PlcDataType;
  unit: string;
  permission: PlcPermission;
  enabled: boolean;
  mappedOn2D: boolean;
  pinned: boolean;
  value: number;
}

export interface PlcProfileValidationError {
  index: number; // -1 for top-level / structural error
  field: string;
  tag?: string;
  message: string;
}

export interface PlcProfileSummary {
  total: number;
  holding: number;
  input: number;
  coil: number;
  discrete: number;
  enabled: number;
  disabled: number;
  pinned: number;
  mappedOn2D: number;
  plcIds: string[];
}

export interface PlcProfileValidationResult {
  ok: boolean;
  errors: PlcProfileValidationError[];
  warnings: string[];
  items: PlcProfileEntry[];
  summary: PlcProfileSummary;
}

export const REQUIRED_KEYS: readonly (keyof PlcProfileEntry)[] = [
  'plcId',
  'tag',
  'label',
  'description',
  'category',
  'modbusType',
  'functionCode',
  'address',
  'modbusAddress',
  'dataType',
  'unit',
  'permission',
  'enabled',
  'mappedOn2D',
  'pinned',
  'value',
];

const REQUIRED_KEY_SET = new Set<string>(REQUIRED_KEYS);

const MODBUS_TYPE_TO_TABLE: Record<PlcModbusType, RegisterTable> = {
  DISCRETE_INPUT: 'discrete',
  COIL: 'coil',
  HOLDING_REGISTER: 'holding',
  INPUT_REGISTER: 'input',
};

const EXPECTED_FC: Record<PlcModbusType, string> = {
  DISCRETE_INPUT: 'FC02',
  COIL: 'FC01/FC05/FC15',
  HOLDING_REGISTER: 'FC03/FC06/FC16',
  INPUT_REGISTER: 'FC04',
};

const EXPECTED_MODBUS_BASE: Record<PlcModbusType, number> = {
  COIL: 1,
  DISCRETE_INPUT: 10001,
  INPUT_REGISTER: 30001,
  HOLDING_REGISTER: 40001,
};

const ALLOWED_CATEGORIES: Record<PlcModbusType, readonly PlcCategory[]> = {
  DISCRETE_INPUT: ['GPIO_INPUT'],
  COIL: ['GPIO_OUTPUT', 'MEMORY_COIL'],
  HOLDING_REGISTER: ['HOLDING_REG'],
  INPUT_REGISTER: ['INPUT_REG'],
};

const ALLOWED_DATA_TYPES: Record<PlcModbusType, readonly PlcDataType[]> = {
  DISCRETE_INPUT: ['BOOL'],
  COIL: ['BOOL'],
  HOLDING_REGISTER: ['UINT16', 'INT16', 'FLOAT32', 'UINT32', 'HEX', 'BIN'],
  INPUT_REGISTER: ['UINT16', 'INT16', 'FLOAT32', 'UINT32', 'HEX', 'BIN'],
};

const VALID_MODBUS_TYPES = new Set<string>(Object.keys(MODBUS_TYPE_TO_TABLE));
const VALID_PERMISSIONS = new Set<string>(['RO', 'RW']);

function emptySummary(): PlcProfileSummary {
  return {
    total: 0,
    holding: 0,
    input: 0,
    coil: 0,
    discrete: 0,
    enabled: 0,
    disabled: 0,
    pinned: 0,
    mappedOn2D: 0,
    plcIds: [],
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Strictly validates an exported PLC emulator register profile JSON string
 * against the locked 16-field schema, types, enums, cross-field invariants,
 * value ranges, and duplicate (modbusType, address) offsets.
 */
export function validatePlcProfileJson(rawText: string): PlcProfileValidationResult {
  const errors: PlcProfileValidationError[] = [];
  const warnings: string[] = [];
  const items: PlcProfileEntry[] = [];

  if (!rawText.trim()) {
    return {
      ok: false,
      errors: [{ index: -1, field: 'root', message: 'JSON input is empty.' }],
      warnings: [],
      items: [],
      summary: emptySummary(),
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      ok: false,
      errors: [
        {
          index: -1,
          field: 'root',
          message: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}.`,
        },
      ],
      warnings: [],
      items: [],
      summary: emptySummary(),
    };
  }

  if (!Array.isArray(parsed)) {
    return {
      ok: false,
      errors: [
        {
          index: -1,
          field: 'root',
          message: 'Root JSON value must be an array ([ ... ]) of register profile objects.',
        },
      ],
      warnings: [],
      items: [],
      summary: emptySummary(),
    };
  }

  if (parsed.length === 0) {
    return {
      ok: false,
      errors: [
        {
          index: -1,
          field: 'root',
          message: 'Register profile array is empty.',
        },
      ],
      warnings: [],
      items: [],
      summary: emptySummary(),
    };
  }

  if (parsed.length > 2000) {
    return {
      ok: false,
      errors: [
        {
          index: -1,
          field: 'root',
          message: `Profile contains ${parsed.length} items (maximum supported is 2000).`,
        },
      ],
      warnings: [],
      items: [],
      summary: emptySummary(),
    };
  }

  const seenOffsets = new Map<string, number>();
  const seenTags = new Map<string, number>();
  const plcIdSet = new Set<string>();
  const rwReadOnlyTags: string[] = [];

  for (let i = 0; i < parsed.length; i++) {
    const raw = parsed[i];
    const rowErrCountBefore = errors.length;

    if (!isPlainObject(raw)) {
      errors.push({
        index: i,
        field: 'item',
        message: 'Must be a JSON object.',
      });
      continue;
    }

    const rowTag = typeof raw.tag === 'string' && raw.tag.trim() ? raw.tag.trim() : undefined;
    const pushErr = (field: string, message: string) => {
      errors.push({ index: i, field, tag: rowTag, message });
    };

    // Strict key checks: reject missing keys and unknown extra keys
    const keys = Object.keys(raw);
    for (const reqKey of REQUIRED_KEYS) {
      if (!(reqKey in raw)) {
        pushErr(reqKey, `Missing required field "${reqKey}".`);
      }
    }
    for (const k of keys) {
      if (!REQUIRED_KEY_SET.has(k)) {
        pushErr(k, `Unexpected unknown field "${k}".`);
      }
    }

    // String fields
    const plcId = typeof raw.plcId === 'string' ? raw.plcId.trim() : '';
    if (typeof raw.plcId !== 'string' || !plcId) {
      pushErr('plcId', 'Must be a non-empty string.');
    }

    const tag = typeof raw.tag === 'string' ? raw.tag.trim() : '';
    if (typeof raw.tag !== 'string' || !tag) {
      pushErr('tag', 'Must be a non-empty string.');
    }

    const label = typeof raw.label === 'string' ? raw.label.trim() : '';
    if (typeof raw.label !== 'string' || !label) {
      pushErr('label', 'Must be a non-empty string.');
    }

    if (typeof raw.description !== 'string') {
      pushErr('description', 'Must be a string.');
    }

    if (typeof raw.unit !== 'string') {
      pushErr('unit', 'Must be a string (use "" when unitless).');
    }

    // Boolean fields
    if (typeof raw.enabled !== 'boolean') {
      pushErr('enabled', 'Must be a boolean (true or false).');
    }
    if (typeof raw.mappedOn2D !== 'boolean') {
      pushErr('mappedOn2D', 'Must be a boolean (true or false).');
    }
    if (typeof raw.pinned !== 'boolean') {
      pushErr('pinned', 'Must be a boolean (true or false).');
    }

    // Permission
    if (typeof raw.permission !== 'string' || !VALID_PERMISSIONS.has(raw.permission)) {
      pushErr('permission', 'Must be "RO" or "RW".');
    }

    // Modbus type + cross-field checks
    const modbusTypeValid =
      typeof raw.modbusType === 'string' && VALID_MODBUS_TYPES.has(raw.modbusType);
    if (!modbusTypeValid) {
      pushErr(
        'modbusType',
        'Must be one of "DISCRETE_INPUT", "COIL", "HOLDING_REGISTER", or "INPUT_REGISTER".'
      );
    }

    const modbusType = modbusTypeValid ? (raw.modbusType as PlcModbusType) : null;

    if (modbusType) {
      // category check
      const allowedCats = ALLOWED_CATEGORIES[modbusType];
      if (
        typeof raw.category !== 'string' ||
        !allowedCats.includes(raw.category as PlcCategory)
      ) {
        pushErr(
          'category',
          `Invalid category "${String(raw.category)}" for ${modbusType}. Expected ${allowedCats
            .map((c) => `"${c}"`)
            .join(' or ')}.`
        );
      }

      // functionCode check
      const expectedFc = EXPECTED_FC[modbusType];
      if (raw.functionCode !== expectedFc) {
        pushErr(
          'functionCode',
          `Expected "${expectedFc}" for ${modbusType}, got ${JSON.stringify(raw.functionCode)}.`
        );
      }

      // dataType check
      const allowedTypes = ALLOWED_DATA_TYPES[modbusType];
      if (
        typeof raw.dataType !== 'string' ||
        !allowedTypes.includes(raw.dataType as PlcDataType)
      ) {
        pushErr(
          'dataType',
          `Invalid dataType "${String(raw.dataType)}" for ${modbusType}. Expected ${allowedTypes
            .map((t) => `"${t}"`)
            .join(' | ')}.`
        );
      }

      // Note emulator RW flag on read-only Modbus tables (do not fail — emulator exports X0..X17 as RW)
      if (
        (modbusType === 'DISCRETE_INPUT' || modbusType === 'INPUT_REGISTER') &&
        raw.permission === 'RW'
      ) {
        rwReadOnlyTags.push(tag || `#${i + 1}`);
      }
    }

    // Address checks
    const addrValid =
      typeof raw.address === 'number' &&
      Number.isInteger(raw.address) &&
      raw.address >= 0 &&
      raw.address <= 65535;
    if (!addrValid) {
      pushErr('address', 'Must be an integer between 0 and 65535.');
    }

    const modbusAddrValid =
      typeof raw.modbusAddress === 'number' && Number.isInteger(raw.modbusAddress);
    if (!modbusAddrValid) {
      pushErr('modbusAddress', 'Must be an integer.');
    } else if (modbusType && addrValid) {
      const expectedModbusAddr = EXPECTED_MODBUS_BASE[modbusType] + (raw.address as number);
      if (raw.modbusAddress !== expectedModbusAddr) {
        pushErr(
          'modbusAddress',
          `Expected ${expectedModbusAddr} for ${modbusType} at offset ${raw.address}, got ${raw.modbusAddress}.`
        );
      }
    }

    // Value range check matching dataType
    if (typeof raw.value !== 'number' || !Number.isFinite(raw.value)) {
      pushErr('value', 'Must be a finite number.');
    } else if (modbusType && typeof raw.dataType === 'string') {
      const dt = raw.dataType as PlcDataType;
      const val = raw.value;
      if (dt === 'BOOL' && val !== 0 && val !== 1) {
        pushErr('value', `BOOL value must be 0 or 1, got ${val}.`);
      } else if ((dt === 'UINT16' || dt === 'HEX' || dt === 'BIN') && (!Number.isInteger(val) || val < 0 || val > 65535)) {
        pushErr('value', `${dt} value must be an integer 0..65535, got ${val}.`);
      } else if (dt === 'INT16' && (!Number.isInteger(val) || val < -32768 || val > 32767)) {
        pushErr('value', `INT16 value must be an integer -32768..32767, got ${val}.`);
      } else if (dt === 'UINT32' && (!Number.isInteger(val) || val < 0 || val > 4294967295)) {
        pushErr('value', `UINT32 value must be an integer 0..4294967295, got ${val}.`);
      }
    }

    // Duplicate (modbusType, address) check
    if (modbusType && addrValid) {
      const offsetKey = `${modbusType}:${raw.address}`;
      const prevIdx = seenOffsets.get(offsetKey);
      if (prevIdx !== undefined) {
        pushErr(
          'address',
          `Duplicate ${modbusType} address ${raw.address} (already used by item #${prevIdx + 1}).`
        );
      } else {
        seenOffsets.set(offsetKey, i);
      }
    }

    // Duplicate tag warning (non-blocking)
    if (tag) {
      const prevTagIdx = seenTags.get(tag.toLowerCase());
      if (prevTagIdx !== undefined) {
        warnings.push(`Duplicate tag "${tag}" appears at items #${prevTagIdx + 1} and #${i + 1}.`);
      } else {
        seenTags.set(tag.toLowerCase(), i);
      }
    }

    if (plcId) plcIdSet.add(plcId);

    if (errors.length === rowErrCountBefore) {
      items.push({
        plcId,
        tag,
        label,
        description: (raw.description as string).trim(),
        category: raw.category as PlcCategory,
        modbusType: modbusType as PlcModbusType,
        functionCode: raw.functionCode as string,
        address: raw.address as number,
        modbusAddress: raw.modbusAddress as number,
        dataType: raw.dataType as PlcDataType,
        unit: (raw.unit as string).trim(),
        permission: raw.permission as PlcPermission,
        enabled: raw.enabled as boolean,
        mappedOn2D: raw.mappedOn2D as boolean,
        pinned: raw.pinned as boolean,
        value: raw.value as number,
      });
    }
  }

  if (plcIdSet.size > 1) {
    warnings.push(
      `Multiple plcId values detected (${Array.from(plcIdSet).join(', ')}). Entries will still import together.`
    );
  }

  if (rwReadOnlyTags.length > 0) {
    const sample = rwReadOnlyTags.slice(0, 4).join(', ');
    const more = rwReadOnlyTags.length > 4 ? ` +${rwReadOnlyTags.length - 4} more` : '';
    warnings.push(
      `${rwReadOnlyTags.length} read-only table tag(s) (${sample}${more}) are marked "RW" in the export and will be mapped as RO per Modbus FC02/FC04 spec.`
    );
  }

  const summary: PlcProfileSummary = {
    total: items.length,
    holding: items.filter((r) => r.modbusType === 'HOLDING_REGISTER').length,
    input: items.filter((r) => r.modbusType === 'INPUT_REGISTER').length,
    coil: items.filter((r) => r.modbusType === 'COIL').length,
    discrete: items.filter((r) => r.modbusType === 'DISCRETE_INPUT').length,
    enabled: items.filter((r) => r.enabled).length,
    disabled: items.filter((r) => !r.enabled).length,
    pinned: items.filter((r) => r.pinned).length,
    mappedOn2D: items.filter((r) => r.mappedOn2D).length,
    plcIds: Array.from(plcIdSet),
  };

  return {
    ok: errors.length === 0 && items.length > 0,
    errors,
    warnings,
    items,
    summary,
  };
}

export function plcModbusTypeToTable(modbusType: PlcModbusType): RegisterTable {
  return MODBUS_TYPE_TO_TABLE[modbusType];
}

export function plcDataTypeToFormat(dataType: PlcDataType): DataFormat {
  return dataType === 'BOOL' ? 'BIN' : dataType;
}

export interface BuildImportResult {
  registers: RegisterItem[];
  relabeledCount: number;
  addedCount: number;
  skippedDisabledCount: number;
}

/**
 * Converts validated PLC profile entries into Modbus Studio RegisterItems.
 * - `merge`: matches existing registers by (table, address), updating metadata/format
 *   while preserving live RX values, chart history, and custom scale.
 * - `replace`: builds a clean watch list with `hasValue: false` until live RX packets arrive
 *   (never injects fake snapshot values into live charts).
 */
export function buildRegistersFromPlcProfile(
  items: PlcProfileEntry[],
  existing: RegisterItem[],
  mode: 'merge' | 'replace',
  includeDisabled: boolean
): BuildImportResult {
  const now = Date.now();
  const activeItems = includeDisabled ? items : items.filter((item) => item.enabled);
  const skippedDisabledCount = items.length - activeItems.length;

  const existingByKey = new Map<string, RegisterItem>();
  existing.forEach((r) => existingByKey.set(`${r.table}:${r.address}`, r));

  const toMetadata = (entry: PlcProfileEntry) => {
    const table = plcModbusTypeToTable(entry.modbusType);
    const format = plcDataTypeToFormat(entry.dataType);
    const name = `${entry.tag} · ${entry.label}`;
    const aliases = Array.from(
      new Set([
        entry.tag,
        entry.label,
        String(entry.modbusAddress),
        entry.plcId,
        entry.category,
      ])
    ).filter(Boolean);
    const descParts = [entry.description];
    if (!entry.enabled) descParts.push('[disabled in profile]');
    return {
      table,
      format,
      name,
      description: descParts.filter(Boolean).join(' '),
      unit: entry.unit || undefined,
      access: TABLE_META[table].access,
      aliases,
    };
  };

  if (mode === 'replace') {
    const next = activeItems.map((entry, idx) => {
      const meta = toMetadata(entry);
      return {
        id: `${meta.table}-${entry.address}-${now}-${idx}`,
        table: meta.table,
        address: entry.address,
        name: meta.name,
        description: meta.description,
        unit: meta.unit,
        scale: 1,
        format: meta.format,
        access: meta.access,
        rawValue: 0,
        hasValue: false,
        samples: [],
        updatedAt: null,
        autoMapped: false,
        aliases: meta.aliases,
      } satisfies RegisterItem;
    });

    return {
      registers: next,
      relabeledCount: 0,
      addedCount: next.length,
      skippedDisabledCount,
    };
  }

  // Merge & Relabel: preserve existing live RX state & chart samples
  const nextByKey = new Map<string, RegisterItem>();
  existing.forEach((r) => nextByKey.set(`${r.table}:${r.address}`, r));

  let relabeledCount = 0;
  let addedCount = 0;

  activeItems.forEach((entry, idx) => {
    const meta = toMetadata(entry);
    const key = `${meta.table}:${entry.address}`;
    const current = nextByKey.get(key);

    if (current) {
      relabeledCount += 1;
      nextByKey.set(key, {
        ...current,
        name: meta.name,
        description: meta.description,
        unit: meta.unit,
        format: meta.format,
        access: meta.access,
        autoMapped: false,
        aliases: Array.from(new Set([...(current.aliases ?? []), ...meta.aliases])),
      });
    } else {
      addedCount += 1;
      nextByKey.set(key, {
        id: `${meta.table}-${entry.address}-${now}-${idx}`,
        table: meta.table,
        address: entry.address,
        name: meta.name,
        description: meta.description,
        unit: meta.unit,
        scale: 1,
        format: meta.format,
        access: meta.access,
        rawValue: 0,
        hasValue: false,
        samples: [],
        updatedAt: null,
        autoMapped: false,
        aliases: meta.aliases,
      });
    }
  });

  // Keep logical ordering: table order then address ascending
  const tableOrder: Record<RegisterTable, number> = {
    holding: 0,
    input: 1,
    coil: 2,
    discrete: 3,
  };
  const merged = Array.from(nextByKey.values()).sort((a, b) => {
    const tDiff = tableOrder[a.table] - tableOrder[b.table];
    if (tDiff !== 0) return tDiff;
    return a.address - b.address;
  });

  return {
    registers: merged,
    relabeledCount,
    addedCount,
    skippedDisabledCount,
  };
}
