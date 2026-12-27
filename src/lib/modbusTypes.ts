export type RegisterTable = 'holding' | 'input' | 'coil' | 'discrete';

export type FunctionCode = 1 | 2 | 3 | 4 | 5 | 6 | 15 | 16;

export type DataFormat = 'UINT16' | 'INT16' | 'HEX' | 'BIN' | 'FLOAT32' | 'UINT32';

export type ByteOrder = 'AB CD' | 'CD AB' | 'BA DC' | 'DC BA';

export interface RegisterSample {
  ts: number; // Unix epoch ms when RX packet arrived
  raw: number; // Exact raw 0/1 (coil/discrete) or 0..65535 (register)
  wordHigh?: number; // Exact companion second word (address + 1) for 32-bit formats
}

export interface ConnectionProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  unitId: number;
  timeoutMs: number;
  pollIntervalMs: number;
  mode: 'tcp' | 'demo';
  notes?: string;
}

export interface RegisterItem {
  id: string;
  table: RegisterTable;
  address: number; // 0-based protocol offset
  name: string;
  description: string;
  unit?: string;
  scale?: number;
  format: DataFormat;
  access: 'RW' | 'RO';
  rawValue: number; // 0/1 for coil/discrete, 0..65535 for registers
  wordHigh?: number; // companion second word (offset + 1) for 32-bit formats
  hasValue: boolean; // false until a real RX packet populates this register
  samples: RegisterSample[]; // timestamped raw RX samples (decoded dynamically for charts!)
  min?: number;
  max?: number;
  updatedAt: number | null;
  autoMapped?: boolean;
  aliases?: string[];
}

export interface PacketLogEntry {
  id: string;
  requestId?: string;
  timestamp: number;
  direction: 'TX' | 'RX' | 'ERR';
  fc: number;
  address: number;
  quantity: number;
  unitId: number;
  hex: string;
  summary: string;
  latencyMs?: number;
  isError?: boolean;
}

export interface ServerLogEntry {
  id: string;
  ts: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  event: string;
  requestId?: string;
  target?: string;
  unitId?: number;
  fc?: number;
  address?: number;
  quantity?: number;
  latencyMs?: number;
  attempt?: number;
  txHex?: string;
  rxHex?: string;
  message: string;
}

export interface ModbusReadResponse {
  ok: boolean;
  requestId?: string;
  mode: 'tcp' | 'demo';
  unitId: number;
  fc: FunctionCode;
  address: number;
  quantity: number;
  values: number[];
  txHex: string;
  rxHex: string;
  latencyMs: number;
  attempts?: number;
  error?: string;
  hint?: string;
  timestamp: number;
}

export interface ModbusWriteResponse {
  ok: boolean;
  requestId?: string;
  mode: 'tcp' | 'demo';
  unitId: number;
  fc: FunctionCode;
  address: number;
  values: number[];
  txHex: string;
  rxHex: string;
  latencyMs: number;
  error?: string;
  hint?: string;
  timestamp: number;
}

export interface ModbusConnectResponse {
  ok: boolean;
  requestId?: string;
  mode: 'tcp' | 'demo';
  host: string;
  port: number;
  unitId: number;
  latencyMs: number;
  deviceLabel?: string;
  error?: string;
  hint?: string;
}

export interface AppSettings {
  defaultHost: string;
  defaultPort: number;
  defaultUnitId: number;
  connectionTimeoutMs: number;
  defaultPollIntervalMs: number;
  maxReadRetries: number;
  retryDelayMs: number;
  idleCloseSec: number;
  defaultScanFc: 1 | 2 | 3 | 4;
  defaultScanQty: number;
  defaultByteOrder: ByteOrder;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  defaultHost: '192.168.127.254',
  defaultPort: 5020,
  defaultUnitId: 1,
  connectionTimeoutMs: 2500,
  defaultPollIntervalMs: 1000,
  maxReadRetries: 1,
  retryDelayMs: 150,
  idleCloseSec: 60,
  defaultScanFc: 3,
  defaultScanQty: 10,
  defaultByteOrder: 'AB CD',
};

export interface PollChunk {
  fc: 1 | 2 | 3 | 4;
  address: number;
  quantity: number;
}

export interface PollSampleEvent {
  seq: number;
  requestId: string;
  fc: 1 | 2 | 3 | 4;
  address: number;
  quantity: number;
  values: number[];
  txHex: string;
  rxHex: string;
  latencyMs: number;
  attempts: number;
  timestamp: number;
}

export interface PollErrorEvent {
  seq: number;
  requestId: string;
  fc: 1 | 2 | 3 | 4;
  address: number;
  quantity: number;
  error: string;
  txHex: string;
  rxHex: string;
  latencyMs: number;
  timestamp: number;
}

export interface PollSnapshotEvent {
  sessionId: string;
  running: boolean;
  seq: number;
  intervalMs: number;
  pollCount: number;
  lastLatencyMs: number | null;
  lastError: string | null;
  lastPollAt: number | null;
  buffers: Record<string, RegisterSample[]>;
}

export interface PollStartResponse {
  ok: boolean;
  sessionId?: string;
  running?: boolean;
  intervalMs?: number;
  chunksCount?: number;
  pollCount?: number;
  seq?: number;
  error?: string;
}


