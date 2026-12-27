import 'dotenv/config';
import express, { Request, Response } from 'express';
import crypto from 'crypto';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { closeDb, dbFilePath } from './src/db/index';
import {
  deleteProfile,
  getBootstrapState,
  getProfileRegisters,
  getSettingsState,
  listProfiles,
  replaceProfileRegisters,
  updateSettingsState,
  upsertProfile,
  validateProfilePayload,
  validateRegistersPayload,
} from './src/db/store';

let cachedAi: GoogleGenAI | null = null;
function getGenAiClient(): GoogleGenAI {
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAi;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const defaultJsonParser = express.json({ limit: '256kb' });
const registerMapJsonParser = express.json({ limit: '2mb' });
app.use((req, res, next) => {
  if (req.method === 'PUT' && /^\/api\/storage\/profiles\/[^/]+\/registers$/.test(req.path)) {
    registerMapJsonParser(req, res, next);
    return;
  }
  defaultJsonParser(req, res, next);
});

// ---------- Structured Runtime Logger & Ring Buffer ----------
type LogLevel = 'INFO' | 'WARN' | 'ERROR';

interface ServerLogEntry {
  id: string;
  ts: string;
  level: LogLevel;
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

const MAX_SERVER_LOGS = 400;
const serverLogs: ServerLogEntry[] = [];
const serverStats = {
  startedAt: new Date().toISOString(),
  totalRequests: 0,
  totalTxFrames: 0,
  totalRxFrames: 0,
  totalErrors: 0,
  totalRetries: 0,
};

function logEvent(entry: Omit<ServerLogEntry, 'id' | 'ts'>) {
  const full: ServerLogEntry = {
    id: crypto.randomUUID().slice(0, 8),
    ts: new Date().toISOString(),
    ...entry,
  };
  serverLogs.unshift(full);
  if (serverLogs.length > MAX_SERVER_LOGS) serverLogs.length = MAX_SERVER_LOGS;

  const line = JSON.stringify({
    ts: full.ts,
    level: full.level,
    event: full.event,
    reqId: full.requestId,
    target: full.target,
    unit: full.unitId,
    fc: full.fc,
    addr: full.address,
    qty: full.quantity,
    ms: full.latencyMs,
    attempt: full.attempt,
    msg: full.message,
  });

  if (full.level === 'ERROR') {
    console.error(line);
  } else if (full.level === 'WARN') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

function makeRequestId(): string {
  return crypto.randomBytes(4).toString('hex');
}

// ---------- Security & Strict Input Validation ----------
const HOST_REGEX =
  /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
const BLOCKED_META_HOSTS = new Set(['169.254.169.254', 'metadata.google.internal', 'metadata']);

function isDemoHost(host: unknown): boolean {
  return typeof host === 'string' && host.trim().toLowerCase().startsWith('demo://');
}

function validateTarget(rawHost: unknown, rawPort: unknown, rawUnitId: unknown, rawTimeout: unknown) {
  if (typeof rawHost !== 'string' || !rawHost.trim()) {
    return { error: 'Host or IP address is required.' };
  }
  const host = rawHost.trim();
  const isDemo = isDemoHost(host);

  if (!isDemo) {
    if (BLOCKED_META_HOSTS.has(host.toLowerCase())) {
      return { error: 'Target host is blocked for safety.' };
    }
    const isIpv4 = net.isIPv4(host);
    const isIpv6 = net.isIPv6(host);
    if (!isIpv4 && !isIpv6 && !HOST_REGEX.test(host)) {
      return { error: 'Invalid host or IP address format.' };
    }
  }

  const port = Number(rawPort ?? 5020);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { error: 'TCP port must be an integer between 1 and 65535.' };
  }

  const unitId = Number(rawUnitId ?? 1);
  if (!Number.isInteger(unitId) || unitId < 0 || unitId > 247) {
    return { error: 'Unit ID must be an integer between 0 and 247.' };
  }

  const parsedTimeout = Number(rawTimeout);
  const timeoutMs = Number.isFinite(parsedTimeout)
    ? Math.min(10000, Math.max(300, Math.round(parsedTimeout)))
    : 2500;

  return { host, port, unitId, timeoutMs, isDemo };
}

function toHex(buf: Buffer | Uint8Array): string {
  return Array.from(buf)
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join(' ');
}

function modbusExceptionText(code: number): string {
  switch (code) {
    case 0x01:
      return 'Illegal Function (0x01)';
    case 0x02:
      return 'Illegal Data Address (0x02)';
    case 0x03:
      return 'Illegal Data Value (0x03)';
    case 0x04:
      return 'Server Device Failure (0x04)';
    case 0x05:
      return 'Acknowledge (0x05)';
    case 0x06:
      return 'Server Device Busy (0x06)';
    case 0x0a:
      return 'Gateway Path Unavailable (0x0A)';
    case 0x0b:
      return 'Gateway Target Failed to Respond (0x0B)';
    default:
      return `Modbus Exception (0x${code.toString(16).toUpperCase()})`;
  }
}

function buildMbapRequest(txId: number, unitId: number, pdu: Buffer): Buffer {
  const header = Buffer.alloc(7);
  header.writeUInt16BE(txId & 0xffff, 0);
  header.writeUInt16BE(0, 2); // Protocol ID = 0 (Modbus TCP)
  header.writeUInt16BE(1 + pdu.length, 4);
  header.writeUInt8(unitId & 0xff, 6);
  return Buffer.concat([header, pdu]);
}

function formatConnectionHint(host: string): string {
  if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)) {
    return 'Private LAN IPs are reachable only when Modbus Studio runs on your local PC/network. Use Demo PLC only for UI preview.';
  }
  return 'Check target reachability, open TCP port (default 5020), firewall rules, and matching Unit ID.';
}

// ---------- Production-Grade Persistent Modbus TCP Connection Pool ----------
const IDLE_CLOSE_MS = 60_000;

class ModbusTcpClient {
  private readonly key: string;
  private readonly host: string;
  private readonly port: number;
  private socket: net.Socket | null = null;
  private rxBuffer: Buffer = Buffer.alloc(0);
  private txCounter = 1;
  private queue: Promise<void> = Promise.resolve();
  private lastUsedAt = Date.now();
  private idleTimer: NodeJS.Timeout | null = null;
  private activeRequest: {
    txId: number;
    unitId: number;
    timer: NodeJS.Timeout;
    resolve: (rxFrame: Buffer) => void;
    reject: (err: Error) => void;
  } | null = null;

  constructor(host: string, port: number) {
    this.host = host;
    this.port = port;
    this.key = `${host}:${port}`;
    this.scheduleIdleClose();
  }

  private nextTxId(): number {
    const id = this.txCounter;
    this.txCounter = (this.txCounter + 1) & 0xffff;
    if (this.txCounter === 0) this.txCounter = 1;
    return id;
  }

  private idleCloseMs = IDLE_CLOSE_MS;

  setIdleCloseMs(ms: number) {
    if (Number.isFinite(ms) && ms >= 10_000 && ms <= 600_000) {
      this.idleCloseMs = Math.round(ms);
    }
  }

  private scheduleIdleClose() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (!this.activeRequest && this.socket) {
        logEvent({
          level: 'INFO',
          event: 'tcp.idle_close',
          target: this.key,
          message: `Closed idle Modbus TCP socket cleanly (${Math.round(this.idleCloseMs / 1000)}s idle)`,
        });
        this.close();
      }
    }, this.idleCloseMs);
    this.idleTimer.unref();
  }

  isConnected(): boolean {
    return Boolean(this.socket && !this.socket.destroyed && this.socket.readyState === 'open');
  }

  getStats() {
    return {
      target: this.key,
      connected: this.isConnected(),
      lastUsedAt: new Date(this.lastUsedAt).toISOString(),
    };
  }

  private rejectActive(err: Error) {
    if (!this.activeRequest) return;
    const req = this.activeRequest;
    this.activeRequest = null;
    clearTimeout(req.timer);
    req.reject(err);
  }

  private attachSocketHandlers(sock: net.Socket) {
    sock.on('data', (chunk: Buffer) => {
      this.rxBuffer = Buffer.concat([this.rxBuffer, chunk]);
      while (this.rxBuffer.length >= 7) {
        const rxProto = this.rxBuffer.readUInt16BE(2);
        const mbapLen = this.rxBuffer.readUInt16BE(4);
        const expectedLen = 6 + mbapLen;

        if (rxProto !== 0 || mbapLen < 2 || expectedLen > 260) {
          const protoErr = new Error(
            `Malformed MBAP header (proto=${rxProto}, len=${mbapLen}). Resetting socket.`
          );
          this.rxBuffer = Buffer.alloc(0);
          this.rejectActive(protoErr);
          this.close();
          return;
        }
        if (this.rxBuffer.length < expectedLen) return;

        const rxFrame = this.rxBuffer.subarray(0, expectedLen);
        this.rxBuffer = this.rxBuffer.subarray(expectedLen);

        if (!this.activeRequest) {
          logEvent({
            level: 'WARN',
            event: 'tcp.unsolicited_frame',
            target: this.key,
            rxHex: toHex(rxFrame),
            message: 'Discarded unsolicited TCP frame with no active request',
          });
          continue;
        }

        const rxTxId = rxFrame.readUInt16BE(0);
        const rxUnitId = rxFrame.readUInt8(6);

        if (rxTxId !== this.activeRequest.txId) {
          logEvent({
            level: 'WARN',
            event: 'tcp.txid_mismatch',
            target: this.key,
            unitId: this.activeRequest.unitId,
            rxHex: toHex(rxFrame),
            message: `Ignored stale frame (got txId=${rxTxId}, expected=${this.activeRequest.txId})`,
          });
          continue;
        }

        // Strict unit ID verification for gateways (except broadcast unitId 0)
        if (this.activeRequest.unitId !== 0 && rxUnitId !== this.activeRequest.unitId) {
          logEvent({
            level: 'WARN',
            event: 'tcp.unit_mismatch',
            target: this.key,
            unitId: this.activeRequest.unitId,
            rxHex: toHex(rxFrame),
            message: `Ignored frame from unexpected unitId=${rxUnitId}`,
          });
          continue;
        }

        const req = this.activeRequest;
        this.activeRequest = null;
        clearTimeout(req.timer);
        req.resolve(rxFrame);
        return;
      }
    });

    sock.on('error', (err) => {
      logEvent({
        level: 'WARN',
        event: 'tcp.socket_error',
        target: this.key,
        message: err.message || 'Socket error',
      });
      this.rejectActive(err);
      this.close();
    });

    sock.on('close', (hadError) => {
      if (this.socket === sock) {
        this.socket = null;
      }
      this.rxBuffer = Buffer.alloc(0);
      this.rejectActive(
        new Error(hadError ? 'TCP connection closed due to socket error.' : 'Remote device closed TCP connection.')
      );
    });
  }

  async ensureConnected(timeoutMs: number, requestId: string): Promise<number> {
    const start = Date.now();
    if (this.isConnected()) {
      this.lastUsedAt = Date.now();
      return 0;
    }

    this.close();

    return new Promise<number>((resolve, reject) => {
      const sock = new net.Socket();
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        sock.destroy();
        reject(new Error(`TCP connect timed out after ${timeoutMs} ms`));
      }, timeoutMs);

      sock.once('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        sock.destroy();
        reject(err);
      });

      sock.connect(this.port, this.host, () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        sock.setNoDelay(true);
        sock.setKeepAlive(true, 15_000);
        this.socket = sock;
        this.rxBuffer = Buffer.alloc(0);
        this.lastUsedAt = Date.now();
        this.attachSocketHandlers(sock);
        this.scheduleIdleClose();
        const elapsed = Date.now() - start;
        logEvent({
          level: 'INFO',
          event: 'tcp.connected',
          requestId,
          target: this.key,
          latencyMs: elapsed,
          message: `Established persistent Modbus TCP socket (${elapsed} ms)`,
        });
        resolve(elapsed);
      });
    });
  }

  private runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.queue.then(fn, fn);
    this.queue = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  /**
   * Executes one Modbus TCP transaction strictly serialized over the persistent socket.
   * For idempotent read operations (retryable=true), performs at most 1 automatic reconnect + retry
   * on transient socket drop or reset. Writes are NEVER silently retried.
   */
  async execute(
    unitId: number,
    pdu: Buffer,
    timeoutMs: number,
    requestId: string,
    retryable: boolean,
    maxRetries = 1,
    retryDelayMs = 150
  ): Promise<{ txFrame: Buffer; rxFrame: Buffer; latencyMs: number; attempts: number }> {
    return this.runSerialized(async () => {
      const safeRetries = retryable ? Math.min(5, Math.max(0, Math.round(maxRetries))) : 0;
      const safeDelay = Math.min(3000, Math.max(0, Math.round(retryDelayMs)));
      const maxAttempts = 1 + safeRetries;
      let lastErr: Error | null = null;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const start = Date.now();
        try {
          await this.ensureConnected(timeoutMs, requestId);
          const sock = this.socket;
          if (!sock || sock.destroyed) {
            throw new Error('Modbus TCP socket is not ready.');
          }

          const txId = this.nextTxId();
          const txFrame = buildMbapRequest(txId, unitId, pdu);
          this.lastUsedAt = Date.now();
          this.scheduleIdleClose();
          serverStats.totalTxFrames++;

          const rxFrame = await new Promise<Buffer>((resolve, reject) => {
            const timer = setTimeout(() => {
              this.rejectActive(new Error(`Response timed out after ${timeoutMs} ms`));
              this.close();
            }, timeoutMs);

            this.activeRequest = { txId, unitId, timer, resolve, reject };
            sock.write(txFrame, (err) => {
              if (err) {
                this.rejectActive(err);
                this.close();
              }
            });
          });

          serverStats.totalRxFrames++;
          this.lastUsedAt = Date.now();
          this.scheduleIdleClose();
          return { txFrame, rxFrame, latencyMs: Date.now() - start, attempts: attempt };
        } catch (err) {
          lastErr = err instanceof Error ? err : new Error('Unknown Modbus TCP error');
          if (attempt < maxAttempts) {
            serverStats.totalRetries++;
            logEvent({
              level: 'WARN',
              event: 'tcp.retry',
              requestId,
              target: this.key,
              unitId,
              attempt,
              message: `Transient read error (${lastErr.message}); retrying (${attempt}/${safeRetries}) after ${safeDelay}ms`,
            });
            this.close();
            if (safeDelay > 0) {
              await new Promise((r) => setTimeout(r, safeDelay));
            }
          }
        }
      }

      throw lastErr ?? new Error('Modbus TCP transaction failed.');
    });
  }

  close() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.rejectActive(new Error('Modbus TCP connection closed by client.'));
    if (this.socket) {
      const sock = this.socket;
      this.socket = null;
      sock.removeAllListeners();
      sock.destroy();
    }
    this.rxBuffer = Buffer.alloc(0);
  }
}

const connectionPool = new Map<string, ModbusTcpClient>();

function getClient(host: string, port: number): ModbusTcpClient {
  const key = `${host}:${port}`;
  let client = connectionPool.get(key);
  if (!client) {
    client = new ModbusTcpClient(host, port);
    connectionPool.set(key, client);
  }
  return client;
}

function disconnectClient(host: string, port: number): boolean {
  const key = `${host}:${port}`;
  const client = connectionPool.get(key);
  if (!client) return false;
  client.close();
  connectionPool.delete(key);
  return true;
}

// ---------- Strict Modbus PDU Response Validators ----------
function parseReadResponse(
  fc: number,
  quantity: number,
  rxFrame: Buffer
): { ok: boolean; values: number[]; error?: string } {
  if (rxFrame.length < 9) {
    return { ok: false, values: [], error: 'Incomplete Modbus TCP read response frame.' };
  }
  const rxFc = rxFrame.readUInt8(7);
  if (rxFc & 0x80) {
    const code = rxFrame.length > 8 ? rxFrame.readUInt8(8) : 0;
    return { ok: false, values: [], error: modbusExceptionText(code) };
  }
  if (rxFc !== fc) {
    return { ok: false, values: [], error: `Unexpected function code echoed (got FC${rxFc}, expected FC${fc}).` };
  }
  const byteCount = rxFrame.readUInt8(8);
  const expectedBytes = fc === 1 || fc === 2 ? Math.ceil(quantity / 8) : quantity * 2;
  if (rxFrame.length - 9 < byteCount || byteCount < expectedBytes) {
    return {
      ok: false,
      values: [],
      error: `Invalid payload byteCount (got ${byteCount}, expected ${expectedBytes}).`,
    };
  }
  const values: number[] = [];
  if (fc === 1 || fc === 2) {
    const data = rxFrame.subarray(9, 9 + byteCount);
    for (let i = 0; i < quantity; i++) {
      values.push((data[Math.floor(i / 8)] >> (i % 8)) & 1);
    }
  } else {
    for (let i = 0; i < quantity; i++) {
      values.push(rxFrame.readUInt16BE(9 + i * 2));
    }
  }
  return { ok: true, values };
}

function parseWriteResponse(
  fc: number,
  address: number,
  values: number[],
  rxFrame: Buffer
): { ok: boolean; error?: string } {
  if (rxFrame.length < 9) {
    return { ok: false, error: 'Incomplete Modbus TCP write response frame.' };
  }
  const rxFc = rxFrame.readUInt8(7);
  if (rxFc & 0x80) {
    const code = rxFrame.length > 8 ? rxFrame.readUInt8(8) : 0;
    return { ok: false, error: modbusExceptionText(code) };
  }
  if (rxFc !== fc) {
    return { ok: false, error: `Unexpected write FC echoed (got FC${rxFc}, expected FC${fc}).` };
  }
  if (rxFrame.length < 12) {
    return { ok: false, error: 'Truncated write acknowledgement frame.' };
  }
  const rxAddr = rxFrame.readUInt16BE(8);
  if (rxAddr !== address) {
    return { ok: false, error: `Write address mismatch (got ${rxAddr}, expected ${address}).` };
  }
  const rxWord = rxFrame.readUInt16BE(10);
  if (fc === 5) {
    const expected = values[0] ? 0xff00 : 0x0000;
    if (rxWord !== expected) {
      return { ok: false, error: `Coil value echo mismatch (got 0x${rxWord.toString(16)}).` };
    }
  } else if (fc === 6) {
    if (rxWord !== (values[0] & 0xffff)) {
      return { ok: false, error: `Register value echo mismatch (got ${rxWord}, expected ${values[0]}).` };
    }
  } else if (fc === 15 || fc === 16) {
    if (rxWord !== values.length) {
      return { ok: false, error: `Write quantity mismatch (got ${rxWord}, expected ${values.length}).` };
    }
  }
  return { ok: true };
}

// ---------- In-Memory Demo Moxa MB3180 PLC Simulator (Demo Mode ONLY) ----------
const demoState = {
  holding: new Uint16Array(256),
  input: new Uint16Array(256),
  coils: new Uint8Array(256),
  discrete: new Uint8Array(256),
  txCounter: 1,
  flowTotal: 140.5,
  watchdog: 2048,
};

function writeFloat32ToWords(target: Uint16Array, offset: number, val: number) {
  const b = Buffer.alloc(4);
  b.writeFloatBE(val, 0);
  target[offset] = b.readUInt16BE(0);
  target[offset + 1] = b.readUInt16BE(2);
}

function initDemoState() {
  demoState.holding[0] = 1480;
  demoState.holding[1] = 645;
  demoState.holding[2] = 225;
  demoState.holding[3] = 415;
  demoState.holding[4] = 0x0407;
  demoState.holding[5] = 185;
  writeFloat32ToWords(demoState.holding, 6, demoState.flowTotal);
  demoState.holding[8] = demoState.watchdog;
  demoState.holding[9] = 9600;

  demoState.input[0] = 234;
  demoState.input[1] = 289;
  demoState.input[2] = 412;
  demoState.input[3] = 184;
  demoState.input[4] = 3982;
  demoState.input[5] = 742;
  demoState.input[6] = 0b0010_0101_0000_1101;

  demoState.coils[0] = 1;
  demoState.coils[1] = 0;
  demoState.coils[2] = 1;
  demoState.coils[3] = 0;

  demoState.discrete[0] = 1;
  demoState.discrete[1] = 0;
  demoState.discrete[2] = 1;
}

initDemoState();

function tickDemoPhysics() {
  const pumpRunning = demoState.coils[0] === 1;
  const speedSp = demoState.holding[0];
  const tempSp = demoState.holding[2] >= 0x8000 ? demoState.holding[2] - 0x10000 : demoState.holding[2];
  const pressSp = demoState.holding[3];
  const jitter = (amp: number) => Math.round((Math.random() - 0.5) * 2 * amp);

  demoState.watchdog = (demoState.watchdog + 1) & 0xffff;
  demoState.holding[8] = demoState.watchdog;

  if (pumpRunning) {
    const ratio = Math.min(2, speedSp / 1500);
    const supply = Math.max(-200, Math.min(800, tempSp + Math.round(9 - ratio * 2) + jitter(2)));
    demoState.input[0] = supply & 0xffff;
    demoState.input[1] = Math.max(-200, Math.min(900, supply + 54 + jitter(2))) & 0xffff;
    demoState.input[2] = Math.max(10, Math.min(950, Math.round(pressSp * (0.94 + ratio * 0.05)) + jitter(4)));
    demoState.input[3] = Math.max(5, Math.min(480, Math.round(180 * ratio) + jitter(3)));
    demoState.flowTotal = Number((demoState.flowTotal + 0.04 * ratio).toFixed(2));
    writeFloat32ToWords(demoState.holding, 6, demoState.flowTotal);
    demoState.discrete[2] = speedSp > 150 ? 1 : 0;
  } else {
    demoState.input[2] = Math.max(0, Math.round(demoState.input[2] * 0.85));
    demoState.input[3] = 0;
    demoState.discrete[2] = 0;
  }

  demoState.input[4] = 3982 + jitter(6);
  const valvePct = demoState.holding[1] / 1000;
  demoState.input[5] = Math.max(100, Math.min(980, Math.round(720 + valvePct * 40) + jitter(2)));
  demoState.discrete[1] = demoState.input[2] > 650 ? 1 : 0;
  demoState.input[6] =
    (pumpRunning ? 0b0000_0001 : 0) |
    (demoState.coils[2] ? 0b0000_0100 : 0) |
    (demoState.discrete[0] ? 0b0000_1000 : 0) |
    (demoState.discrete[1] ? 0b0001_0000 : 0) |
    0b0010_0101_0000_0000;
}

function nextDemoTxId(): number {
  const id = demoState.txCounter;
  demoState.txCounter = (demoState.txCounter + 1) & 0xffff;
  if (demoState.txCounter === 0) demoState.txCounter = 1;
  return id;
}

function runDemoRead(unitId: number, fc: number, address: number, quantity: number) {
  tickDemoPhysics();
  const txId = nextDemoTxId();
  const pduTx = Buffer.alloc(5);
  pduTx.writeUInt8(fc, 0);
  pduTx.writeUInt16BE(address, 1);
  pduTx.writeUInt16BE(quantity, 3);
  const txFrame = buildMbapRequest(txId, unitId, pduTx);

  if (address + quantity > 256) {
    const pduErr = Buffer.from([fc | 0x80, 0x02]);
    return {
      ok: false,
      error: modbusExceptionText(0x02),
      values: [] as number[],
      txHex: toHex(txFrame),
      rxHex: toHex(buildMbapRequest(txId, unitId, pduErr)),
      latencyMs: 1,
    };
  }

  let values: number[] = [];
  let pduRx: Buffer;

  if (fc === 1 || fc === 2) {
    const src = fc === 1 ? demoState.coils : demoState.discrete;
    values = Array.from(src.slice(address, address + quantity));
    const byteCount = Math.ceil(quantity / 8);
    pduRx = Buffer.alloc(2 + byteCount);
    pduRx.writeUInt8(fc, 0);
    pduRx.writeUInt8(byteCount, 1);
    for (let i = 0; i < quantity; i++) {
      if (values[i]) pduRx[2 + Math.floor(i / 8)] |= 1 << (i % 8);
    }
  } else {
    const src = fc === 3 ? demoState.holding : demoState.input;
    values = Array.from(src.slice(address, address + quantity));
    const byteCount = quantity * 2;
    pduRx = Buffer.alloc(2 + byteCount);
    pduRx.writeUInt8(fc, 0);
    pduRx.writeUInt8(byteCount, 1);
    values.forEach((v, idx) => pduRx.writeUInt16BE(v & 0xffff, 2 + idx * 2));
  }

  const rxFrame = buildMbapRequest(txId, unitId, pduRx);
  return {
    ok: true,
    values,
    txHex: toHex(txFrame),
    rxHex: toHex(rxFrame),
    latencyMs: 1,
  };
}

function runDemoWrite(unitId: number, fc: number, address: number, values: number[]) {
  const txId = nextDemoTxId();
  let pduTx: Buffer;
  let pduRx: Buffer;

  if (address + values.length > 256) {
    const errPdu = Buffer.from([fc | 0x80, 0x02]);
    return {
      ok: false,
      error: modbusExceptionText(0x02),
      txHex: toHex(buildMbapRequest(txId, unitId, Buffer.from([fc, (address >> 8) & 0xff, address & 0xff]))),
      rxHex: toHex(buildMbapRequest(txId, unitId, errPdu)),
      latencyMs: 1,
    };
  }

  if (fc === 5) {
    const on = Boolean(values[0]);
    demoState.coils[address] = on ? 1 : 0;
    pduTx = Buffer.alloc(5);
    pduTx.writeUInt8(5, 0);
    pduTx.writeUInt16BE(address, 1);
    pduTx.writeUInt16BE(on ? 0xff00 : 0x0000, 3);
    pduRx = Buffer.from(pduTx);
  } else if (fc === 6) {
    const val = values[0] & 0xffff;
    demoState.holding[address] = val;
    pduTx = Buffer.alloc(5);
    pduTx.writeUInt8(6, 0);
    pduTx.writeUInt16BE(address, 1);
    pduTx.writeUInt16BE(val, 3);
    pduRx = Buffer.from(pduTx);
  } else if (fc === 15) {
    const byteCount = Math.ceil(values.length / 8);
    pduTx = Buffer.alloc(6 + byteCount);
    pduTx.writeUInt8(15, 0);
    pduTx.writeUInt16BE(address, 1);
    pduTx.writeUInt16BE(values.length, 3);
    pduTx.writeUInt8(byteCount, 5);
    values.forEach((v, idx) => {
      const bit = v ? 1 : 0;
      demoState.coils[address + idx] = bit;
      if (bit) pduTx[6 + Math.floor(idx / 8)] |= 1 << (idx % 8);
    });
    pduRx = Buffer.alloc(5);
    pduRx.writeUInt8(15, 0);
    pduRx.writeUInt16BE(address, 1);
    pduRx.writeUInt16BE(values.length, 3);
  } else {
    const byteCount = values.length * 2;
    pduTx = Buffer.alloc(6 + byteCount);
    pduTx.writeUInt8(16, 0);
    pduTx.writeUInt16BE(address, 1);
    pduTx.writeUInt16BE(values.length, 3);
    pduTx.writeUInt8(byteCount, 5);
    values.forEach((v, idx) => {
      demoState.holding[address + idx] = v & 0xffff;
      pduTx.writeUInt16BE(v & 0xffff, 6 + idx * 2);
    });
    pduRx = Buffer.alloc(5);
    pduRx.writeUInt8(16, 0);
    pduRx.writeUInt16BE(address, 1);
    pduRx.writeUInt16BE(values.length, 3);
  }

  return {
    ok: true,
    txHex: toHex(buildMbapRequest(txId, unitId, pduTx)),
    rxHex: toHex(buildMbapRequest(txId, unitId, pduRx)),
    latencyMs: 1,
  };
}

// ---------- REST API Routes ----------
app.get('/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

app.get('/api/modbus/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    uptimeSec: Math.round(process.uptime()),
    stats: serverStats,
    connections: Array.from(connectionPool.values()).map((c) => c.getStats()),
    pollSessions: Array.from(pollingSessions.values()).map((s) => s.getSummary()),
  });
});

app.get('/api/modbus/logs', (req: Request, res: Response) => {
  const limitRaw = Number(req.query.limit ?? 100);
  const limit = Number.isFinite(limitRaw) ? Math.min(400, Math.max(1, Math.round(limitRaw))) : 100;
  const level = typeof req.query.level === 'string' ? req.query.level.toUpperCase() : '';
  const filtered = level ? serverLogs.filter((l) => l.level === level) : serverLogs;
  res.json({ ok: true, count: filtered.length, logs: filtered.slice(0, limit) });
});

app.delete('/api/modbus/logs', (_req: Request, res: Response) => {
  serverLogs.length = 0;
  res.json({ ok: true });
});

app.post('/api/modbus/connect', async (req: Request, res: Response) => {
  serverStats.totalRequests++;
  const requestId = makeRequestId();
  const target = validateTarget(req.body?.host, req.body?.port, req.body?.unitId, req.body?.timeoutMs);
  if ('error' in target) {
    res.status(400).json({ ok: false, requestId, error: target.error });
    return;
  }

  if (target.isDemo) {
    logEvent({
      level: 'INFO',
      event: 'demo.connect',
      requestId,
      target: target.host,
      unitId: target.unitId,
      message: 'Connected to built-in Demo PLC simulator',
    });
    res.json({
      ok: true,
      requestId,
      mode: 'demo',
      host: target.host,
      port: target.port,
      unitId: target.unitId,
      latencyMs: 0,
      deviceLabel: 'Moxa MGate MB3180 (Simulated)',
    });
    return;
  }

  try {
    const client = getClient(target.host, target.port);
    if (req.body?.idleCloseMs !== undefined) {
      client.setIdleCloseMs(Number(req.body.idleCloseMs));
    }
    const latencyMs = await client.ensureConnected(target.timeoutMs, requestId);
    res.json({
      ok: true,
      requestId,
      mode: 'tcp',
      host: target.host,
      port: target.port,
      unitId: target.unitId,
      latencyMs,
      deviceLabel: `${target.host}:${target.port}`,
    });
  } catch (err) {
    serverStats.totalErrors++;
    const message = err instanceof Error ? err.message : 'Unable to establish TCP connection.';
    logEvent({
      level: 'ERROR',
      event: 'tcp.connect_failed',
      requestId,
      target: `${target.host}:${target.port}`,
      unitId: target.unitId,
      message,
    });
    res.json({
      ok: false,
      requestId,
      mode: 'tcp',
      host: target.host,
      port: target.port,
      unitId: target.unitId,
      latencyMs: 0,
      error: message,
      hint: formatConnectionHint(target.host),
    });
  }
});

app.post('/api/modbus/disconnect', (req: Request, res: Response) => {
  const requestId = makeRequestId();
  const host = typeof req.body?.host === 'string' ? req.body.host.trim() : '';
  const port = Number(req.body?.port ?? 5020);

  if (isDemoHost(host)) {
    logEvent({
      level: 'INFO',
      event: 'demo.disconnect',
      requestId,
      target: host,
      message: 'Disconnected from Demo PLC session',
    });
    res.json({ ok: true, requestId, closed: true });
    return;
  }

  const closed = host && Number.isInteger(port) ? disconnectClient(host, port) : false;
  logEvent({
    level: 'INFO',
    event: 'tcp.disconnect',
    requestId,
    target: `${host}:${port}`,
    message: closed ? 'Closed persistent TCP socket cleanly' : 'No open TCP socket for target',
  });
  res.json({ ok: true, requestId, closed });
});

app.post('/api/modbus/read', async (req: Request, res: Response) => {
  serverStats.totalRequests++;
  const requestId = makeRequestId();
  const target = validateTarget(req.body?.host, req.body?.port, req.body?.unitId, req.body?.timeoutMs);
  if ('error' in target) {
    res.status(400).json({ ok: false, requestId, error: target.error });
    return;
  }

  const fc = Number(req.body?.fc ?? 3);
  const address = Number(req.body?.address ?? 0);
  const quantity = Number(req.body?.quantity ?? 1);

  if (![1, 2, 3, 4].includes(fc)) {
    res.status(400).json({ ok: false, requestId, error: 'Read function code must be FC01, FC02, FC03, or FC04.' });
    return;
  }
  if (!Number.isInteger(address) || address < 0 || address > 65535) {
    res.status(400).json({ ok: false, requestId, error: 'Start address must be between 0 and 65535.' });
    return;
  }
  const maxQty = fc === 1 || fc === 2 ? 2000 : 125;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > maxQty) {
    res.status(400).json({ ok: false, requestId, error: `Quantity must be between 1 and ${maxQty}.` });
    return;
  }
  if (address + quantity > 65536) {
    res.status(400).json({ ok: false, requestId, error: 'Address + quantity exceeds Modbus 16-bit range (65535).' });
    return;
  }

  if (target.isDemo) {
    const result = runDemoRead(target.unitId, fc, address, quantity);
    if (!result.ok) serverStats.totalErrors++;
    res.json({
      ...result,
      requestId,
      mode: 'demo',
      unitId: target.unitId,
      fc,
      address,
      quantity,
      attempts: 1,
      timestamp: Date.now(),
    });
    return;
  }

  const targetKey = `${target.host}:${target.port}`;
  try {
    const pdu = Buffer.alloc(5);
    pdu.writeUInt8(fc, 0);
    pdu.writeUInt16BE(address, 1);
    pdu.writeUInt16BE(quantity, 3);

    const rawRetries = Number(req.body?.maxRetries);
    const maxRetries = Number.isFinite(rawRetries) ? Math.min(5, Math.max(0, Math.round(rawRetries))) : 1;
    const rawRetryDelay = Number(req.body?.retryDelayMs);
    const retryDelayMs = Number.isFinite(rawRetryDelay) ? Math.min(3000, Math.max(0, Math.round(rawRetryDelay))) : 150;

    const client = getClient(target.host, target.port);
    if (req.body?.idleCloseMs !== undefined) {
      client.setIdleCloseMs(Number(req.body.idleCloseMs));
    }
    const { txFrame, rxFrame, latencyMs, attempts } = await client.execute(
      target.unitId,
      pdu,
      target.timeoutMs,
      requestId,
      true,
      maxRetries,
      retryDelayMs
    );
    const parsed = parseReadResponse(fc, quantity, rxFrame);
    const txHex = toHex(txFrame);
    const rxHex = toHex(rxFrame);

    if (!parsed.ok) {
      serverStats.totalErrors++;
      logEvent({
        level: 'WARN',
        event: 'modbus.read_exception',
        requestId,
        target: targetKey,
        unitId: target.unitId,
        fc,
        address,
        quantity,
        latencyMs,
        attempt: attempts,
        txHex,
        rxHex,
        message: parsed.error ?? 'Modbus read exception',
      });
    } else {
      logEvent({
        level: 'INFO',
        event: 'modbus.read_ok',
        requestId,
        target: targetKey,
        unitId: target.unitId,
        fc,
        address,
        quantity,
        latencyMs,
        attempt: attempts,
        message: `Read ${parsed.values.length} values`,
      });
    }

    res.json({
      ok: parsed.ok,
      requestId,
      mode: 'tcp',
      unitId: target.unitId,
      fc,
      address,
      quantity,
      values: parsed.values,
      error: parsed.error,
      txHex,
      rxHex,
      latencyMs,
      attempts,
      timestamp: Date.now(),
    });
  } catch (err) {
    serverStats.totalErrors++;
    const message = err instanceof Error ? err.message : 'Modbus TCP read failed.';
    logEvent({
      level: 'ERROR',
      event: 'modbus.read_failed',
      requestId,
      target: targetKey,
      unitId: target.unitId,
      fc,
      address,
      quantity,
      message,
    });
    res.json({
      ok: false,
      requestId,
      mode: 'tcp',
      unitId: target.unitId,
      fc,
      address,
      quantity,
      values: [],
      txHex: '',
      rxHex: '',
      latencyMs: target.timeoutMs,
      error: message,
      hint: formatConnectionHint(target.host),
      timestamp: Date.now(),
    });
  }
});

app.post('/api/modbus/write', async (req: Request, res: Response) => {
  serverStats.totalRequests++;
  const requestId = makeRequestId();
  const target = validateTarget(req.body?.host, req.body?.port, req.body?.unitId, req.body?.timeoutMs);
  if ('error' in target) {
    res.status(400).json({ ok: false, requestId, error: target.error });
    return;
  }

  const fc = Number(req.body?.fc ?? 6);
  const address = Number(req.body?.address ?? 0);
  const rawValues = Array.isArray(req.body?.values) ? req.body.values : [req.body?.value];

  if (![5, 6, 15, 16].includes(fc)) {
    res.status(400).json({ ok: false, requestId, error: 'Write function code must be FC05, FC06, FC15, or FC16.' });
    return;
  }
  if (!Number.isInteger(address) || address < 0 || address > 65535) {
    res.status(400).json({ ok: false, requestId, error: 'Register address must be between 0 and 65535.' });
    return;
  }

  const maxWrite = fc === 15 ? 1968 : fc === 16 ? 123 : 1;
  if (rawValues.length === 0 || rawValues.length > maxWrite) {
    res.status(400).json({
      ok: false,
      requestId,
      error: `Provide 1 to ${maxWrite} valid values for FC${fc}.`,
    });
    return;
  }
  if (address + rawValues.length > 65536) {
    res.status(400).json({ ok: false, requestId, error: 'Address + write quantity exceeds Modbus 16-bit range (65535).' });
    return;
  }
  const values: number[] = rawValues.map((v: unknown) => {
    if (typeof v === 'boolean') return v ? 1 : 0;
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n) : NaN;
  });
  if (values.some((v) => !Number.isFinite(v))) {
    res.status(400).json({
      ok: false,
      requestId,
      error: `All values for FC${fc} must be valid numbers.`,
    });
    return;
  }
  if ((fc === 5 || fc === 15) && values.some((v) => v !== 0 && v !== 1)) {
    res.status(400).json({ ok: false, requestId, error: 'Coil values must be 0, 1, or boolean.' });
    return;
  }
  if ((fc === 6 || fc === 16) && values.some((v) => v < 0 || v > 65535)) {
    res.status(400).json({ ok: false, requestId, error: 'Register word values must be between 0 and 65535.' });
    return;
  }

  if (target.isDemo) {
    const result = runDemoWrite(target.unitId, fc, address, values);
    if (!result.ok) serverStats.totalErrors++;
    logEvent({
      level: result.ok ? 'INFO' : 'WARN',
      event: result.ok ? 'demo.write_ok' : 'demo.write_err',
      requestId,
      target: target.host,
      unitId: target.unitId,
      fc,
      address,
      quantity: values.length,
      message: result.ok ? `Demo wrote ${values.join(',')}` : result.error ?? 'Write error',
    });
    res.json({
      ...result,
      requestId,
      mode: 'demo',
      unitId: target.unitId,
      fc,
      address,
      values,
      timestamp: Date.now(),
    });
    return;
  }

  const targetKey = `${target.host}:${target.port}`;
  try {
    let pdu: Buffer;
    if (fc === 5) {
      pdu = Buffer.alloc(5);
      pdu.writeUInt8(5, 0);
      pdu.writeUInt16BE(address, 1);
      pdu.writeUInt16BE(values[0] ? 0xff00 : 0x0000, 3);
    } else if (fc === 6) {
      pdu = Buffer.alloc(5);
      pdu.writeUInt8(6, 0);
      pdu.writeUInt16BE(address, 1);
      pdu.writeUInt16BE(values[0] & 0xffff, 3);
    } else if (fc === 15) {
      const byteCount = Math.ceil(values.length / 8);
      pdu = Buffer.alloc(6 + byteCount);
      pdu.writeUInt8(15, 0);
      pdu.writeUInt16BE(address, 1);
      pdu.writeUInt16BE(values.length, 3);
      pdu.writeUInt8(byteCount, 5);
      values.forEach((v, idx) => {
        if (v) pdu[6 + Math.floor(idx / 8)] |= 1 << (idx % 8);
      });
    } else {
      const byteCount = values.length * 2;
      pdu = Buffer.alloc(6 + byteCount);
      pdu.writeUInt8(16, 0);
      pdu.writeUInt16BE(address, 1);
      pdu.writeUInt16BE(values.length, 3);
      pdu.writeUInt8(byteCount, 5);
      values.forEach((v, idx) => pdu.writeUInt16BE(v & 0xffff, 6 + idx * 2));
    }

    const client = getClient(target.host, target.port);
    if (req.body?.idleCloseMs !== undefined) {
      client.setIdleCloseMs(Number(req.body.idleCloseMs));
    }
    // retryable=false: NEVER silently retry non-idempotent PLC writes
    const { txFrame, rxFrame, latencyMs } = await client.execute(
      target.unitId,
      pdu,
      target.timeoutMs,
      requestId,
      false,
      0,
      0
    );
    const verified = parseWriteResponse(fc, address, values, rxFrame);
    const txHex = toHex(txFrame);
    const rxHex = toHex(rxFrame);

    if (!verified.ok) {
      serverStats.totalErrors++;
      logEvent({
        level: 'WARN',
        event: 'modbus.write_exception',
        requestId,
        target: targetKey,
        unitId: target.unitId,
        fc,
        address,
        quantity: values.length,
        latencyMs,
        txHex,
        rxHex,
        message: verified.error ?? 'Write verification failed',
      });
    } else {
      logEvent({
        level: 'INFO',
        event: 'modbus.write_ok',
        requestId,
        target: targetKey,
        unitId: target.unitId,
        fc,
        address,
        quantity: values.length,
        latencyMs,
        txHex,
        rxHex,
        message: `Verified write [${values.join(', ')}]`,
      });
    }

    res.json({
      ok: verified.ok,
      requestId,
      mode: 'tcp',
      unitId: target.unitId,
      fc,
      address,
      values,
      error: verified.error,
      txHex,
      rxHex,
      latencyMs,
      timestamp: Date.now(),
    });
  } catch (err) {
    serverStats.totalErrors++;
    const message = err instanceof Error ? err.message : 'Modbus TCP write failed.';
    logEvent({
      level: 'ERROR',
      event: 'modbus.write_failed',
      requestId,
      target: targetKey,
      unitId: target.unitId,
      fc,
      address,
      quantity: values.length,
      message,
    });
    res.json({
      ok: false,
      requestId,
      mode: 'tcp',
      unitId: target.unitId,
      fc,
      address,
      values,
      txHex: '',
      rxHex: '',
      latencyMs: target.timeoutMs,
      error: message,
      hint: formatConnectionHint(target.host),
      timestamp: Date.now(),
    });
  }
});

app.post('/api/modbus/demo/reset', (_req: Request, res: Response) => {
  demoState.flowTotal = 140.5;
  demoState.watchdog = 2048;
  initDemoState();
  logEvent({
    level: 'INFO',
    event: 'demo.reset',
    target: 'demo://moxa-mb3180',
    message: 'Reset Demo PLC registers to initial state',
  });
  res.json({ ok: true });
});

// ---------- AI Datasheet Register Map Lookup ----------
const VALID_TABLES = new Set(['holding', 'input', 'coil', 'discrete']);
const VALID_FORMATS = new Set(['UINT16', 'INT16', 'FLOAT32', 'UINT32', 'HEX', 'BIN']);

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function parseJsonPayload(rawText: string): { summary?: string; registers?: unknown[] } | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(unfenced) as { summary?: string; registers?: unknown[] };
  } catch {
    const firstBrace = unfenced.indexOf('{');
    const lastBrace = unfenced.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(unfenced.slice(firstBrace, lastBrace + 1)) as {
          summary?: string;
          registers?: unknown[];
        };
      } catch {
        return null;
      }
    }
    return null;
  }
}

app.post('/api/modbus/ai-lookup', async (req: Request, res: Response) => {
  const requestId = makeRequestId();
  const rawModelQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  const rawNotes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

  if (rawModelQuery.length < 2 || rawModelQuery.length > 160) {
    res.status(400).json({
      ok: false,
      requestId,
      error: 'Enter a device or PLC model name (2–160 characters).',
    });
    return;
  }
  if (rawNotes.length > 300) {
    res.status(400).json({
      ok: false,
      requestId,
      error: 'Notes must be 300 characters or fewer.',
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      ok: false,
      requestId,
      error: 'AI datasheet lookup is unavailable because GEMINI_API_KEY is not configured on the server.',
    });
    return;
  }

  const startMs = Date.now();
  try {
    const prompt = [
      `Look up the official Modbus TCP / RTU register map documentation for the industrial device: "${rawModelQuery}".`,
      rawNotes ? `Focus on: "${rawNotes}".` : '',
      'Return ONLY verified registers documented in public datasheets/manuals using 0-based protocol offset addresses (e.g. holding register 40001 -> address 0, input register 30001 -> address 0).',
      'If exact offsets are uncertain or depend on custom PLC user mapping (like Siemens S7 DB blocks), explain that clearly in summary and leave registers empty rather than guessing.',
      'Return a JSON object with keys:',
      '- summary: short factual string explaining the device Modbus map and any byte-order/base-offset note.',
      '- registers: array of up to 20 objects, each with: table ("holding"|"input"|"coil"|"discrete"), address (integer 0-65535), name (short tag), format ("UINT16"|"INT16"|"FLOAT32"|"UINT32"|"HEX"|"BIN"), scale (number, default 1), unit (string, optional), description (string).',
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await getGenAiClient().interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are an industrial automation engineer. Never fabricate Modbus register addresses. Use Google Search results to verify real manuals and return strictly valid JSON matching the requested schema.',
      input: prompt,
      tools: [{ type: 'google_search' }],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            registers: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  table: { type: 'string', enum: ['holding', 'input', 'coil', 'discrete'] },
                  address: { type: 'integer' },
                  name: { type: 'string' },
                  format: {
                    type: 'string',
                    enum: ['UINT16', 'INT16', 'FLOAT32', 'UINT32', 'HEX', 'BIN'],
                  },
                  scale: { type: 'number' },
                  unit: { type: 'string' },
                  description: { type: 'string' },
                },
                required: ['table', 'address', 'name', 'format'],
              },
            },
          },
          required: ['summary', 'registers'],
        },
      },
      store: false,
    });

    const parsed = parseJsonPayload(interaction.output_text ?? '');
    if (!parsed) {
      logEvent({
        level: 'WARN',
        event: 'ai.lookup.parse_error',
        requestId,
        latencyMs: Date.now() - startMs,
        message: `Unparseable AI lookup output for "${rawModelQuery}"`,
      });
      res.status(502).json({
        ok: false,
        requestId,
        error: 'Could not parse structured register data from the lookup response.',
      });
      return;
    }

    const rawList = Array.isArray(parsed.registers) ? parsed.registers : [];
    const seen = new Set<string>();
    const registers = rawList
      .slice(0, 20)
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const r = item as Record<string, unknown>;
        const table = typeof r.table === 'string' && VALID_TABLES.has(r.table) ? r.table : null;
        const address = Number(r.address);
        if (!table || !Number.isInteger(address) || address < 0 || address > 65535) return null;
        const dedupeKey = `${table}:${address}`;
        if (seen.has(dedupeKey)) return null;
        seen.add(dedupeKey);

        const rawName = typeof r.name === 'string' ? r.name.trim().slice(0, 64) : '';
        const rawFormat =
          typeof r.format === 'string' && VALID_FORMATS.has(r.format) ? r.format : 'UINT16';
        const isBit = table === 'coil' || table === 'discrete';
        const rawScale = Number(r.scale);
        const scale = !isBit && Number.isFinite(rawScale) && rawScale !== 0 ? rawScale : 1;
        const unit = !isBit && typeof r.unit === 'string' ? r.unit.trim().slice(0, 20) : undefined;
        const description =
          typeof r.description === 'string' ? r.description.trim().slice(0, 200) : '';

        return {
          table,
          address,
          name: rawName || `${table.toUpperCase()}_${address}`,
          format: isBit ? 'BIN' : rawFormat,
          scale,
          unit: unit || undefined,
          description,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    // Extract grounded web citation sources safely
    const sourcesByUrl = new Map<string, { url: string; title: string }>();
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url && isSafeHttpUrl(ann.url)) {
                sourcesByUrl.set(ann.url, {
                  url: ann.url,
                  title: (ann.title || ann.url).slice(0, 100),
                });
              }
            }
          }
        }
      }
    }

    const latencyMs = Date.now() - startMs;
    logEvent({
      level: 'INFO',
      event: 'ai.lookup.ok',
      requestId,
      latencyMs,
      message: `Found ${registers.length} datasheet registers for "${rawModelQuery}"`,
    });

    res.json({
      ok: true,
      requestId,
      latencyMs,
      query: rawModelQuery,
      summary: typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 800) : '',
      registers,
      sources: Array.from(sourcesByUrl.values()).slice(0, 8),
    });
  } catch (err) {
    const latencyMs = Date.now() - startMs;
    const message = err instanceof Error ? err.message : 'AI datasheet lookup failed.';
    logEvent({
      level: 'ERROR',
      event: 'ai.lookup.error',
      requestId,
      latencyMs,
      message,
    });
    res.status(502).json({
      ok: false,
      requestId,
      latencyMs,
      error: message,
    });
  }
});

// ---------- Server-Side Continuous Polling Engine + SSE Streaming ----------
interface ServerPollChunk {
  fc: 1 | 2 | 3 | 4;
  address: number;
  quantity: number;
}

interface BufferedSamplePoint {
  ts: number;
  raw: number;
  wordHigh?: number;
}

interface StreamEnvelope {
  seq: number;
  event: 'sample' | 'poll_error';
  data: Record<string, unknown>;
}

const MAX_POLL_CHUNKS = 100;
const MAX_SAMPLES_PER_POINT = 120;
const MAX_STREAM_EVENTS = 200;
const MAX_BUFFER_KEYS = 2000;
const ORPHAN_POLL_TIMEOUT_MS = 10 * 60 * 1000; // Stop only if 0 UI clients stay connected for 10 min
const SSE_HEARTBEAT_MS = 15_000;

function fcToTableName(fc: 1 | 2 | 3 | 4): 'coil' | 'discrete' | 'holding' | 'input' {
  switch (fc) {
    case 1:
      return 'coil';
    case 2:
      return 'discrete';
    case 3:
      return 'holding';
    case 4:
      return 'input';
  }
}

function validatePollChunks(rawChunks: unknown): { ok: true; chunks: ServerPollChunk[] } | { ok: false; error: string } {
  if (!Array.isArray(rawChunks) || rawChunks.length === 0) {
    return { ok: false, error: 'At least one poll chunk is required.' };
  }
  if (rawChunks.length > MAX_POLL_CHUNKS) {
    return { ok: false, error: `Maximum ${MAX_POLL_CHUNKS} poll chunks supported per session.` };
  }
  const chunks: ServerPollChunk[] = [];
  for (let i = 0; i < rawChunks.length; i++) {
    const c = rawChunks[i] as Record<string, unknown> | null;
    if (!c || typeof c !== 'object') {
      return { ok: false, error: `Chunk #${i + 1} must be an object.` };
    }
    const fc = Number(c.fc);
    const address = Number(c.address);
    const quantity = Number(c.quantity);
    if (![1, 2, 3, 4].includes(fc)) {
      return { ok: false, error: `Chunk #${i + 1}: fc must be 1, 2, 3, or 4.` };
    }
    if (!Number.isInteger(address) || address < 0 || address > 65535) {
      return { ok: false, error: `Chunk #${i + 1}: address must be 0..65535.` };
    }
    const maxQty = fc === 1 || fc === 2 ? 2000 : 125;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > maxQty) {
      return { ok: false, error: `Chunk #${i + 1}: quantity must be 1..${maxQty}.` };
    }
    if (address + quantity > 65536) {
      return { ok: false, error: `Chunk #${i + 1}: address + quantity exceeds 65535.` };
    }
    chunks.push({ fc: fc as 1 | 2 | 3 | 4, address, quantity });
  }
  return { ok: true, chunks };
}

class PollingSession {
  readonly sessionId: string;
  readonly host: string;
  readonly port: number;
  readonly unitId: number;
  readonly isDemo: boolean;
  timeoutMs: number;
  intervalMs: number;
  maxRetries: number;
  retryDelayMs: number;
  idleCloseMs: number;
  chunks: ServerPollChunk[];

  private running = false;
  private runToken = 0;
  private timer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private seq = 0;
  private pollCount = 0;
  private lastLatencyMs: number | null = null;
  private lastError: string | null = null;
  private lastPollAt: number | null = null;
  private lastClientAt = Date.now();
  private subscribers = new Set<Response>();
  private eventLog: StreamEnvelope[] = [];
  private sampleBuffers = new Map<string, BufferedSamplePoint[]>();

  constructor(opts: {
    sessionId: string;
    host: string;
    port: number;
    unitId: number;
    isDemo: boolean;
    timeoutMs: number;
    intervalMs: number;
    maxRetries: number;
    retryDelayMs: number;
    idleCloseMs: number;
    chunks: ServerPollChunk[];
  }) {
    this.sessionId = opts.sessionId;
    this.host = opts.host;
    this.port = opts.port;
    this.unitId = opts.unitId;
    this.isDemo = opts.isDemo;
    this.timeoutMs = opts.timeoutMs;
    this.intervalMs = opts.intervalMs;
    this.maxRetries = opts.maxRetries;
    this.retryDelayMs = opts.retryDelayMs;
    this.idleCloseMs = opts.idleCloseMs;
    this.chunks = opts.chunks;
  }

  getSummary() {
    return {
      sessionId: this.sessionId,
      target: this.isDemo ? this.host : `${this.host}:${this.port}`,
      unitId: this.unitId,
      running: this.running,
      intervalMs: this.intervalMs,
      chunksCount: this.chunks.length,
      pollCount: this.pollCount,
      subscribers: this.subscribers.size,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      lastPollAt: this.lastPollAt,
      seq: this.seq,
    };
  }

  updateConfig(opts: {
    timeoutMs: number;
    intervalMs: number;
    maxRetries: number;
    retryDelayMs: number;
    idleCloseMs: number;
    chunks: ServerPollChunk[];
  }) {
    const prevInterval = this.intervalMs;
    this.timeoutMs = opts.timeoutMs;
    this.intervalMs = opts.intervalMs;
    this.maxRetries = opts.maxRetries;
    this.retryDelayMs = opts.retryDelayMs;
    this.idleCloseMs = opts.idleCloseMs;
    this.chunks = opts.chunks;
    this.lastClientAt = Date.now();
    if (this.running && this.timer && opts.intervalMs !== prevInterval) {
      clearTimeout(this.timer);
      this.timer = null;
      const token = this.runToken;
      this.scheduleNext(token, 0);
    }
  }

  updateChunks(chunks: ServerPollChunk[]) {
    this.chunks = chunks;
    this.lastClientAt = Date.now();
  }

  private writeSse(res: Response, event: string, data: unknown, id?: number) {
    try {
      const idLine = id !== undefined ? `id: ${id}\n` : '';
      res.write(`${idLine}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      this.subscribers.delete(res);
    }
  }

  private broadcast(event: string, data: unknown, id?: number) {
    for (const res of Array.from(this.subscribers)) {
      if (res.writableEnded || res.destroyed) {
        this.subscribers.delete(res);
        continue;
      }
      this.writeSse(res, event, data, id);
    }
  }

  private startHeartbeat() {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      for (const res of Array.from(this.subscribers)) {
        if (res.writableEnded || res.destroyed) {
          this.subscribers.delete(res);
          continue;
        }
        try {
          res.write(': ping\n\n');
        } catch {
          this.subscribers.delete(res);
        }
      }
    }, SSE_HEARTBEAT_MS);
    this.heartbeatTimer.unref();
  }

  private stopHeartbeatIfEmpty() {
    if (this.subscribers.size === 0 && this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  buildSnapshot() {
    const buffers: Record<string, BufferedSamplePoint[]> = {};
    for (const [k, pts] of this.sampleBuffers.entries()) {
      buffers[k] = pts;
    }
    return {
      sessionId: this.sessionId,
      running: this.running,
      seq: this.seq,
      intervalMs: this.intervalMs,
      pollCount: this.pollCount,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      lastPollAt: this.lastPollAt,
      buffers,
    };
  }

  subscribe(res: Response, sinceSeq: number) {
    this.subscribers.add(res);
    this.lastClientAt = Date.now();
    this.startHeartbeat();

    const oldestSeq = this.eventLog.length > 0 ? this.eventLog[0].seq : this.seq + 1;
    // Replay missed deltas if cursor is within ring buffer; otherwise send full snapshot
    if (sinceSeq > 0 && sinceSeq >= oldestSeq - 1 && sinceSeq <= this.seq) {
      const missed = this.eventLog.filter((env) => env.seq > sinceSeq);
      for (const env of missed) {
        this.writeSse(res, env.event, env.data, env.seq);
      }
      if (!this.running) {
        this.writeSse(res, 'stopped', { sessionId: this.sessionId, reason: 'stopped' });
      }
    } else {
      this.writeSse(res, 'snapshot', this.buildSnapshot(), this.seq);
      if (!this.running) {
        this.writeSse(res, 'stopped', { sessionId: this.sessionId, reason: 'stopped' });
      }
    }
  }

  unsubscribe(res: Response) {
    this.subscribers.delete(res);
    this.lastClientAt = Date.now();
    this.stopHeartbeatIfEmpty();
  }

  private pushEvent(event: 'sample' | 'poll_error', payload: Record<string, unknown>) {
    this.seq += 1;
    const data = { ...payload, seq: this.seq };
    this.eventLog.push({ seq: this.seq, event, data });
    if (this.eventLog.length > MAX_STREAM_EVENTS) {
      this.eventLog.splice(0, this.eventLog.length - MAX_STREAM_EVENTS);
    }
    this.broadcast(event, data, this.seq);
  }

  private recordSampleBuffer(fc: 1 | 2 | 3 | 4, address: number, values: number[], ts: number) {
    const table = fcToTableName(fc);
    const isBit = table === 'coil' || table === 'discrete';
    for (let idx = 0; idx < values.length; idx++) {
      const addr = address + idx;
      const key = `${table}:${addr}`;
      if (!this.sampleBuffers.has(key) && this.sampleBuffers.size >= MAX_BUFFER_KEYS) {
        continue;
      }
      const raw = isBit ? (values[idx] ? 1 : 0) : values[idx];
      const wordHigh = !isBit && idx + 1 < values.length ? values[idx + 1] : undefined;
      let list = this.sampleBuffers.get(key);
      if (!list) {
        list = [];
        this.sampleBuffers.set(key, list);
      }
      list.push({ ts, raw, wordHigh });
      if (list.length > MAX_SAMPLES_PER_POINT) {
        list.splice(0, list.length - MAX_SAMPLES_PER_POINT);
      }
    }
  }

  start() {
    if (this.running) {
      // Already running — live config updated cleanly without losing buffer or duplicating timers
      return;
    }
    this.running = true;
    this.lastClientAt = Date.now();
    const token = ++this.runToken;
    logEvent({
      level: 'INFO',
      event: 'poll.started',
      target: this.isDemo ? this.host : `${this.host}:${this.port}`,
      unitId: this.unitId,
      message: `Started server-side polling (${this.chunks.length} chunks @ ${this.intervalMs}ms)`,
    });
    void this.runCycle(token);
  }

  stop(reason = 'stopped') {
    if (!this.running && !this.timer) return;
    this.running = false;
    this.runToken += 1;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    logEvent({
      level: 'INFO',
      event: 'poll.stopped',
      target: this.isDemo ? this.host : `${this.host}:${this.port}`,
      unitId: this.unitId,
      message: `Stopped server-side polling (${reason})`,
    });
    this.broadcast('stopped', { sessionId: this.sessionId, reason });
  }

  closeAllSubscribers() {
    for (const res of Array.from(this.subscribers)) {
      try {
        res.end();
      } catch {
        // Ignore already-closed stream
      }
    }
    this.subscribers.clear();
    this.stopHeartbeatIfEmpty();
  }

  private scheduleNext(token: number, elapsedMs: number) {
    if (!this.running || token !== this.runToken) return;
    const waitMs = Math.max(50, this.intervalMs - elapsedMs);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.runCycle(token);
    }, waitMs);
    this.timer.unref();
  }

  private async runCycle(token: number) {
    if (!this.running || token !== this.runToken) return;

    // Orphan guard: stop only if zero UI tabs stayed connected for ORPHAN_POLL_TIMEOUT_MS
    if (this.subscribers.size === 0 && Date.now() - this.lastClientAt > ORPHAN_POLL_TIMEOUT_MS) {
      this.stop('no_clients_timeout');
      return;
    }

    const cycleStart = Date.now();
    const activeChunks = this.chunks.slice();
    let anySuccess = false;

    for (const chunk of activeChunks) {
      if (!this.running || token !== this.runToken) return;
      const requestId = makeRequestId();
      serverStats.totalRequests++;

      if (this.isDemo) {
        const result = runDemoRead(this.unitId, chunk.fc, chunk.address, chunk.quantity);
        const ts = Date.now();
        this.lastPollAt = ts;
        this.lastLatencyMs = result.latencyMs;
        if (result.ok) {
          anySuccess = true;
          this.lastError = null;
          this.recordSampleBuffer(chunk.fc, chunk.address, result.values, ts);
          this.pushEvent('sample', {
            requestId,
            fc: chunk.fc,
            address: chunk.address,
            quantity: chunk.quantity,
            values: result.values,
            txHex: result.txHex,
            rxHex: result.rxHex,
            latencyMs: result.latencyMs,
            attempts: 1,
            timestamp: ts,
          });
        } else {
          serverStats.totalErrors++;
          this.lastError = result.error ?? 'Demo read failed';
          this.pushEvent('poll_error', {
            requestId,
            fc: chunk.fc,
            address: chunk.address,
            quantity: chunk.quantity,
            error: this.lastError,
            txHex: result.txHex,
            rxHex: result.rxHex,
            latencyMs: result.latencyMs,
            timestamp: ts,
          });
        }
        continue;
      }

      try {
        const pdu = Buffer.alloc(5);
        pdu.writeUInt8(chunk.fc, 0);
        pdu.writeUInt16BE(chunk.address, 1);
        pdu.writeUInt16BE(chunk.quantity, 3);

        const client = getClient(this.host, this.port);
        client.setIdleCloseMs(this.idleCloseMs);
        const { txFrame, rxFrame, latencyMs, attempts } = await client.execute(
          this.unitId,
          pdu,
          this.timeoutMs,
          requestId,
          true,
          this.maxRetries,
          this.retryDelayMs
        );
        if (!this.running || token !== this.runToken) return;

        const parsed = parseReadResponse(chunk.fc, chunk.quantity, rxFrame);
        const txHex = toHex(txFrame);
        const rxHex = toHex(rxFrame);
        const ts = Date.now();
        this.lastPollAt = ts;
        this.lastLatencyMs = latencyMs;

        if (parsed.ok) {
          anySuccess = true;
          this.lastError = null;
          this.recordSampleBuffer(chunk.fc, chunk.address, parsed.values, ts);
          this.pushEvent('sample', {
            requestId,
            fc: chunk.fc,
            address: chunk.address,
            quantity: chunk.quantity,
            values: parsed.values,
            txHex,
            rxHex,
            latencyMs,
            attempts,
            timestamp: ts,
          });
        } else {
          serverStats.totalErrors++;
          this.lastError = parsed.error ?? 'Modbus read exception';
          logEvent({
            level: 'WARN',
            event: 'poll.chunk_exception',
            requestId,
            target: `${this.host}:${this.port}`,
            unitId: this.unitId,
            fc: chunk.fc,
            address: chunk.address,
            quantity: chunk.quantity,
            latencyMs,
            attempt: attempts,
            txHex,
            rxHex,
            message: this.lastError,
          });
          this.pushEvent('poll_error', {
            requestId,
            fc: chunk.fc,
            address: chunk.address,
            quantity: chunk.quantity,
            error: this.lastError,
            txHex,
            rxHex,
            latencyMs,
            timestamp: ts,
          });
        }
      } catch (err) {
        if (!this.running || token !== this.runToken) return;
        serverStats.totalErrors++;
        const msg = err instanceof Error ? err.message : 'Modbus TCP poll failed.';
        const ts = Date.now();
        this.lastPollAt = ts;
        this.lastError = msg;
        logEvent({
          level: 'ERROR',
          event: 'poll.chunk_failed',
          requestId,
          target: `${this.host}:${this.port}`,
          unitId: this.unitId,
          fc: chunk.fc,
          address: chunk.address,
          quantity: chunk.quantity,
          message: msg,
        });
        this.pushEvent('poll_error', {
          requestId,
          fc: chunk.fc,
          address: chunk.address,
          quantity: chunk.quantity,
          error: msg,
          txHex: '',
          rxHex: '',
          latencyMs: this.timeoutMs,
          timestamp: ts,
        });
      }
    }

    if (anySuccess) {
      this.pollCount += 1;
    }

    this.scheduleNext(token, Date.now() - cycleStart);
  }
}

const pollingSessions = new Map<string, PollingSession>();

function makePollSessionId(host: string, port: number, unitId: number): string {
  return `${host.toLowerCase()}:${port}:u${unitId}`;
}

app.post('/api/modbus/poll/start', (req: Request, res: Response) => {
  const target = validateTarget(req.body?.host, req.body?.port, req.body?.unitId, req.body?.timeoutMs);
  if ('error' in target) {
    res.status(400).json({ ok: false, error: target.error });
    return;
  }
  const intervalRaw = Number(req.body?.intervalMs ?? 1000);
  if (!Number.isInteger(intervalRaw) || intervalRaw < 250 || intervalRaw > 10_000) {
    res.status(400).json({ ok: false, error: 'Poll interval must be an integer between 250 and 10000 ms.' });
    return;
  }
  const intervalMs = intervalRaw;
  const maxRetriesRaw = Number(req.body?.maxRetries);
  const maxRetries = Number.isFinite(maxRetriesRaw) ? Math.min(5, Math.max(0, Math.round(maxRetriesRaw))) : 1;
  const retryDelayRaw = Number(req.body?.retryDelayMs);
  const retryDelayMs = Number.isFinite(retryDelayRaw) ? Math.min(3000, Math.max(0, Math.round(retryDelayRaw))) : 150;
  const idleCloseRaw = Number(req.body?.idleCloseMs);
  const idleCloseMs = Number.isFinite(idleCloseRaw) ? Math.min(600_000, Math.max(10_000, Math.round(idleCloseRaw))) : IDLE_CLOSE_MS;

  const chunkCheck = validatePollChunks(req.body?.chunks);
  if ('error' in chunkCheck) {
    res.status(400).json({ ok: false, error: chunkCheck.error });
    return;
  }

  const sessionId = makePollSessionId(target.host, target.port, target.unitId);
  let session = pollingSessions.get(sessionId);
  if (session) {
    session.updateConfig({
      timeoutMs: target.timeoutMs,
      intervalMs,
      maxRetries,
      retryDelayMs,
      idleCloseMs,
      chunks: chunkCheck.chunks,
    });
  } else {
    session = new PollingSession({
      sessionId,
      host: target.host,
      port: target.port,
      unitId: target.unitId,
      isDemo: target.isDemo,
      timeoutMs: target.timeoutMs,
      intervalMs,
      maxRetries,
      retryDelayMs,
      idleCloseMs,
      chunks: chunkCheck.chunks,
    });
    pollingSessions.set(sessionId, session);
  }
  session.start();

  const summary = session.getSummary();
  res.json({
    ok: true,
    sessionId: summary.sessionId,
    running: summary.running,
    intervalMs: summary.intervalMs,
    chunksCount: summary.chunksCount,
    pollCount: summary.pollCount,
    seq: summary.seq,
  });
});

app.post('/api/modbus/poll/chunks', (req: Request, res: Response) => {
  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
  const session = pollingSessions.get(sessionId);
  if (!session) {
    res.status(404).json({ ok: false, error: 'Polling session not found.' });
    return;
  }
  const chunkCheck = validatePollChunks(req.body?.chunks);
  if ('error' in chunkCheck) {
    res.status(400).json({ ok: false, error: chunkCheck.error });
    return;
  }
  session.updateChunks(chunkCheck.chunks);
  res.json({ ok: true, sessionId, chunksCount: chunkCheck.chunks.length });
});

app.post('/api/modbus/poll/stop', (req: Request, res: Response) => {
  let sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
  if (!sessionId && typeof req.body?.host === 'string') {
    sessionId = makePollSessionId(
      req.body.host.trim(),
      Number(req.body?.port ?? 5020),
      Number(req.body?.unitId ?? 1)
    );
  }
  const session = pollingSessions.get(sessionId);
  if (!session) {
    res.json({ ok: true, stopped: false });
    return;
  }
  session.stop('client_stop');
  res.json({ ok: true, stopped: true, sessionId });
});

app.get('/api/modbus/poll/status', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    sessions: Array.from(pollingSessions.values()).map((s) => s.getSummary()),
  });
});

app.get('/api/modbus/poll/stream', (req: Request, res: Response) => {
  const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : '';
  const session = pollingSessions.get(sessionId);
  if (!session) {
    res.status(404).json({ ok: false, error: 'Polling session not found.' });
    return;
  }

  const lastEventHeader = req.headers['last-event-id'];
  const headerSeq = typeof lastEventHeader === 'string' ? Number(lastEventHeader) : 0;
  const querySeq = Number(req.query.sinceSeq ?? 0);
  const sinceSeq = Number.isFinite(headerSeq) && headerSeq > 0
    ? headerSeq
    : Number.isFinite(querySeq) && querySeq > 0
      ? querySeq
      : 0;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  session.subscribe(res, sinceSeq);

  req.on('close', () => {
    session.unsubscribe(res);
  });
});

// ---------- Persistent Backend Storage (SQLite + Drizzle ORM) ----------
app.get('/api/storage/bootstrap', (_req: Request, res: Response) => {
  try {
    const state = getBootstrapState();
    res.json({ ok: true, ...state });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to load application state.';
    logEvent({ level: 'ERROR', event: 'storage.bootstrap_failed', message: msg });
    res.status(500).json({ ok: false, error: msg });
  }
});

app.get('/api/storage/settings', (_req: Request, res: Response) => {
  try {
    const state = getSettingsState();
    res.json({ ok: true, ...state });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to read settings.';
    logEvent({ level: 'ERROR', event: 'storage.settings_read_failed', message: msg });
    res.status(500).json({ ok: false, error: msg });
  }
});

app.put('/api/storage/settings', (req: Request, res: Response) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({ ok: false, error: 'Settings payload must be a JSON object.' });
      return;
    }
    const state = updateSettingsState(req.body as Record<string, unknown>);
    logEvent({ level: 'INFO', event: 'storage.settings_updated', message: 'Global settings saved to SQLite' });
    res.json({ ok: true, ...state });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to update settings.';
    logEvent({ level: 'ERROR', event: 'storage.settings_write_failed', message: msg });
    res.status(500).json({ ok: false, error: msg });
  }
});

app.get('/api/storage/profiles', (_req: Request, res: Response) => {
  try {
    res.json({ ok: true, profiles: listProfiles() });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to list profiles.';
    logEvent({ level: 'ERROR', event: 'storage.profiles_read_failed', message: msg });
    res.status(500).json({ ok: false, error: msg });
  }
});

app.put('/api/storage/profiles/:id', (req: Request, res: Response) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({ ok: false, error: 'Profile payload must be a JSON object.' });
      return;
    }
    const profileId = String(req.params.id ?? '');
    const check = validateProfilePayload(profileId, req.body as Record<string, unknown>);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }
    const saved = upsertProfile(check.value);
    logEvent({
      level: 'INFO',
      event: 'storage.profile_saved',
      target: saved.mode === 'demo' ? saved.host : `${saved.host}:${saved.port}`,
      unitId: saved.unitId,
      message: `Saved profile "${saved.name}" to SQLite`,
    });
    res.json({ ok: true, profile: saved });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to save profile.';
    logEvent({ level: 'ERROR', event: 'storage.profile_write_failed', message: msg });
    res.status(500).json({ ok: false, error: msg });
  }
});

app.delete('/api/storage/profiles/:id', (req: Request, res: Response) => {
  try {
    const profileId = String(req.params.id ?? '').trim();
    if (!profileId || !/^[a-zA-Z0-9._:-]+$/.test(profileId)) {
      res.status(400).json({ ok: false, error: 'Invalid profile ID.' });
      return;
    }
    const deleted = deleteProfile(profileId);
    logEvent({
      level: 'INFO',
      event: 'storage.profile_deleted',
      message: `Deleted profile "${profileId}" from SQLite (deleted=${deleted})`,
    });
    res.json({ ok: true, deleted });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to delete profile.';
    logEvent({ level: 'ERROR', event: 'storage.profile_delete_failed', message: msg });
    res.status(500).json({ ok: false, error: msg });
  }
});

app.get('/api/storage/profiles/:id/registers', (req: Request, res: Response) => {
  try {
    const profileId = String(req.params.id ?? '').trim();
    if (!profileId || !/^[a-zA-Z0-9._:-]+$/.test(profileId)) {
      res.status(400).json({ ok: false, error: 'Invalid profile ID.' });
      return;
    }
    res.json({ ok: true, registers: getProfileRegisters(profileId) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to load profile registers.';
    logEvent({ level: 'ERROR', event: 'storage.registers_read_failed', message: msg });
    res.status(500).json({ ok: false, error: msg });
  }
});

app.put('/api/storage/profiles/:id/registers', (req: Request, res: Response) => {
  try {
    const profileId = String(req.params.id ?? '').trim();
    if (!profileId || !/^[a-zA-Z0-9._:-]+$/.test(profileId)) {
      res.status(400).json({ ok: false, error: 'Invalid profile ID.' });
      return;
    }
    const check = validateRegistersPayload(req.body?.registers);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }
    const savedCount = replaceProfileRegisters(profileId, check.value);
    if (savedCount < 0) {
      res.status(404).json({ ok: false, error: 'Profile not found.' });
      return;
    }
    logEvent({
      level: 'INFO',
      event: 'storage.registers_saved',
      message: `Saved ${savedCount} register definition(s) for profile "${profileId}"`,
    });
    res.json({ ok: true, savedCount });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to save profile registers.';
    logEvent({ level: 'ERROR', event: 'storage.registers_write_failed', message: msg });
    res.status(500).json({ ok: false, error: msg });
  }
});

// Graceful shutdown stops all background pollers, releases PLC sockets, and checkpoints SQLite
function shutdown() {
  for (const session of pollingSessions.values()) {
    session.stop('server_shutdown');
    session.closeAllSubscribers();
  }
  pollingSessions.clear();
  for (const [key, client] of connectionPool.entries()) {
    logEvent({ level: 'INFO', event: 'tcp.shutdown', target: key, message: 'Closing socket on server exit' });
    client.close();
  }
  connectionPool.clear();
  logEvent({ level: 'INFO', event: 'storage.shutdown', message: `Closing SQLite database at ${dbFilePath}` });
  closeDb();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// Always return JSON (never HTML) for unknown /api/* routes and Express errors
app.all('/api/*', (req: Request, res: Response) => {
  res.status(404).json({
    ok: false,
    error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
  });
});

app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, next: express.NextFunction) => {
  if (req.path.startsWith('/api/')) {
    const status = err.type === 'entity.parse.failed' ? 400 : err.status && err.status >= 400 ? err.status : 500;
    res.status(status).json({
      ok: false,
      error: err.type === 'entity.parse.failed' ? 'Invalid JSON request body.' : err.message || 'Internal server error.',
    });
    return;
  }
  next(err);
});

// ---------- Vite Dev / Static Prod Server ----------
async function startServer() {
  const port = Number(process.env.PORT ?? 3000);
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    logEvent({
      level: 'INFO',
      event: 'server.started',
      message: `Modbus Studio listening at http://localhost:${port}`,
    });
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
