import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Plus, PlugZap, RefreshCw, Unplug } from 'lucide-react';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type ByteOrder,
  type ConnectionProfile,
  type DataFormat,
  type ModbusConnectResponse,
  type ModbusReadResponse,
  type ModbusWriteResponse,
  type PacketLogEntry,
  type PollChunk,
  type PollErrorEvent,
  type PollSampleEvent,
  type PollSnapshotEvent,
  type PollStartResponse,
  type RegisterItem,
  type RegisterTable,
} from './lib/modbusTypes';
import {
  DEFAULT_SAVED_PROFILES,
  DEMO_PROFILE,
  createDemoRegisters,
} from './lib/demoProfiles';
import {
  TABLE_META,
  formatFunctionCodeLabel,
  formatModbusAddress,
  safeCsvCell,
} from './lib/modbusFormat';
import { fetchJson } from './lib/apiClient';
import {
  deleteProfileFromBackend,
  fetchBootstrapState,
  fetchProfileRegistersFromBackend,
  saveProfileRegistersToBackend,
  saveSettingsToBackend,
  upsertProfileToBackend,
} from './lib/storageApi';
import { Header } from './components/Header';
import { LandingView } from './components/LandingView';
import { RegisterListPanel, type FilterTab } from './components/RegisterListPanel';
import { RegisterInspectorPanel, type InspectorTab } from './components/RegisterInspectorPanel';
import { AddRegisterModal, TargetConfigModal } from './components/Modals';
import { DiscoveryModal } from './components/DiscoveryModal';
import { ImportProfileModal } from './components/ImportProfileModal';
import { SettingsModal } from './components/SettingsModal';
import { ConfirmDialog, type ConfirmDialogState } from './components/ConfirmDialog';
import { Toast, type ToastMessage } from './components/Toast';

function computeRegistersMetaSig(regs: RegisterItem[]): string {
  return JSON.stringify(
    regs.map((r) => [
      r.id,
      r.table,
      r.address,
      r.name,
      r.description ?? '',
      r.unit ?? '',
      r.scale ?? 1,
      r.format,
      r.min ?? null,
      r.max ?? null,
      Boolean(r.autoMapped),
      r.aliases ?? [],
    ])
  );
}

interface ReadChunk {
  table: RegisterTable;
  fc: 1 | 2 | 3 | 4;
  address: number;
  quantity: number;
}

/**
 * Groups all mapped registers in the watch list into contiguous Modbus TCP read chunks
 * respecting protocol PDU limits (125 registers / 2000 coils per request).
 */
function buildReadChunks(registers: RegisterItem[]): ReadChunk[] {
  const tables: RegisterTable[] = ['holding', 'input', 'coil', 'discrete'];
  const chunks: ReadChunk[] = [];

  for (const table of tables) {
    const fc = TABLE_META[table].readFc;
    const isBit = table === 'coil' || table === 'discrete';
    const maxQty = isBit ? 2000 : 120;
    const offsets = Array.from(
      new Set(
        registers
          .filter((r) => r.table === table)
          .flatMap((r) =>
            !isBit && (r.format === 'FLOAT32' || r.format === 'UINT32') && r.address < 65535
              ? [r.address, r.address + 1]
              : [r.address]
          )
      )
    ).sort((a, b) => a - b);

    if (offsets.length === 0) continue;

    let start = offsets[0];
    let end = offsets[0];

    for (let i = 1; i < offsets.length; i++) {
      const addr = offsets[i];
      // Merge small gaps (<= 8 addresses) into a single Modbus TCP frame for efficiency
      if (addr - end <= 8 && addr - start + 1 <= maxQty) {
        end = addr;
      } else {
        chunks.push({ table, fc, address: start, quantity: end - start + 1 });
        start = addr;
        end = addr;
      }
    }
    chunks.push({ table, fc, address: start, quantity: end - start + 1 });
  }
  return chunks;
}

export default function App() {
  const [view, setView] = useState<'landing' | 'workspace'>('landing');
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [savedProfiles, setSavedProfiles] = useState<ConnectionProfile[]>(DEFAULT_SAVED_PROFILES);
  const [activeProfile, setActiveProfile] = useState<ConnectionProfile>(DEMO_PROFILE);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [connectionHint, setConnectionHint] = useState<string | null>(null);

  const [registers, setRegisters] = useState<RegisterItem[]>(() => createDemoRegisters());
  const [selectedId, setSelectedId] = useState<string | null>('hr-0');
  const [listTab, setListTab] = useState<FilterTab>('all');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('inspect');
  const [searchQuery, setSearchQuery] = useState('');
  const [byteOrder, setByteOrder] = useState<ByteOrder>(DEFAULT_APP_SETTINGS.defaultByteOrder);

  // QModMaster scan controls
  const [scanFc, setScanFc] = useState<1 | 2 | 3 | 4>(DEFAULT_APP_SETTINGS.defaultScanFc);
  const [scanAddress, setScanAddress] = useState(0);
  const [scanQuantity, setScanQuantity] = useState<number>(DEFAULT_APP_SETTINGS.defaultScanQty);
  const [isPolling, setIsPolling] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const [pollCount, setPollCount] = useState(0);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  const [packetLog, setPacketLog] = useState<PacketLogEntry[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [appSettingsOpen, setAppSettingsOpen] = useState(false);
  const [addRegOpen, setAddRegOpen] = useState(false);
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [importProfileOpen, setImportProfileOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimer = useRef<number | null>(null);
  const pollBusyRef = useRef(false);
  const registersRef = useRef<RegisterItem[]>(registers);
  const eventSourceRef = useRef<EventSource | null>(null);
  const activePollSessionRef = useRef<string | null>(null);
  const lastPollSeqRef = useRef(0);
  const lastChunksSigRef = useRef('');
  const lastSavedMetaSigRef = useRef('');
  const storageSaveTimerRef = useRef<number | null>(null);
  const hydratedRef = useRef(false);

  // Persist register configuration/metadata changes (never live polling RX samples) to backend SQLite
  useEffect(() => {
    registersRef.current = registers;
    if (view !== 'workspace' || activeProfile.mode !== 'tcp') return;
    const sig = computeRegistersMetaSig(registers);
    if (sig === lastSavedMetaSigRef.current) return;
    if (storageSaveTimerRef.current) window.clearTimeout(storageSaveTimerRef.current);
    const targetProfileId = activeProfile.id;
    storageSaveTimerRef.current = window.setTimeout(() => {
      storageSaveTimerRef.current = null;
      lastSavedMetaSigRef.current = sig;
      void saveProfileRegistersToBackend(targetProfileId, registersRef.current).catch((err) => {
        console.error('Failed to persist register map to backend SQLite:', err);
      });
    }, 300);
    return () => {
      if (storageSaveTimerRef.current) {
        window.clearTimeout(storageSaveTimerRef.current);
        storageSaveTimerRef.current = null;
      }
    };
  }, [registers, activeProfile.id, activeProfile.mode, view]);

  // Hydrate settings, darkMode, and saved profiles from backend SQLite on startup
  useEffect(() => {
    let active = true;
    void fetchBootstrapState()
      .then((data) => {
        if (!active || !data.ok) return;
        hydratedRef.current = true;
        setAppSettings(data.settings);
        setDarkMode(data.darkMode);
        setByteOrder(data.settings.defaultByteOrder);
        setScanFc(data.settings.defaultScanFc);
        setScanQuantity(data.settings.defaultScanQty);
        if (Array.isArray(data.profiles) && data.profiles.length > 0) {
          setSavedProfiles(data.profiles);
          const demo = data.profiles.find((p) => p.mode === 'demo');
          if (demo) {
            setActiveProfile((prev) =>
              prev.mode === 'demo'
                ? {
                    ...demo,
                    timeoutMs: data.settings.connectionTimeoutMs,
                    pollIntervalMs: data.settings.defaultPollIntervalMs,
                  }
                : prev
            );
          }
        }
      })
      .catch((err) => {
        console.error('Failed to hydrate app state from backend SQLite:', err);
      });
    return () => {
      active = false;
    };
  }, []);

  // Sync Tailwind v4 .dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const showToast = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, tone });
    toastTimer.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const appendLog = useCallback((entries: Omit<PacketLogEntry, 'id'>[]) => {
    setPacketLog((prev) => {
      const next = [
        ...entries.map((e, idx) => ({ ...e, id: `${Date.now()}-${Math.random()}-${idx}` })),
        ...prev,
      ];
      return next.slice(0, 120);
    });
  }, []);

  const upsertProfile = useCallback(async (profile: ConnectionProfile): Promise<ConnectionProfile> => {
    let canonical = profile;
    try {
      canonical = await upsertProfileToBackend(profile);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save profile to backend.';
      showToast(msg, 'error');
    }
    setSavedProfiles((prev) => {
      const idxById = prev.findIndex((p) => p.id === canonical.id);
      if (idxById >= 0) {
        const copy = [...prev];
        copy[idxById] = canonical;
        return copy;
      }
      const idxByAddr =
        canonical.mode === 'tcp'
          ? prev.findIndex(
              (p) =>
                p.mode === 'tcp' &&
                p.host === canonical.host &&
                p.port === canonical.port &&
                p.unitId === canonical.unitId
            )
          : -1;
      if (idxByAddr >= 0) {
        const copy = [...prev];
        copy[idxByAddr] = { ...prev[idxByAddr], ...canonical, id: prev[idxByAddr].id };
        return copy;
      }
      return [canonical, ...prev].slice(0, 100);
    });
    return canonical;
  }, [showToast]);

  const performReadBatch = useCallback(
    async (
      profile: ConnectionProfile,
      fc: 1 | 2 | 3 | 4,
      address: number,
      quantity: number,
      silent = false
    ) => {
      const tableMap: Record<1 | 2 | 3 | 4, RegisterTable> = {
        1: 'coil',
        2: 'discrete',
        3: 'holding',
        4: 'input',
      };
      const table = tableMap[fc];

      try {
        const data = await fetchJson<ModbusReadResponse>(
          '/api/modbus/read',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              host: profile.host,
              port: profile.port,
              unitId: profile.unitId,
              timeoutMs: profile.timeoutMs,
              maxRetries: appSettings.maxReadRetries,
              retryDelayMs: appSettings.retryDelayMs,
              idleCloseMs: appSettings.idleCloseSec * 1000,
              fc,
              address,
              quantity,
            }),
          },
          { retryOnGatewayHtml: true }
        );
        setLastLatencyMs(data.latencyMs ?? null);

        if (!data.ok) {
          setLastError(data.error ?? 'Read failed');
          appendLog([
            {
              timestamp: Date.now(),
              direction: 'ERR',
              fc,
              address,
              quantity,
              unitId: profile.unitId,
              hex: data.rxHex || data.txHex || '',
              summary: `${formatFunctionCodeLabel(fc)} @${address}: ${data.error ?? 'Error'}`,
              latencyMs: data.latencyMs,
              isError: true,
            },
          ]);
          if (!silent) showToast(data.error ?? 'Modbus read failed', 'error');
          return false;
        }

        setLastError(null);
        setPollCount((c) => c + 1);

        appendLog([
          {
            requestId: data.requestId,
            timestamp: data.timestamp,
            direction: 'RX',
            fc,
            address,
            quantity,
            unitId: profile.unitId,
            hex: data.rxHex,
            summary: `${formatFunctionCodeLabel(fc)} ← ${data.values.length} vals${
              data.attempts && data.attempts > 1 ? ` (retry #${data.attempts})` : ''
            }`,
            latencyMs: data.latencyMs,
          },
          {
            requestId: data.requestId,
            timestamp: data.timestamp,
            direction: 'TX',
            fc,
            address,
            quantity,
            unitId: profile.unitId,
            hex: data.txHex,
            summary: `${formatFunctionCodeLabel(fc)} @${address} (${quantity})`,
          },
        ]);

        // Merge real live RX values & timestamped raw samples into watch list
        const isBitTable = table === 'coil' || table === 'discrete';
        setRegisters((prev) => {
          const next = [...prev];
          const rxTs = data.timestamp || Date.now();
          data.values.forEach((val, idx) => {
            const addr = address + idx;
            const existingIdx = next.findIndex((r) => r.table === table && r.address === addr);
            const companionHigh =
              !isBitTable && idx + 1 < data.values.length ? data.values[idx + 1] : undefined;
            if (existingIdx >= 0) {
              const cur = next[existingIdx];
              const nextWordHigh = isBitTable
                ? undefined
                : companionHigh !== undefined
                  ? companionHigh
                  : cur.wordHigh;
              const nextSamples = [
                ...cur.samples.slice(-59),
                { ts: rxTs, raw: isBitTable ? (val ? 1 : 0) : val, wordHigh: nextWordHigh },
              ];
              next[existingIdx] = {
                ...cur,
                rawValue: isBitTable ? (val ? 1 : 0) : val,
                wordHigh: nextWordHigh,
                hasValue: true,
                samples: nextSamples,
                updatedAt: rxTs,
              };
            } else if (!silent) {
              next.push({
                id: `${table}-${addr}`,
                table,
                address: addr,
                name: `${TABLE_META[table].short}_${formatModbusAddress(table, addr)}`,
                description: `Discovered via ${formatFunctionCodeLabel(fc)}`,
                format: table === 'coil' || table === 'discrete' ? 'BIN' : 'UINT16',
                access: TABLE_META[table].access,
                rawValue: val,
                wordHigh: companionHigh,
                hasValue: true,
                samples: [{ ts: rxTs, raw: val, wordHigh: companionHigh }],
                min: 0,
                max: table === 'coil' || table === 'discrete' ? 1 : 65535,
                updatedAt: rxTs,
                autoMapped: false,
                aliases: [`addr_${addr}`],
              });
            }
          });
          return next;
        });
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error reading target';
        setLastError(msg);
        if (!silent) showToast(msg, 'error');
        return false;
      }
    },
    [appendLog, appSettings.idleCloseSec, appSettings.maxReadRetries, appSettings.retryDelayMs, showToast]
  );

  const pollAllTables = useCallback(
    async (profile: ConnectionProfile, silent = true) => {
      if (pollBusyRef.current) return;
      pollBusyRef.current = true;
      setIsReading(true);
      try {
        const chunks = buildReadChunks(registersRef.current);
        if (chunks.length === 0) {
          await performReadBatch(profile, scanFc, scanAddress, scanQuantity, silent);
        } else {
          for (const chunk of chunks) {
            await performReadBatch(profile, chunk.fc, chunk.address, chunk.quantity, silent);
          }
        }
      } finally {
        pollBusyRef.current = false;
        setIsReading(false);
      }
    },
    [performReadBatch, scanAddress, scanFc, scanQuantity]
  );

  const connectProfile = useCallback(
    async (profile: ConnectionProfile, enterWorkspace = true) => {
      setConnecting(true);
      setConnectionError(null);
      setConnectionHint(null);
      try {
        const data = await fetchJson<ModbusConnectResponse>(
          '/api/modbus/connect',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              host: profile.host,
              port: profile.port,
              unitId: profile.unitId,
              timeoutMs: profile.timeoutMs,
              idleCloseMs: appSettings.idleCloseSec * 1000,
            }),
          },
          { retryOnGatewayHtml: true }
        );
        if (!data.ok) {
          setConnected(false);
          setConnectionError(data.error ?? 'Failed to connect to target.');
          setConnectionHint(data.hint ?? null);
          showToast(data.error ?? 'Connection failed', 'error');
          return false;
        }

        const savedProfile = await upsertProfile(profile);
        setActiveProfile(savedProfile);
        setConnected(true);
        setLastLatencyMs(data.latencyMs);
        setLastError(null);

        if (savedProfile.mode === 'demo') {
          const demoRegs = createDemoRegisters();
          lastSavedMetaSigRef.current = computeRegistersMetaSig(demoRegs);
          setRegisters(demoRegs);
          registersRef.current = demoRegs;
          setSelectedId(demoRegs[0].id);
          setPacketLog([]);
          setPollCount(0);
          setIsPolling(true);
          if (enterWorkspace) setView('workspace');
          showToast(`${savedProfile.name} demo loaded (${demoRegs.length} registers)`);
          void pollAllTables(savedProfile, true);
        } else {
          let savedMap: RegisterItem[] = [];
          try {
            savedMap = await fetchProfileRegistersFromBackend(savedProfile.id);
          } catch (err) {
            console.error('Failed to load profile registers from backend SQLite:', err);
          }
          lastSavedMetaSigRef.current = computeRegistersMetaSig(savedMap);
          if (savedMap.length > 0) {
            setRegisters(savedMap);
            registersRef.current = savedMap;
            setSelectedId(savedMap[0].id);
            setPacketLog([]);
            setPollCount(0);
            if (enterWorkspace) setView('workspace');
            setIsPolling(false);
            showToast(`Connected to ${savedProfile.host}:${savedProfile.port} (${data.latencyMs} ms)`);
            void pollAllTables(savedProfile, true);
          } else {
            // Start cleanly when connecting to a real PLC/Moxa device so demo data never masks real reads
            setRegisters([]);
            registersRef.current = [];
            setSelectedId(null);
            setPacketLog([]);
            setPollCount(0);
            if (enterWorkspace) setView('workspace');
            setIsPolling(false);
            showToast(`Connected to ${savedProfile.host}:${savedProfile.port} (${data.latencyMs} ms)`);
            void performReadBatch(savedProfile, scanFc, scanAddress, scanQuantity, false);
          }
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach Modbus backend.';
        setConnected(false);
        setConnectionError(msg);
        showToast(msg, 'error');
        return false;
      } finally {
        setConnecting(false);
      }
    },
    [appSettings.idleCloseSec, performReadBatch, pollAllTables, scanAddress, scanFc, scanQuantity, showToast, upsertProfile]
  );

  const applyReadValues = useCallback(
    (
      table: RegisterTable,
      fc: 1 | 2 | 3 | 4,
      address: number,
      values: number[],
      rxTs: number,
      silent: boolean
    ) => {
      const isBitTable = table === 'coil' || table === 'discrete';
      setRegisters((prev) => {
        const next = [...prev];
        let mutated = false;
        values.forEach((val, idx) => {
          const addr = address + idx;
          const existingIdx = next.findIndex((r) => r.table === table && r.address === addr);
          const companionHigh =
            !isBitTable && idx + 1 < values.length ? values[idx + 1] : undefined;
          const normalizedVal = isBitTable ? (val ? 1 : 0) : val;
          if (existingIdx >= 0) {
            const cur = next[existingIdx];
            const nextWordHigh = isBitTable
              ? undefined
              : companionHigh !== undefined
                ? companionHigh
                : cur.wordHigh;
            const lastSample = cur.samples[cur.samples.length - 1];
            const nextSamples =
              lastSample && lastSample.ts >= rxTs
                ? cur.samples
                : [...cur.samples.slice(-59), { ts: rxTs, raw: normalizedVal, wordHigh: nextWordHigh }];
            next[existingIdx] = {
              ...cur,
              rawValue: normalizedVal,
              wordHigh: nextWordHigh,
              hasValue: true,
              samples: nextSamples,
              updatedAt: lastSample && lastSample.ts > rxTs ? cur.updatedAt : rxTs,
            };
            mutated = true;
          } else if (!silent) {
            next.push({
              id: `${table}-${addr}`,
              table,
              address: addr,
              name: `${TABLE_META[table].short}_${formatModbusAddress(table, addr)}`,
              description: `Discovered via ${formatFunctionCodeLabel(fc)}`,
              format: isBitTable ? 'BIN' : 'UINT16',
              access: TABLE_META[table].access,
              rawValue: normalizedVal,
              wordHigh: companionHigh,
              hasValue: true,
              samples: [{ ts: rxTs, raw: normalizedVal, wordHigh: companionHigh }],
              min: 0,
              max: isBitTable ? 1 : 65535,
              updatedAt: rxTs,
              autoMapped: false,
              aliases: [`addr_${addr}`],
            });
            mutated = true;
          }
        });
        return mutated ? next : prev;
      });
    },
    []
  );

  const computeDesiredPollChunks = useCallback((): PollChunk[] => {
    const chunks = buildReadChunks(registersRef.current).map((c) => ({
      fc: c.fc,
      address: c.address,
      quantity: c.quantity,
    }));
    if (chunks.length > 0) return chunks;
    return [{ fc: scanFc, address: scanAddress, quantity: scanQuantity }];
  }, [scanAddress, scanFc, scanQuantity]);

  const stopServerPolling = useCallback((sessionId?: string | null) => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    const targetSession = sessionId ?? activePollSessionRef.current;
    activePollSessionRef.current = null;
    lastPollSeqRef.current = 0;
    lastChunksSigRef.current = '';
    if (targetSession) {
      void fetch('/api/modbus/poll/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: targetSession }),
      }).catch(() => {
        // Ignore cleanup network errors
      });
    }
  }, []);

  // Server-side continuous polling engine + SSE stream (survives browser minimize / background throttling)
  useEffect(() => {
    if (!connected || !isPolling || view !== 'workspace') {
      return;
    }

    let cancelled = false;
    let currentSessionId: string | null = null;
    const tableByFc: Record<1 | 2 | 3 | 4, RegisterTable> = {
      1: 'coil',
      2: 'discrete',
      3: 'holding',
      4: 'input',
    };

    const openStream = (sessionId: string, sinceSeq = 0) => {
      if (cancelled) return;
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      const url = `/api/modbus/poll/stream?sessionId=${encodeURIComponent(sessionId)}${
        sinceSeq > 0 ? `&sinceSeq=${sinceSeq}` : ''
      }`;
      const es = new EventSource(url);
      eventSourceRef.current = es;

      es.addEventListener('snapshot', (evt) => {
        try {
          const snap = JSON.parse((evt as MessageEvent).data) as PollSnapshotEvent;
          if (snap.seq > lastPollSeqRef.current) lastPollSeqRef.current = snap.seq;
          setPollCount((c) => Math.max(c, snap.pollCount));
          setLastLatencyMs(snap.lastLatencyMs);
          setLastError(snap.lastError);

          if (snap.buffers && Object.keys(snap.buffers).length > 0) {
            setRegisters((prev) => {
              let changed = false;
              const next = prev.map((reg) => {
                const key = `${reg.table}:${reg.address}`;
                const buf = snap.buffers[key];
                if (!buf || buf.length === 0) return reg;
                const mergedMap = new Map<number, typeof buf[number]>();
                reg.samples.forEach((s) => mergedMap.set(s.ts, s));
                buf.forEach((s) => mergedMap.set(s.ts, s));
                const merged = Array.from(mergedMap.values())
                  .sort((a, b) => a.ts - b.ts)
                  .slice(-60);
                const latest = merged[merged.length - 1];
                if (!latest) return reg;
                const isBit = reg.table === 'coil' || reg.table === 'discrete';
                changed = true;
                return {
                  ...reg,
                  rawValue: isBit ? (latest.raw ? 1 : 0) : latest.raw,
                  wordHigh: isBit ? undefined : (latest.wordHigh ?? reg.wordHigh),
                  hasValue: true,
                  samples: merged,
                  updatedAt: latest.ts,
                };
              });
              return changed ? next : prev;
            });
          }
        } catch {
          // Ignore malformed snapshot frame
        }
      });

      es.addEventListener('sample', (evt) => {
        try {
          const sample = JSON.parse((evt as MessageEvent).data) as PollSampleEvent;
          if (sample.seq <= lastPollSeqRef.current) return;
          lastPollSeqRef.current = sample.seq;
          const table = tableByFc[sample.fc];
          setLastLatencyMs(sample.latencyMs ?? null);
          setLastError(null);
          setPollCount((c) => c + 1);
          applyReadValues(table, sample.fc, sample.address, sample.values, sample.timestamp || Date.now(), true);
          appendLog([
            {
              requestId: sample.requestId,
              timestamp: sample.timestamp,
              direction: 'RX',
              fc: sample.fc,
              address: sample.address,
              quantity: sample.quantity,
              unitId: activeProfile.unitId,
              hex: sample.rxHex,
              summary: `${formatFunctionCodeLabel(sample.fc)} ← ${sample.values.length} vals${
                sample.attempts > 1 ? ` (retry #${sample.attempts})` : ''
              }`,
              latencyMs: sample.latencyMs,
            },
            {
              requestId: sample.requestId,
              timestamp: sample.timestamp,
              direction: 'TX',
              fc: sample.fc,
              address: sample.address,
              quantity: sample.quantity,
              unitId: activeProfile.unitId,
              hex: sample.txHex,
              summary: `${formatFunctionCodeLabel(sample.fc)} @${sample.address} (${sample.quantity})`,
            },
          ]);
        } catch {
          // Ignore malformed sample frame
        }
      });

      es.addEventListener('poll_error', (evt) => {
        try {
          const errEvt = JSON.parse((evt as MessageEvent).data) as PollErrorEvent;
          if (errEvt.seq <= lastPollSeqRef.current) return;
          lastPollSeqRef.current = errEvt.seq;
          setLastError(errEvt.error);
          setLastLatencyMs(errEvt.latencyMs ?? null);
          appendLog([
            {
              requestId: errEvt.requestId,
              timestamp: errEvt.timestamp || Date.now(),
              direction: 'ERR',
              fc: errEvt.fc,
              address: errEvt.address,
              quantity: errEvt.quantity,
              unitId: activeProfile.unitId,
              hex: errEvt.rxHex || errEvt.txHex || '',
              summary: `${formatFunctionCodeLabel(errEvt.fc)} @${errEvt.address}: ${errEvt.error}`,
              latencyMs: errEvt.latencyMs,
              isError: true,
            },
          ]);
        } catch {
          // Ignore malformed error frame
        }
      });

      es.addEventListener('stopped', () => {
        if (!cancelled) {
          es.close();
          if (eventSourceRef.current === es) eventSourceRef.current = null;
        }
      });
    };

    const startPolling = async () => {
      const chunks = computeDesiredPollChunks();
      lastChunksSigRef.current = JSON.stringify(chunks);
      try {
        const res = await fetchJson<PollStartResponse>(
          '/api/modbus/poll/start',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              host: activeProfile.host,
              port: activeProfile.port,
              unitId: activeProfile.unitId,
              timeoutMs: activeProfile.timeoutMs,
              intervalMs: activeProfile.pollIntervalMs,
              maxRetries: appSettings.maxReadRetries,
              retryDelayMs: appSettings.retryDelayMs,
              idleCloseMs: appSettings.idleCloseSec * 1000,
              chunks,
            }),
          },
          { retryOnGatewayHtml: true }
        );
        if (cancelled) {
          if (res.sessionId) stopServerPolling(res.sessionId);
          return;
        }
        if (!res.ok || !res.sessionId) {
          showToast(res.error ?? 'Failed to start server-side polling', 'error');
          setIsPolling(false);
          return;
        }
        currentSessionId = res.sessionId;
        activePollSessionRef.current = res.sessionId;
        lastPollSeqRef.current = 0;
        openStream(res.sessionId, 0);
      } catch (err) {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : 'Unable to start server-side polling', 'error');
          setIsPolling(false);
        }
      }
    };

    void startPolling();

    // Ensure instant stream catch-up if OS sleep closed EventSource while minimized
    const handleVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        !cancelled &&
        currentSessionId &&
        (!eventSourceRef.current || eventSourceRef.current.readyState === EventSource.CLOSED)
      ) {
        openStream(currentSessionId, lastPollSeqRef.current);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      stopServerPolling(currentSessionId);
    };
  }, [
    activeProfile,
    appSettings.idleCloseSec,
    appSettings.maxReadRetries,
    appSettings.retryDelayMs,
    appendLog,
    applyReadValues,
    computeDesiredPollChunks,
    connected,
    isPolling,
    showToast,
    stopServerPolling,
    view,
  ]);

  // Hot-update server-side poll chunks when user imports/adds/removes registers or tweaks scan bar
  useEffect(() => {
    if (!connected || !isPolling || view !== 'workspace') return;
    const timer = window.setTimeout(() => {
      const sessionId = activePollSessionRef.current;
      if (!sessionId) return;
      const chunks = computeDesiredPollChunks();
      const sig = JSON.stringify(chunks);
      if (sig === lastChunksSigRef.current) return;
      lastChunksSigRef.current = sig;
      void fetch('/api/modbus/poll/chunks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, chunks }),
      }).catch(() => {
        // Ignore transient update error; next change retries
      });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [registers, scanFc, scanAddress, scanQuantity, connected, isPolling, view, computeDesiredPollChunks]);

  const handleConnectFromLanding = (host: string, port: number, unitId: number, name?: string) => {
    const cleanHost = host.trim();
    const isDemo = cleanHost.toLowerCase().startsWith('demo://');
    const existing = isDemo
      ? DEMO_PROFILE
      : savedProfiles.find(
          (p) => p.mode === 'tcp' && p.host === cleanHost && p.port === port && p.unitId === unitId
        );
    const profile: ConnectionProfile = {
      id: existing?.id ?? (isDemo ? DEMO_PROFILE.id : `profile-${Date.now()}`),
      name: name || existing?.name || (isDemo ? DEMO_PROFILE.name : `Modbus ${cleanHost}`),
      host: cleanHost,
      port,
      unitId,
      timeoutMs: isDemo
        ? appSettings.connectionTimeoutMs
        : existing?.timeoutMs ?? appSettings.connectionTimeoutMs,
      pollIntervalMs: isDemo
        ? appSettings.defaultPollIntervalMs
        : existing?.pollIntervalMs ?? appSettings.defaultPollIntervalMs,
      mode: isDemo ? 'demo' : 'tcp',
      notes: existing?.notes,
    };
    void connectProfile(profile, true);
  };

  const handleLaunchDemo = () => {
    const savedDemo = savedProfiles.find((p) => p.mode === 'demo') ?? DEMO_PROFILE;
    void connectProfile(
      {
        ...savedDemo,
        timeoutMs: appSettings.connectionTimeoutMs,
        pollIntervalMs: appSettings.defaultPollIntervalMs,
      },
      true
    );
  };

  const handleToggleConnection = async () => {
    if (connected) {
      setIsPolling(false);
      setConnected(false);
      try {
        await fetch('/api/modbus/disconnect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ host: activeProfile.host, port: activeProfile.port }),
        });
      } catch {
        // Ignore network error on disconnect cleanup
      }
      showToast(`Disconnected from ${activeProfile.name}`);
    } else {
      void connectProfile(activeProfile, false);
    }
  };

  const handleReadOnce = async () => {
    if (!connected) {
      const ok = await connectProfile(activeProfile, false);
      if (!ok) return;
    }
    setIsReading(true);
    try {
      await performReadBatch(activeProfile, scanFc, scanAddress, scanQuantity, false);
    } finally {
      setIsReading(false);
    }
  };

  const handleWriteHolding = async (
    item: RegisterItem,
    _input: string | number,
    overrideFc: 6 | 16 = 6,
    overrideWords?: number[]
  ) => {
    const words = (overrideWords && overrideWords.length > 0 ? overrideWords : [Number(_input) || 0]).map(
      (w) => Math.max(0, Math.min(65535, Math.round(w)))
    );
    const fc: 6 | 16 = overrideFc === 16 || words.length > 1 ? 16 : 6;

    try {
      const data = await fetchJson<ModbusWriteResponse>('/api/modbus/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: activeProfile.host,
          port: activeProfile.port,
          unitId: activeProfile.unitId,
          timeoutMs: activeProfile.timeoutMs,
          idleCloseMs: appSettings.idleCloseSec * 1000,
          fc,
          address: item.address,
          values: words,
        }),
      });
      setLastLatencyMs(data.latencyMs ?? null);

      if (!data.ok) {
        setLastError(data.error ?? 'Write rejected');
        appendLog([
          {
            requestId: data.requestId,
            timestamp: data.timestamp,
            direction: 'ERR',
            fc,
            address: item.address,
            quantity: words.length,
            unitId: activeProfile.unitId,
            hex: data.rxHex || data.txHex || '',
            summary: `FC${String(fc).padStart(2, '0')} @${item.address} FAILED: ${data.error}`,
            isError: true,
          },
        ]);
        showToast(data.error ?? 'Write failed', 'error');
        return;
      }

      setLastError(null);
      const rxTs = data.timestamp || Date.now();
      setRegisters((prev) =>
        prev.map((r) => {
          if (r.id === item.id) {
            const nextHigh = words.length > 1 ? words[1] : r.wordHigh;
            return {
              ...r,
              rawValue: words[0],
              wordHigh: nextHigh,
              hasValue: true,
              samples: [...r.samples.slice(-59), { ts: rxTs, raw: words[0], wordHigh: nextHigh }],
              updatedAt: rxTs,
            };
          }
          if (words.length > 1 && r.table === item.table && r.address === item.address + 1) {
            return {
              ...r,
              rawValue: words[1],
              hasValue: true,
              samples: [...r.samples.slice(-59), { ts: rxTs, raw: words[1] }],
              updatedAt: rxTs,
            };
          }
          return r;
        })
      );
      appendLog([
        {
          requestId: data.requestId,
          timestamp: rxTs,
          direction: 'RX',
          fc,
          address: item.address,
          quantity: words.length,
          unitId: activeProfile.unitId,
          hex: data.rxHex,
          summary: `FC${String(fc).padStart(2, '0')} ACK ${item.name} = [${words.join(', ')}]`,
          latencyMs: data.latencyMs,
        },
        {
          requestId: data.requestId,
          timestamp: rxTs,
          direction: 'TX',
          fc,
          address: item.address,
          quantity: words.length,
          unitId: activeProfile.unitId,
          hex: data.txHex,
          summary: `FC${String(fc).padStart(2, '0')} Write ${item.name} ← [${words.join(', ')}]`,
        },
      ]);
      showToast(`Verified write to ${item.name} (FC${String(fc).padStart(2, '0')})`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Write failed', 'error');
    }
  };

  const handleForceCoil = async (item: RegisterItem, on: boolean) => {
    try {
      const data = await fetchJson<ModbusWriteResponse>('/api/modbus/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: activeProfile.host,
          port: activeProfile.port,
          unitId: activeProfile.unitId,
          timeoutMs: activeProfile.timeoutMs,
          idleCloseMs: appSettings.idleCloseSec * 1000,
          fc: 5,
          address: item.address,
          value: on ? 1 : 0,
        }),
      });
      setLastLatencyMs(data.latencyMs ?? null);

      if (!data.ok) {
        setLastError(data.error ?? 'Coil write rejected');
        appendLog([
          {
            requestId: data.requestId,
            timestamp: data.timestamp || Date.now(),
            direction: 'ERR',
            fc: 5,
            address: item.address,
            quantity: 1,
            unitId: activeProfile.unitId,
            hex: data.rxHex || data.txHex || '',
            summary: `FC05 @${item.address} FAILED: ${data.error ?? 'Coil write rejected'}`,
            latencyMs: data.latencyMs,
            isError: true,
          },
        ]);
        showToast(data.error ?? 'Coil write failed', 'error');
        return;
      }

      setLastError(null);
      const rxTs = data.timestamp || Date.now();
      setRegisters((prev) =>
        prev.map((r) =>
          r.id === item.id
            ? {
                ...r,
                rawValue: on ? 1 : 0,
                hasValue: true,
                samples: [...r.samples.slice(-59), { ts: rxTs, raw: on ? 1 : 0 }],
                updatedAt: rxTs,
              }
            : r
        )
      );
      appendLog([
        {
          requestId: data.requestId,
          timestamp: rxTs,
          direction: 'RX',
          fc: 5,
          address: item.address,
          quantity: 1,
          unitId: activeProfile.unitId,
          hex: data.rxHex,
          summary: `FC05 ACK ${item.name} = ${on ? 'ON' : 'OFF'}`,
          latencyMs: data.latencyMs,
        },
        {
          requestId: data.requestId,
          timestamp: rxTs,
          direction: 'TX',
          fc: 5,
          address: item.address,
          quantity: 1,
          unitId: activeProfile.unitId,
          hex: data.txHex,
          summary: `FC05 Force ${item.name} → ${on ? 'ON (FF00)' : 'OFF (0000)'}`,
        },
      ]);
      showToast(`${item.name} forced ${on ? 'ON' : 'OFF'} (FC05)`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Coil force failed', 'error');
    }
  };

  const handlePulseCoil = (item: RegisterItem) => {
    void handleForceCoil(item, true);
    window.setTimeout(() => {
      void handleForceCoil(item, false);
    }, 550);
  };

  const handleCopyText = (text: string, label: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast(label),
        () => showToast('Copy unavailable in browser context', 'error')
      );
    } else {
      showToast(label);
    }
  };

  const handleExportCsv = () => {
    const header = ['Table', 'Address', 'Offset', 'Name', 'Access', 'Format', 'RawValue', 'Unit', 'Scale', 'Description'];
    const rows = registers.map((r) => [
      safeCsvCell(TABLE_META[r.table].label),
      safeCsvCell(formatModbusAddress(r.table, r.address)),
      safeCsvCell(r.address),
      safeCsvCell(r.name),
      safeCsvCell(r.access),
      safeCsvCell(r.format),
      safeCsvCell(r.hasValue ? r.rawValue : ''),
      safeCsvCell(r.unit),
      safeCsvCell(r.scale ?? 1),
      safeCsvCell(r.description),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `modbus-studio-${activeProfile.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${registers.length} registers to CSV`);
  };

  const handleExportJson = () => {
    const payload = {
      app: 'Modbus Studio',
      exportedAt: new Date().toISOString(),
      profile: activeProfile,
      registers: registers.map(({ samples: _s, updatedAt: _u, hasValue: _hv, ...rest }) => rest),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `modbus-map-${activeProfile.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported register map JSON (${registers.length} items)`);
  };

  const handleImportJson = async (file: File) => {
    try {
      const text = await file.text();
      const rawParsed = JSON.parse(text) as unknown;
      if (Array.isArray(rawParsed)) {
        // Redirect locked PLC emulator JSON arrays to the strict preview & mapping modal
        setImportProfileOpen(true);
        showToast('Use the Import Profile modal to validate & map this PLC JSON.');
        return;
      }
      const parsed = rawParsed as { registers?: Partial<RegisterItem>[]; profile?: ConnectionProfile };
      if (!Array.isArray(parsed.registers)) {
        showToast('Invalid JSON map: missing registers array', 'error');
        return;
      }
      const imported: RegisterItem[] = parsed.registers
        .filter((r) => r.table && typeof r.address === 'number')
        .map((r, i) => ({
          id: r.id || `imp-${i}-${Date.now()}`,
          table: r.table as RegisterTable,
          address: Number(r.address) || 0,
          name: r.name || `Reg_${r.address}`,
          description: r.description || '',
          unit: r.unit,
          scale: r.scale ?? 1,
          format: (r.format as DataFormat) || 'UINT16',
          access: TABLE_META[r.table as RegisterTable]?.access || 'RO',
          rawValue: 0,
          hasValue: false,
          samples: [],
          min: r.min,
          max: r.max,
          updatedAt: null,
          aliases: Array.isArray(r.aliases) ? r.aliases : [],
        }));
      if (imported.length === 0) {
        showToast('No valid registers found in JSON file', 'error');
        return;
      }
      setRegisters(imported);
      setSelectedId(imported[0].id);
      if (parsed.profile?.host) {
        setActiveProfile({ ...activeProfile, ...parsed.profile });
      }
      showToast(`Imported ${imported.length} registers from JSON`);
    } catch {
      showToast('Failed to parse JSON register map', 'error');
    }
  };

  const handleResetDemo = async () => {
    await fetch('/api/modbus/demo/reset', { method: 'POST' });
    const fresh = createDemoRegisters();
    setRegisters(fresh);
    setSelectedId(fresh[0].id);
    setPollCount(0);
    void pollAllTables(activeProfile, true);
    showToast('Demo PLC registers reset to defaults');
  };

  const selectedRegister = registers.find((r) => r.id === selectedId) ?? registers[0] ?? null;

  const navigateRegister = (delta: number) => {
    if (registers.length === 0) return;
    const curIdx = Math.max(0, registers.findIndex((r) => r.id === selectedRegister?.id));
    const nextIdx = (curIdx + delta + registers.length) % registers.length;
    setSelectedId(registers[nextIdx].id);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Header
        view={view}
        darkMode={darkMode}
        connected={connected}
        connecting={connecting}
        onToggleDark={() => {
          setDarkMode((prev) => {
            const next = !prev;
            void saveSettingsToBackend({ darkMode: next }).catch((err) => {
              console.error('Failed to persist theme to backend SQLite:', err);
            });
            return next;
          });
        }}
        onGoHome={() => {
          setIsPolling(false);
          setView('landing');
        }}
        onLaunchDemo={handleLaunchDemo}
        onAddRegister={() => setAddRegOpen(true)}
        onToggleConnection={handleToggleConnection}
        onOpenPacketLog={() => {
          setView('workspace');
          setInspectorTab('export');
        }}
        onOpenSettings={() => setAppSettingsOpen(true)}
      />

      {view === 'landing' ? (
        <LandingView
          appSettings={appSettings}
          savedProfiles={savedProfiles}
          connecting={connecting}
          connectionError={connectionError}
          connectionHint={connectionHint}
          onConnectTarget={handleConnectFromLanding}
          onConnectProfile={(profile) => {
            void connectProfile(profile, true);
          }}
          onSaveProfile={(profile, isEdit) => {
            void upsertProfile(profile).then((saved) => {
              showToast(isEdit ? `Updated profile "${saved.name}"` : `Saved profile "${saved.name}"`);
            });
          }}
          onLaunchDemo={handleLaunchDemo}
          onDeleteProfile={(id) => {
            const target = savedProfiles.find((p) => p.id === id);
            if (!target) return;
            setConfirmDialog({
              title: 'Delete Saved Profile?',
              description: `Are you sure you want to permanently remove "${target.name}" from your saved connection profiles?`,
              detail: `${target.host}:${target.port} · Unit ${target.unitId}`,
              confirmLabel: 'Delete Profile',
              variant: 'danger',
              onConfirm: () => {
                void deleteProfileFromBackend(id)
                  .then(() => {
                    setSavedProfiles((prev) => prev.filter((p) => p.id !== id));
                    showToast(`Deleted profile "${target.name}"`);
                  })
                  .catch((err) => {
                    const msg = err instanceof Error ? err.message : 'Failed to delete profile.';
                    showToast(msg, 'error');
                  });
              },
            });
          }}
        />
      ) : (
        <main className="flex-1 ms-workspace-bg px-3 sm:px-6 py-4 sm:py-5">
          <div className="max-w-[1320px] mx-auto space-y-4">
            {/* Target Summary Strip (exact match to Screenshot 2 top bar!) */}
            <div className="ms-bar px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsPolling(false);
                    setView('landing');
                  }}
                  className="ms-btn ms-btn-surface inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>

                <span className="text-[var(--ms-ink)]/40 select-none hidden sm:inline font-bold">|</span>

                <span className="text-[14px] sm:text-[15px] font-extrabold text-[var(--ms-text)] truncate">
                  {activeProfile.name}
                </span>

                {activeProfile.mode === 'demo' ? (
                  <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-[6px] bg-[#ffcf33] text-[#111111] border-2 border-[#111111] shrink-0 leading-tight">
                    Demo
                  </span>
                ) : (
                  <span
                    className={`text-[11px] font-extrabold px-2 py-0.5 rounded-[6px] border-2 border-[var(--ms-ink)] inline-flex items-center gap-1.5 shrink-0 leading-tight ${
                      connected
                        ? 'bg-[#315eff] text-white'
                        : 'bg-[var(--ms-card-subtle)] text-[var(--ms-muted)]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        connected ? 'bg-[#ffcf33]' : 'bg-[#64748b]'
                      }`}
                    />
                    {connected ? 'TCP Live' : 'Offline'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2.5 text-[12px] font-semibold tabular-nums text-[var(--ms-muted)]">
                <span className="hidden md:inline">
                  {registers.length} registers · Unit {activeProfile.unitId} · {activeProfile.pollIntervalMs} ms
                </span>
                <button
                  type="button"
                  onClick={() => void pollAllTables(activeProfile, false)}
                  disabled={isReading}
                  className="ms-btn ms-btn-surface h-8 inline-flex items-center gap-1 px-2.5 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3 h-3 ${isReading ? 'animate-spin' : ''}`} />
                  <span>Sync All</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAddRegOpen(true)}
                  className="sm:hidden ms-btn ms-btn-surface h-8 inline-flex items-center gap-1 px-2 text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleConnection}
                  className="md:hidden ms-btn ms-btn-surface h-8 inline-flex items-center gap-1 px-2 text-xs font-bold cursor-pointer"
                >
                  {connected ? <Unplug className="w-3 h-3" /> : <PlugZap className="w-3 h-3" />}
                </button>
              </div>
            </div>

            {/* Main 2-Column Split Workspace (exact match to Screenshot 2!) */}
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(380px,0.92fr)] gap-4 sm:gap-5 items-start">
              <RegisterListPanel
                registers={registers}
                selectedId={selectedRegister?.id ?? null}
                activeTab={listTab}
                searchQuery={searchQuery}
                byteOrder={byteOrder}
                isPolling={isPolling}
                isReading={isReading}
                scanFc={scanFc}
                scanAddress={scanAddress}
                scanQuantity={scanQuantity}
                onTabChange={setListTab}
                onSearchChange={setSearchQuery}
                onSelectRegister={(id) => {
                  setSelectedId(id);
                  setInspectorTab('inspect');
                }}
                onFormatChange={(id, format) => {
                  setRegisters((prev) => prev.map((r) => (r.id === id ? { ...r, format } : r)));
                }}
                onDeleteRegister={(id) => {
                  const target = registers.find((r) => r.id === id);
                  if (!target) return;
                  setConfirmDialog({
                    title: 'Remove Register?',
                    description: `Are you sure you want to remove "${target.name}" from your watch list? Its current trend history will be cleared.`,
                    detail: `${TABLE_META[target.table].label} · ${formatModbusAddress(target.table, target.address)} (offset ${target.address})`,
                    confirmLabel: 'Remove Register',
                    variant: 'danger',
                    onConfirm: () => {
                      setRegisters((prev) => prev.filter((r) => r.id !== id));
                      if (selectedId === id) setSelectedId(null);
                      showToast(`Removed "${target.name}" from watch list`);
                    },
                  });
                }}
                onQuickCoilToggle={(item) => void handleForceCoil(item, !item.rawValue)}
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenDiscover={() => setDiscoverOpen(true)}
                onOpenImport={() => setImportProfileOpen(true)}
                onScanFcChange={setScanFc}
                onScanAddressChange={setScanAddress}
                onScanQuantityChange={setScanQuantity}
                onReadOnce={() => void handleReadOnce()}
                onTogglePolling={() => setIsPolling((p) => !p)}
              />

              <RegisterInspectorPanel
                selected={selectedRegister}
                registersCount={registers.length}
                unitId={activeProfile.unitId}
                byteOrder={byteOrder}
                pollIntervalMs={activeProfile.pollIntervalMs}
                pollCount={pollCount}
                lastLatencyMs={lastLatencyMs}
                lastError={lastError}
                isPolling={isPolling}
                isDemoMode={activeProfile.mode === 'demo'}
                activeTab={inspectorTab}
                packetLog={packetLog}
                onTabChange={setInspectorTab}
                onFormatChange={(id, format) => {
                  setRegisters((prev) => prev.map((r) => (r.id === id ? { ...r, format } : r)));
                }}
                onByteOrderChange={(order) => {
                  setByteOrder(order);
                  showToast(`Byte order set to ${order}`);
                }}
                onTogglePolling={() => setIsPolling((p) => !p)}
                onPrevRegister={() => navigateRegister(-1)}
                onNextRegister={() => navigateRegister(1)}
                onWriteHolding={(item, input, fc, words) => void handleWriteHolding(item, input, fc, words)}
                onForceCoil={(item, on) => void handleForceCoil(item, on)}
                onPulseCoil={handlePulseCoil}
                onCopyText={handleCopyText}
                onExportCsv={handleExportCsv}
                onExportJson={handleExportJson}
                onImportJson={(f) => void handleImportJson(f)}
                onClearLog={() => {
                  setConfirmDialog({
                    title: 'Clear Bus Monitor?',
                    description: 'Are you sure you want to clear all captured TX/RX frame logs from the bus monitor?',
                    detail: `${packetLog.length} captured frame${packetLog.length === 1 ? '' : 's'}`,
                    confirmLabel: 'Clear Logs',
                    variant: 'danger',
                    onConfirm: () => {
                      setPacketLog([]);
                      showToast('Bus monitor cleared');
                    },
                  });
                }}
                onResetDemo={() => {
                  setConfirmDialog({
                    title: 'Reset Demo PLC?',
                    description: 'Are you sure you want to reset all simulated Demo PLC registers and trend history back to factory defaults?',
                    confirmLabel: 'Reset Demo',
                    variant: 'warning',
                    onConfirm: () => {
                      void handleResetDemo();
                    },
                  });
                }}
              />
            </div>
          </div>
        </main>
      )}

      <TargetConfigModal
        open={settingsOpen}
        profile={activeProfile}
        connecting={connecting}
        onClose={() => setSettingsOpen(false)}
        onSaveOnly={(next) => {
          setSettingsOpen(false);
          setActiveProfile(next);
          upsertProfile(next);
          showToast(`Saved profile "${next.name}"`);
        }}
        onSaveAndConnect={(next) => {
          setSettingsOpen(false);
          void connectProfile(next, false);
        }}
      />

      <AddRegisterModal
        open={addRegOpen}
        existingRegisters={registers}
        activeProfile={activeProfile}
        onClose={() => setAddRegOpen(false)}
        onAdd={(reg) => {
          setRegisters((prev) => {
            if (prev.some((r) => r.table === reg.table && r.address === reg.address)) {
              return prev;
            }
            return [reg, ...prev];
          });
          setSelectedId(reg.id);
          setInspectorTab('inspect');
          showToast(`Added ${reg.name} (${formatModbusAddress(reg.table, reg.address)})`);
        }}
      />

      <DiscoveryModal
        open={discoverOpen}
        profile={activeProfile}
        existingRegisters={registers}
        onClose={() => setDiscoverOpen(false)}
        onAddRegisters={(newRegs) => {
          setRegisters((prev) => {
            const existingKeys = new Set(prev.map((r) => `${r.table}:${r.address}`));
            const unique = newRegs.filter((r) => !existingKeys.has(`${r.table}:${r.address}`));
            return unique.length > 0 ? [...prev, ...unique] : prev;
          });
          if (newRegs.length > 0) {
            setSelectedId(newRegs[0].id);
            setInspectorTab('inspect');
            showToast(`Added ${newRegs.length} discovered register${newRegs.length > 1 ? 's' : ''}`);
          }
        }}
      />

      <ImportProfileModal
        open={importProfileOpen}
        connected={connected}
        existingRegisters={registers}
        onClose={() => setImportProfileOpen(false)}
        onApply={(result, syncAfter, plcLabel) => {
          setRegisters(result.registers);
          registersRef.current = result.registers;
          if (result.registers.length > 0) {
            setSelectedId(result.registers[0].id);
            setInspectorTab('inspect');
          } else {
            setSelectedId(null);
          }
          const parts: string[] = [];
          if (result.relabeledCount > 0) parts.push(`${result.relabeledCount} relabeled`);
          if (result.addedCount > 0) parts.push(`${result.addedCount} added`);
          showToast(`Imported ${plcLabel} (${parts.join(', ') || `${result.registers.length} loaded`})`);
          if (syncAfter && connected) {
            void pollAllTables(activeProfile, true);
          }
        }}
      />

      <SettingsModal
        open={appSettingsOpen}
        settings={appSettings}
        onClose={() => setAppSettingsOpen(false)}
        onSave={(next, applyToProfiles) => {
          void saveSettingsToBackend({ ...next, applyToProfiles })
            .then((saved) => {
              setAppSettings(saved.settings);
              setByteOrder(saved.settings.defaultByteOrder);
              setScanFc(saved.settings.defaultScanFc);
              setScanQuantity(saved.settings.defaultScanQty);
              if (saved.profiles.length > 0) {
                setSavedProfiles(saved.profiles);
              }
              setActiveProfile((prev) =>
                prev.mode === 'demo' || applyToProfiles
                  ? {
                      ...prev,
                      timeoutMs: saved.settings.connectionTimeoutMs,
                      pollIntervalMs: saved.settings.defaultPollIntervalMs,
                    }
                  : prev
              );
              setAppSettingsOpen(false);
              showToast(
                applyToProfiles
                  ? 'Settings saved & applied to all profiles'
                  : 'Global settings saved to database'
              );
            })
            .catch((err) => {
              const msg = err instanceof Error ? err.message : 'Failed to save settings.';
              showToast(msg, 'error');
            });
        }}
      />

      <ConfirmDialog dialog={confirmDialog} onClose={() => setConfirmDialog(null)} />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
