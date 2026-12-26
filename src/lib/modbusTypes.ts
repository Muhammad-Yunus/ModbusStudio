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
