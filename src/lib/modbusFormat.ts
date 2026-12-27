import type { ByteOrder, DataFormat, RegisterItem, RegisterSample, RegisterTable } from './modbusTypes';

export const TABLE_META: Record<
  RegisterTable,
  { label: string; short: string; readFc: 1 | 2 | 3 | 4; writeFc?: 5 | 6; baseAddr: number; access: 'RW' | 'RO' }
> = {
  holding: { label: 'Holding', short: 'HR', readFc: 3, writeFc: 6, baseAddr: 40001, access: 'RW' },
  input: { label: 'Input', short: 'IR', readFc: 4, baseAddr: 30001, access: 'RO' },
  coil: { label: 'Coils', short: 'CL', readFc: 1, writeFc: 5, baseAddr: 1, access: 'RW' },
  discrete: { label: 'Discrete', short: 'DI', readFc: 2, baseAddr: 10001, access: 'RO' },
};

export function formatModbusAddress(table: RegisterTable, offset: number): string {
  const base = TABLE_META[table].baseAddr;
  const display = base + offset;
  if (table === 'coil') return String(display).padStart(5, '0');
  return String(display);
}

export function formatHexWord(val: number): string {
  return `0x${(val & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

export function formatHexOffset(offset: number): string {
  return `0x${(offset & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

export function formatBinaryWord(val: number): string {
  const bin = (val & 0xffff).toString(2).padStart(16, '0');
  return `${bin.slice(0, 4)} ${bin.slice(4, 8)} ${bin.slice(8, 12)} ${bin.slice(12, 16)}`;
}

export function toSigned16(val: number): number {
  const u = val & 0xffff;
  return u >= 0x8000 ? u - 0x10000 : u;
}

export function combine32(word0: number, word1: number, order: ByteOrder): DataView {
  const a = (word0 >> 8) & 0xff;
  const b = word0 & 0xff;
  const c = (word1 >> 8) & 0xff;
  const d = word1 & 0xff;
  const buf = new ArrayBuffer(4);
  const bytes = new Uint8Array(buf);
  switch (order) {
    case 'AB CD':
      bytes.set([a, b, c, d]);
      break;
    case 'CD AB':
      bytes.set([c, d, a, b]);
      break;
    case 'BA DC':
      bytes.set([b, a, d, c]);
      break;
    case 'DC BA':
      bytes.set([d, c, b, a]);
      break;
  }
  return new DataView(buf);
}

export function split32(buffer: ArrayBuffer, order: ByteOrder): [number, number] {
  const bytes = new Uint8Array(buffer);
  let a = bytes[0];
  let b = bytes[1];
  let c = bytes[2];
  let d = bytes[3];
  switch (order) {
    case 'AB CD':
      break;
    case 'CD AB':
      [a, b, c, d] = [c, d, a, b];
      break;
    case 'BA DC':
      [a, b, c, d] = [b, a, d, c];
      break;
    case 'DC BA':
      [a, b, c, d] = [d, c, b, a];
      break;
  }
  return [((a << 8) | b) & 0xffff, ((c << 8) | d) & 0xffff];
}

/**
 * Decodes ANY raw sample into a truthful finite JS number suitable for real-time charting.
 * Returns null if the sample cannot be plotted as a finite number (e.g., NaN / Infinity float).
 */
export function decodeNumericSample(
  sample: RegisterSample,
  table: RegisterTable,
  format: DataFormat,
  scale = 1,
  order: ByteOrder = 'AB CD'
): number | null {
  if (table === 'coil' || table === 'discrete') {
    return sample.raw ? 1 : 0;
  }
  const safeScale = Number.isFinite(scale) && scale !== 0 ? scale : 1;
  const raw = sample.raw & 0xffff;

  switch (format) {
    case 'UINT16':
    case 'HEX':
    case 'BIN': {
      const val = safeScale !== 1 && format === 'UINT16' ? raw * safeScale : raw;
      return Number.isFinite(val) ? Number(val.toFixed(4)) : null;
    }
    case 'INT16': {
      const s = toSigned16(raw);
      const val = safeScale !== 1 ? s * safeScale : s;
      return Number.isFinite(val) ? Number(val.toFixed(4)) : null;
    }
    case 'FLOAT32': {
      if (sample.wordHigh === undefined) return null;
      const view = combine32(raw, sample.wordHigh, order);
      const f = view.getFloat32(0, false);
      if (!Number.isFinite(f)) return null;
      const val = safeScale !== 1 ? f * safeScale : f;
      if (!Number.isFinite(val)) return null;
      return Math.abs(val) >= 1000 ? Number(val.toFixed(2)) : Number(val.toFixed(4));
    }
    case 'UINT32': {
      if (sample.wordHigh === undefined) return null;
      const view = combine32(raw, sample.wordHigh, order);
      const u32 = view.getUint32(0, false);
      const val = safeScale !== 1 ? u32 * safeScale : u32;
      return Number.isFinite(val) ? Number(val.toFixed(4)) : null;
    }
  }
}

/**
 * Encodes a user-typed value string into Modbus 16-bit word(s) matching the register's DataFormat and ByteOrder.
 * Supports decimal, negative INT16, hex (0x...), binary (0b...), FLOAT32 (2 words via FC16), and UINT32 (2 words via FC16).
 */
export function encodeWriteInput(
  input: string,
  format: DataFormat,
  order: ByteOrder = 'AB CD'
): { ok: true; fc: 6 | 16; values: number[] } | { ok: false; error: string } {
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter a value to write.' };
  }

  let num: number;
  if (trimmed.toLowerCase().startsWith('0x')) {
    num = parseInt(trimmed, 16);
  } else if (trimmed.toLowerCase().startsWith('0b')) {
    num = parseInt(trimmed.slice(2), 2);
  } else {
    num = Number(trimmed);
  }

  if (!Number.isFinite(num)) {
    return { ok: false, error: 'Invalid numeric format (use decimal, 0xHEX, or 0bBIN).' };
  }

  if (format === 'FLOAT32') {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setFloat32(0, num, false);
    return { ok: true, fc: 16, values: split32(buf, order) };
  }

  if (format === 'UINT32') {
    if (num < 0 || num > 0xffffffff) {
      return { ok: false, error: 'UINT32 value must be between 0 and 4294967295.' };
    }
    const buf = new ArrayBuffer(4);
    new DataView(buf).setUint32(0, Math.round(num), false);
    return { ok: true, fc: 16, values: split32(buf, order) };
  }

  if (format === 'INT16') {
    const rounded = Math.round(num);
    if (rounded < -32768 || rounded > 32767) {
      return { ok: false, error: 'INT16 value must be between -32768 and 32767.' };
    }
    return { ok: true, fc: 6, values: [rounded & 0xffff] };
  }

  const rounded = Math.round(num);
  if (rounded < 0 || rounded > 65535) {
    return { ok: false, error: '16-bit register value must be between 0 and 65535.' };
  }
  return { ok: true, fc: 6, values: [rounded] };
}

export function formatRegisterValue(
  item: RegisterItem,
  overrideFormat?: DataFormat,
  order: ByteOrder = 'AB CD'
): string {
  if (!item.hasValue) {
    return '—';
  }
  const isBit = item.table === 'coil' || item.table === 'discrete';
  if (isBit) {
    return item.rawValue ? 'ON (1)' : 'OFF (0)';
  }
  const fmt = overrideFormat ?? item.format;
  const raw = item.rawValue & 0xffff;
  const scale = item.scale ?? 1;

  switch (fmt) {
    case 'UINT16': {
      const scaled = scale !== 1 ? Number((raw * scale).toFixed(3)) : raw;
      return item.unit ? `${scaled} ${item.unit}` : String(scaled);
    }
    case 'INT16': {
      const s = toSigned16(raw);
      const scaled = scale !== 1 ? Number((s * scale).toFixed(3)) : s;
      return item.unit ? `${scaled} ${item.unit}` : String(scaled);
    }
    case 'HEX':
      return formatHexWord(raw);
    case 'BIN':
      return formatBinaryWord(raw);
    case 'FLOAT32': {
      if (item.wordHigh === undefined) return 'Needs +1 word';
      const view = combine32(raw, item.wordHigh, order);
      const f = view.getFloat32(0, false);
      if (!Number.isFinite(f)) return Number.isNaN(f) ? 'NaN' : f > 0 ? '+Inf' : '-Inf';
      const scaled = scale !== 1 ? f * scale : f;
      const formatted = formatCompactNumber(scaled);
      return item.unit ? `${formatted} ${item.unit}` : formatted;
    }
    case 'UINT32': {
      if (item.wordHigh === undefined) return 'Needs +1 word';
      const view = combine32(raw, item.wordHigh, order);
      const u32 = view.getUint32(0, false);
      const scaled = scale !== 1 ? Number((u32 * scale).toFixed(3)) : u32;
      return item.unit ? `${scaled} ${item.unit}` : String(scaled);
    }
  }
}

export function formatCompactNumber(val: number): string {
  if (!Number.isFinite(val)) return String(val);
  const abs = Math.abs(val);
  if (abs === 0) return '0';
  if (abs >= 1e6 || abs < 1e-3) return val.toExponential(2);
  if (abs >= 1000) return val.toFixed(1).replace(/\.0$/, '');
  if (Number.isInteger(val)) return String(val);
  return val.toFixed(2).replace(/\.?0+$/, '');
}

export function formatShortNumericValue(
  item: RegisterItem,
  order: ByteOrder = 'AB CD'
): string {
  if (!item.hasValue) return '—';
  if (item.table === 'coil' || item.table === 'discrete') {
    return item.rawValue ? '1' : '0';
  }
  if (item.format === 'HEX') return formatHexWord(item.rawValue);
  if (item.format === 'BIN') return `0b${(item.rawValue & 0xffff).toString(2).padStart(8, '0')}`;
  if (item.format === 'INT16') return String(toSigned16(item.rawValue));
  if (item.format === 'FLOAT32') {
    if (item.wordHigh === undefined) return '—';
    const view = combine32(item.rawValue, item.wordHigh, order);
    const f = view.getFloat32(0, false);
    return Number.isFinite(f) ? formatCompactNumber(f * (item.scale ?? 1)) : 'NaN';
  }
  if (item.format === 'UINT32') {
    if (item.wordHigh === undefined) return '—';
    const view = combine32(item.rawValue, item.wordHigh, order);
    return String(view.getUint32(0, false));
  }
  const scale = item.scale ?? 1;
  return scale !== 1 ? formatCompactNumber(item.rawValue * scale) : String(item.rawValue);
}

export function buildPreviewTxHex(
  unitId: number,
  fc: number,
  address: number,
  values: number[],
  txId = 1
): string {
  const bytes: number[] = [];
  if (fc === 16) {
    const byteCount = values.length * 2;
    const len = 7 + byteCount;
    bytes.push(
      (txId >> 8) & 0xff,
      txId & 0xff,
      0x00,
      0x00,
      (len >> 8) & 0xff,
      len & 0xff,
      unitId & 0xff,
      16,
      (address >> 8) & 0xff,
      address & 0xff,
      (values.length >> 8) & 0xff,
      values.length & 0xff,
      byteCount & 0xff
    );
    values.forEach((v) => {
      bytes.push((v >> 8) & 0xff, v & 0xff);
    });
  } else {
    const valOrQty = values[0] ?? 0;
    bytes.push(
      (txId >> 8) & 0xff,
      txId & 0xff,
      0x00,
      0x00,
      0x00,
      0x06,
      unitId & 0xff,
      fc & 0xff,
      (address >> 8) & 0xff,
      address & 0xff,
      (valOrQty >> 8) & 0xff,
      valOrQty & 0xff
    );
  }
  return bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

export function formatTimeClock(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

export function formatFunctionCodeLabel(fc: number): string {
  switch (fc) {
    case 1:
      return 'FC01 Read Coils';
    case 2:
      return 'FC02 Read Discrete';
    case 3:
      return 'FC03 Read Holding';
    case 4:
      return 'FC04 Read Input';
    case 5:
      return 'FC05 Force Coil';
    case 6:
      return 'FC06 Write Reg';
    case 15:
      return 'FC15 Write Coils';
    case 16:
      return 'FC16 Write Regs';
    default:
      return `FC${String(fc).padStart(2, '0')}`;
  }
}

export function safeCsvCell(value: string | number | undefined): string {
  const raw = value === undefined ? '' : String(value);
  const escaped = raw.replace(/"/g, '""');
  if (/^[=+\-@\t\r]/.test(escaped)) {
    return `"'${escaped}"`;
  }
  return `"${escaped}"`;
}

// ---------- Strict Target & Register Input Validation ----------

const STRICT_IPV4_REGEX =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const HOSTNAME_REGEX =
  /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;

export function isValidHostOrIp(raw: string, allowDemo = true): boolean {
  const host = raw.trim();
  if (!host) return false;
  if (allowDemo && host.toLowerCase() === 'demo://moxa-mb3180') return true;
  if (host.toLowerCase() === 'localhost') return true;
  // Reject dotted numeric strings that fail IPv4 octet checks (e.g. 192.168.1.999 or 10.0.1)
  if (/^[\d.]+$/.test(host)) {
    return STRICT_IPV4_REGEX.test(host);
  }
  return STRICT_IPV4_REGEX.test(host) || HOSTNAME_REGEX.test(host);
}

export function validateStrictInt(raw: string, min: number, max: number, label: string): {
  ok: true;
  value: number;
} | {
  ok: false;
  error: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: `${label} is required.` };
  if (!/^-?\d+$/.test(trimmed)) return { ok: false, error: `${label} must be a whole number.` };
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < min || num > max) {
    return { ok: false, error: `${label} must be between ${min} and ${max}.` };
  }
  return { ok: true, value: num };
}

export interface TargetFieldErrors {
  host?: string;
  port?: string;
  unitId?: string;
  timeoutMs?: string;
  pollIntervalMs?: string;
}

export function validateTargetFields(input: {
  host: string;
  port: string;
  unitId: string;
  timeoutMs?: string;
  pollIntervalMs?: string;
  allowDemo?: boolean;
}): {
  ok: boolean;
  errors: TargetFieldErrors;
  value?: {
    host: string;
    port: number;
    unitId: number;
    timeoutMs: number;
    pollIntervalMs: number;
    isDemo: boolean;
  };
} {
  const errors: TargetFieldErrors = {};
  const host = input.host.trim();
  const allowDemo = input.allowDemo ?? true;
  const isDemo = allowDemo && host.toLowerCase().startsWith('demo://');

  if (!host) {
    errors.host = 'Host / IP address is required.';
  } else if (isDemo && host.toLowerCase() !== 'demo://moxa-mb3180') {
    errors.host = 'Use demo://moxa-mb3180 for the simulated gateway.';
  } else if (!isValidHostOrIp(host, allowDemo)) {
    errors.host = 'Enter a valid IPv4 address (e.g. 192.168.127.254) or hostname.';
  }

  const portRes = validateStrictInt(input.port, 1, 65535, 'Port');
  if (!portRes.ok) errors.port = portRes.error;

  const unitRes = validateStrictInt(input.unitId, 0, 247, 'Unit ID');
  if (!unitRes.ok) errors.unitId = unitRes.error;

  let timeoutMs = 2500;
  if (input.timeoutMs !== undefined) {
    const tRes = validateStrictInt(input.timeoutMs, 300, 10000, 'Timeout');
    if (!tRes.ok) errors.timeoutMs = tRes.error;
    else timeoutMs = tRes.value;
  }

  let pollIntervalMs = 1000;
  if (input.pollIntervalMs !== undefined) {
    const pRes = validateStrictInt(input.pollIntervalMs, 250, 10000, 'Poll interval');
    if (!pRes.ok) errors.pollIntervalMs = pRes.error;
    else pollIntervalMs = pRes.value;
  }

  if (Object.keys(errors).length > 0 || !portRes.ok || !unitRes.ok) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors,
    value: {
      host,
      port: portRes.value,
      unitId: unitRes.value,
      timeoutMs,
      pollIntervalMs,
      isDemo,
    },
  };
}

