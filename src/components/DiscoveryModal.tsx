import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  ExternalLink,
  Loader2,
  Plus,
  Radar,
  Search,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type {
  ConnectionProfile,
  DataFormat,
  RegisterItem,
  RegisterTable,
} from '../lib/modbusTypes';
import {
  TABLE_META,
  formatHexWord,
  formatModbusAddress,
  validateStrictInt,
} from '../lib/modbusFormat';
import { fetchJson } from '../lib/apiClient';

interface DiscoveryModalProps {
  open: boolean;
  profile: ConnectionProfile;
  existingRegisters: RegisterItem[];
  onClose: () => void;
  onAddRegisters: (regs: RegisterItem[]) => void;
}

interface SweptHit {
  key: string;
  table: RegisterTable;
  address: number;
  rawValue: number;
  wordHigh?: number;
  latencyMs: number;
  alreadyMapped: boolean;
}

interface AiSuggestedRegister {
  table: RegisterTable;
  address: number;
  name: string;
  format: DataFormat;
  scale: number;
  unit?: string;
  description: string;
}

interface AiSource {
  url: string;
  title: string;
}

type TestState =
  | { status: 'testing' }
  | { status: 'ok'; message: string; rawValue: number; wordHigh?: number }
  | { status: 'err'; message: string };

export function DiscoveryModal({
  open,
  profile,
  existingRegisters,
  onClose,
  onAddRegisters,
}: DiscoveryModalProps) {
  const [tab, setTab] = useState<'sweep' | 'ai'>('sweep');

  // ---------- Live Sweep state ----------
  const [sweepTable, setSweepTable] = useState<RegisterTable>('holding');
  const [sweepStart, setSweepStart] = useState('0');
  const [sweepEnd, setSweepEnd] = useState('25');
  const [sweepMode, setSweepMode] = useState<'single' | 'block'>('single');
  const [sweepError, setSweepError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [hits, setHits] = useState<SweptHit[]>([]);
  const [selectedHits, setSelectedHits] = useState<Set<string>>(new Set());
  const abortRef = useRef(false);

  // ---------- AI Datasheet state ----------
  const [aiQuery, setAiQuery] = useState('');
  const [aiNotes, setAiNotes] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSummary, setAiSummary] = useState('');
  const [aiRegs, setAiRegs] = useState<AiSuggestedRegister[]>([]);
  const [aiSources, setAiSources] = useState<AiSource[]>([]);
  const [selectedAi, setSelectedAi] = useState<Set<string>>(new Set());
  const [testStates, setTestStates] = useState<Record<string, TestState>>({});

  useEffect(() => {
    if (!open) {
      abortRef.current = true;
      setScanning(false);
      return;
    }
    if (!aiQuery && profile.name && profile.mode !== 'demo') {
      setAiQuery(profile.name);
    }
  }, [open, profile.name, profile.mode]);

  if (!open) return null;

  const isMapped = (table: RegisterTable, address: number) =>
    existingRegisters.some((r) => r.table === table && r.address === address);

  const handleStartSweep = async (e: FormEvent) => {
    e.preventDefault();
    setSweepError(null);

    const startRes = validateStrictInt(sweepStart, 0, 65535, 'Start offset');
    if (!startRes.ok) {
      setSweepError(startRes.error);
      return;
    }
    const endRes = validateStrictInt(sweepEnd, 0, 65535, 'End offset');
    if (!endRes.ok) {
      setSweepError(endRes.error);
      return;
    }
    if (endRes.value < startRes.value) {
      setSweepError('End offset must be greater than or equal to Start offset.');
      return;
    }
    const span = endRes.value - startRes.value + 1;
    if (span > 200) {
      setSweepError('Limit each live sweep to 200 addresses max to avoid overloading the PLC.');
      return;
    }

    abortRef.current = false;
    setScanning(true);
    setHits([]);
    setSelectedHits(new Set());
    const fc = TABLE_META[sweepTable].readFc;

    try {
      if (sweepMode === 'block') {
        const blockSize = 10;
        const totalBlocks = Math.ceil(span / blockSize);
        setProgress({ done: 0, total: totalBlocks });
        let done = 0;

        for (let addr = startRes.value; addr <= endRes.value; addr += blockSize) {
          if (abortRef.current) break;
          const qty = Math.min(blockSize, endRes.value - addr + 1);
          const data = await fetchJson<{
            ok: boolean;
            values?: number[];
            latencyMs?: number;
          }>(
            '/api/modbus/read',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                host: profile.host,
                port: profile.port,
                unitId: profile.unitId,
                timeoutMs: Math.min(profile.timeoutMs, 1500),
                fc,
                address: addr,
                quantity: qty,
              }),
            },
            { retryOnGatewayHtml: true }
          );
          done += 1;
          setProgress({ done, total: totalBlocks });

          if (data.ok && Array.isArray(data.values)) {
            const newHits: SweptHit[] = data.values.map((val, idx) => {
              const offset = addr + idx;
              return {
                key: `${sweepTable}:${offset}`,
                table: sweepTable,
                address: offset,
                rawValue: val,
                wordHigh: idx + 1 < data.values!.length ? data.values![idx + 1] : undefined,
                latencyMs: data.latencyMs ?? 0,
                alreadyMapped: isMapped(sweepTable, offset),
              };
            });
            setHits((prev) => [...prev, ...newHits]);
            setSelectedHits((prev) => {
              const next = new Set(prev);
              newHits.forEach((h) => {
                if (!h.alreadyMapped) next.add(h.key);
              });
              return next;
            });
          }
        }
      } else {
        setProgress({ done: 0, total: span });
        let done = 0;

        for (let addr = startRes.value; addr <= endRes.value; addr += 1) {
          if (abortRef.current) break;
          const data = await fetchJson<{
            ok: boolean;
            values?: number[];
            latencyMs?: number;
          }>(
            '/api/modbus/read',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                host: profile.host,
                port: profile.port,
                unitId: profile.unitId,
                timeoutMs: Math.min(profile.timeoutMs, 1200),
                fc,
                address: addr,
                quantity: 1,
              }),
            },
            { retryOnGatewayHtml: true }
          );
          done += 1;
          setProgress({ done, total: span });

          if (data.ok && Array.isArray(data.values) && data.values.length > 0) {
            const hit: SweptHit = {
              key: `${sweepTable}:${addr}`,
              table: sweepTable,
              address: addr,
              rawValue: data.values[0],
              latencyMs: data.latencyMs ?? 0,
              alreadyMapped: isMapped(sweepTable, addr),
            };
            setHits((prev) => [...prev, hit]);
            if (!hit.alreadyMapped) {
              setSelectedHits((prev) => new Set(prev).add(hit.key));
            }
          }
        }
      }
    } catch (err) {
      setSweepError(err instanceof Error ? err.message : 'Sweep failed.');
    } finally {
      setScanning(false);
    }
  };

  const handleAddSwept = () => {
    const now = Date.now();
    const toAdd: RegisterItem[] = hits
      .filter((h) => selectedHits.has(h.key) && !isMapped(h.table, h.address))
      .map((h) => {
        const isBit = h.table === 'coil' || h.table === 'discrete';
        return {
          id: `${h.table}-${h.address}-${now}`,
          table: h.table,
          address: h.address,
          name: `${TABLE_META[h.table].short}_${formatModbusAddress(h.table, h.address)}`,
          description: `Discovered via live ${TABLE_META[h.table].label} sweep`,
          format: isBit ? 'BIN' : 'UINT16',
          access: TABLE_META[h.table].access,
          rawValue: h.rawValue,
          wordHigh: h.wordHigh,
          hasValue: true,
          samples: [{ ts: now, raw: h.rawValue, wordHigh: h.wordHigh }],
          min: 0,
          max: isBit ? 1 : 65535,
          updatedAt: now,
          autoMapped: false,
          aliases: [`${TABLE_META[h.table].short.toLowerCase()}_${h.address}`],
        };
      });
    if (toAdd.length > 0) {
      onAddRegisters(toAdd);
      onClose();
    }
  };

  const handleAiLookup = async (e: FormEvent) => {
    e.preventDefault();
    const query = aiQuery.trim();
    if (query.length < 2) {
      setAiError('Enter a device or PLC model name (e.g. Eastron SDM120, Schneider PM5100).');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    setAiSummary('');
    setAiRegs([]);
    setAiSources([]);
    setSelectedAi(new Set());
    setTestStates({});

    try {
      const data = await fetchJson<{
        ok: boolean;
        error?: string;
        summary?: string;
        registers?: AiSuggestedRegister[];
        sources?: AiSource[];
      }>('/api/modbus/ai-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, notes: aiNotes.trim() }),
      });
      if (!data.ok) {
        setAiError(data.error ?? 'AI datasheet lookup failed.');
        return;
      }
      setAiSummary(data.summary ?? '');
      const list = Array.isArray(data.registers) ? data.registers : [];
      setAiRegs(list);
      setAiSources(Array.isArray(data.sources) ? data.sources : []);
      const initialSel = new Set<string>();
      list.forEach((r) => {
        if (!isMapped(r.table, r.address)) initialSel.add(`${r.table}:${r.address}`);
      });
      setSelectedAi(initialSel);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Network error calling AI lookup.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleTestAiReg = async (reg: AiSuggestedRegister) => {
    const key = `${reg.table}:${reg.address}`;
    setTestStates((prev) => ({ ...prev, [key]: { status: 'testing' } }));
    const qty = reg.format === 'FLOAT32' || reg.format === 'UINT32' ? 2 : 1;
    try {
      const data = await fetchJson<{
        ok: boolean;
        values?: number[];
        latencyMs?: number;
        error?: string;
      }>(
        '/api/modbus/read',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            host: profile.host,
            port: profile.port,
            unitId: profile.unitId,
            timeoutMs: profile.timeoutMs,
            fc: TABLE_META[reg.table].readFc,
            address: reg.address,
            quantity: qty,
          }),
        },
        { retryOnGatewayHtml: true }
      );
      if (!data.ok || !Array.isArray(data.values) || data.values.length === 0) {
        setTestStates((prev) => ({
          ...prev,
          [key]: { status: 'err', message: data.error ?? 'No response' },
        }));
        return;
      }
      const raw = data.values[0];
      const wordHigh = data.values.length > 1 ? data.values[1] : undefined;
      setTestStates((prev) => ({
        ...prev,
        [key]: {
          status: 'ok',
          rawValue: raw,
          wordHigh,
          message: `OK · ${formatHexWord(raw)} (${data.latencyMs ?? 0}ms)`,
        },
      }));
    } catch (err) {
      setTestStates((prev) => ({
        ...prev,
        [key]: {
          status: 'err',
          message: err instanceof Error ? err.message : 'Read error',
        },
      }));
    }
  };

  const handleAddAiSelected = () => {
    const now = Date.now();
    const toAdd: RegisterItem[] = aiRegs
      .filter((r) => selectedAi.has(`${r.table}:${r.address}`) && !isMapped(r.table, r.address))
      .map((r) => {
        const key = `${r.table}:${r.address}`;
        const tested = testStates[key];
        const hasVal = tested?.status === 'ok';
        const isBit = r.table === 'coil' || r.table === 'discrete';
        return {
          id: `${r.table}-${r.address}-${now}`,
          table: r.table,
          address: r.address,
          name: r.name,
          description: r.description || `Mapped from datasheet lookup (${aiQuery.trim()})`,
          unit: isBit ? undefined : r.unit,
          scale: isBit ? 1 : r.scale || 1,
          format: isBit ? 'BIN' : r.format,
          access: TABLE_META[r.table].access,
          rawValue: hasVal ? tested.rawValue : 0,
          wordHigh: hasVal ? tested.wordHigh : undefined,
          hasValue: hasVal,
          samples: hasVal ? [{ ts: now, raw: tested.rawValue, wordHigh: tested.wordHigh }] : [],
          min: 0,
          max: isBit ? 1 : 65535,
          updatedAt: hasVal ? now : null,
          autoMapped: false,
          aliases: [`${TABLE_META[r.table].short.toLowerCase()}_${r.address}`],
        };
      });
    if (toAdd.length > 0) {
      onAddRegisters(toAdd);
      onClose();
    }
  };

  const toggleKey = (setter: (fn: (prev: Set<string>) => Set<string>) => void, key: string) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="discover-modal-title"
        className="ms-card w-full max-w-[660px] max-h-[88vh] flex flex-col p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 mb-3.5 shrink-0">
          <div className="min-w-0">
            <h2 id="discover-modal-title" className="text-[17px] font-extrabold text-[var(--ms-text)] truncate">
              Discover Registers
            </h2>
            <div className="text-[11.5px] font-mono text-[var(--ms-muted)] truncate">
              {profile.host}:{profile.port} · Unit {profile.unitId}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close register discovery"
            className="p-1.5 rounded-[7px] hover:bg-[var(--ms-card-subtle)] cursor-pointer text-[var(--ms-muted)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 2-tab switcher */}
        <div className="grid grid-cols-2 gap-2 mb-4 shrink-0">
          <button
            type="button"
            onClick={() => setTab('sweep')}
            className={`h-9 rounded-[8px] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
              tab === 'sweep'
                ? 'bg-[#315eff] text-white border-2 border-[var(--ms-ink)] shadow-[2px_2px_0px_var(--ms-shadow-color)]'
                : 'bg-[var(--ms-card-subtle)] text-[var(--ms-muted)] border-2 border-transparent hover:text-[var(--ms-text)]'
            }`}
          >
            <Radar className="w-3.5 h-3.5" />
            <span>Live Address Sweep</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('ai')}
            className={`h-9 rounded-[8px] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
              tab === 'ai'
                ? 'bg-[#ffcf33] text-[#111111] border-2 border-[#111111] shadow-[2px_2px_0px_#111111]'
                : 'bg-[var(--ms-card-subtle)] text-[var(--ms-muted)] border-2 border-transparent hover:text-[var(--ms-text)]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Datasheet Lookup</span>
          </button>
        </div>

        {/* ---------- LIVE SWEEP TAB ---------- */}
        {tab === 'sweep' && (
          <div className="flex flex-col min-h-0 flex-1 space-y-3">
            <form onSubmit={handleStartSweep} className="grid grid-cols-2 sm:grid-cols-[1.2fr_76px_76px_110px_auto] gap-2 items-end shrink-0">
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">Table</label>
                <select
                  value={sweepTable}
                  disabled={scanning}
                  onChange={(e) => setSweepTable(e.target.value as RegisterTable)}
                  className="ms-input w-full h-9 px-2 text-xs font-bold cursor-pointer"
                >
                  <option value="holding">Holding (FC03)</option>
                  <option value="input">Input (FC04)</option>
                  <option value="coil">Coils (FC01)</option>
                  <option value="discrete">Discrete (FC02)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">Start</label>
                <input
                  type="text"
                  inputMode="numeric"
                  disabled={scanning}
                  value={sweepStart}
                  onChange={(e) => setSweepStart(e.target.value)}
                  className="ms-input w-full h-9 px-2 text-xs font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">End</label>
                <input
                  type="text"
                  inputMode="numeric"
                  disabled={scanning}
                  value={sweepEnd}
                  onChange={(e) => setSweepEnd(e.target.value)}
                  className="ms-input w-full h-9 px-2 text-xs font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">Probe Mode</label>
                <select
                  value={sweepMode}
                  disabled={scanning}
                  onChange={(e) => setSweepMode(e.target.value as 'single' | 'block')}
                  className="ms-input w-full h-9 px-2 text-xs font-bold cursor-pointer"
                >
                  <option value="single">1-by-1 Exact</option>
                  <option value="block">Block (10)</option>
                </select>
              </div>
              {scanning ? (
                <button
                  type="button"
                  onClick={() => {
                    abortRef.current = true;
                  }}
                  className="ms-btn ms-btn-yellow h-9 px-3 text-xs font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap col-span-2 sm:col-span-1"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  className="ms-btn ms-btn-blue h-9 px-3 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap col-span-2 sm:col-span-1"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Scan</span>
                </button>
              )}
            </form>

            {sweepError && (
              <div className="rounded-[8px] border-2 border-[var(--ms-ink)] bg-[#ffcf33]/25 dark:bg-[#ffcf33]/15 px-3 py-2 text-xs font-bold text-[var(--ms-text)] shrink-0">
                {sweepError}
              </div>
            )}

            {progress.total > 0 && (
              <div className="space-y-1 shrink-0">
                <div className="flex justify-between text-[11px] font-bold text-[var(--ms-muted)] tabular-nums">
                  <span>{scanning ? 'Scanning offsets...' : 'Sweep finished'}</span>
                  <span>
                    {progress.done}/{progress.total} · {hits.length} responding
                  </span>
                </div>
                <div className="h-2 rounded-full border-[1.5px] border-[var(--ms-ink)] bg-[var(--ms-card-subtle)] overflow-hidden">
                  <div
                    className="h-full bg-[#315eff] transition-all duration-150"
                    style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
                  />
                </div>
              </div>
            )}

            <div className="ms-scroll flex-1 min-h-[160px] max-h-[300px] overflow-y-auto rounded-[10px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card-subtle)] divide-y divide-[var(--ms-ink)]">
              {hits.length === 0 ? (
                <div className="p-8 text-center text-xs font-semibold text-[var(--ms-muted)]">
                  {scanning
                    ? 'Waiting for responding addresses...'
                    : 'Probes real Modbus addresses and lists only offsets that answer without exception.'}
                </div>
              ) : (
                hits.map((h) => {
                  const mapped = h.alreadyMapped || isMapped(h.table, h.address);
                  const checked = selectedHits.has(h.key);
                  return (
                    <label
                      key={h.key}
                      className={`flex items-center justify-between gap-3 px-3 py-2 text-xs ${
                        mapped ? 'opacity-65 cursor-default' : 'cursor-pointer hover:bg-[var(--ms-row-active)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          disabled={mapped}
                          checked={mapped ? false : checked}
                          onChange={() => toggleKey(setSelectedHits, h.key)}
                          className="accent-[#315eff] w-3.5 h-3.5 shrink-0"
                        />
                        <span className="font-extrabold text-[var(--ms-text)] tabular-nums shrink-0">
                          {formatModbusAddress(h.table, h.address)}
                        </span>
                        <span className="text-[var(--ms-muted)] tabular-nums truncate">
                          offset {h.address} · {h.latencyMs}ms
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 tabular-nums font-mono font-bold text-[var(--ms-text)]">
                        <span>
                          {h.table === 'coil' || h.table === 'discrete'
                            ? h.rawValue
                              ? 'ON (1)'
                              : 'OFF (0)'
                            : `${h.rawValue} (${formatHexWord(h.rawValue)})`}
                        </span>
                        {mapped && (
                          <span className="font-sans text-[10px] font-extrabold text-[var(--ms-muted)]">
                            Mapped
                          </span>
                        )}
                      </div>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 shrink-0">
              <span className="text-[11.5px] font-bold text-[var(--ms-muted)] tabular-nums">
                {selectedHits.size} new selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="ms-btn ms-btn-surface h-9 px-3.5 text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={selectedHits.size === 0}
                  onClick={handleAddSwept}
                  className="ms-btn ms-btn-blue h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-extrabold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Selected</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ---------- AI DATASHEET TAB ---------- */}
        {tab === 'ai' && (
          <div className="flex flex-col min-h-0 flex-1 space-y-3">
            <form onSubmit={handleAiLookup} className="space-y-2 shrink-0">
              <div className="grid grid-cols-1 sm:grid-cols-[1.2fr_1fr_auto] gap-2">
                <input
                  type="text"
                  value={aiQuery}
                  onChange={(e) => setAiQuery(e.target.value)}
                  placeholder="Device model (e.g. Eastron SDM120, Schneider PM5100)"
                  className="ms-input h-9 px-3 text-xs"
                />
                <input
                  type="text"
                  value={aiNotes}
                  onChange={(e) => setAiNotes(e.target.value)}
                  placeholder="Optional focus (e.g. voltage, current, power)"
                  className="ms-input h-9 px-3 text-xs"
                />
                <button
                  type="submit"
                  disabled={aiLoading}
                  className="ms-btn ms-btn-blue h-9 px-3.5 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {aiLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>{aiLoading ? 'Searching...' : 'Lookup'}</span>
                </button>
              </div>
            </form>

            {aiError && (
              <div className="rounded-[8px] border-2 border-[var(--ms-ink)] bg-[#ffcf33]/25 dark:bg-[#ffcf33]/15 px-3 py-2 text-xs font-bold text-[var(--ms-text)] shrink-0">
                {aiError}
              </div>
            )}

            {aiSummary && (
              <div className="rounded-[8px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card-subtle)] px-3 py-2 text-xs text-[var(--ms-text)] leading-relaxed shrink-0">
                {aiSummary}
              </div>
            )}

            <div className="ms-scroll flex-1 min-h-[150px] max-h-[260px] overflow-y-auto rounded-[10px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card-subtle)] divide-y divide-[var(--ms-ink)]">
              {aiRegs.length === 0 ? (
                <div className="p-8 text-center text-xs font-semibold text-[var(--ms-muted)]">
                  {aiLoading
                    ? 'Searching public manuals and Modbus register tables...'
                    : 'Enter a gateway, power meter, VFD, or PLC model to look up documented Modbus registers and verify them against your live target.'}
                </div>
              ) : (
                aiRegs.map((r) => {
                  const key = `${r.table}:${r.address}`;
                  const mapped = isMapped(r.table, r.address);
                  const checked = selectedAi.has(key);
                  const test = testStates[key];
                  return (
                    <div
                      key={key}
                      className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[var(--ms-row-active)]"
                    >
                      <label
                        className={`flex items-start gap-2.5 min-w-0 flex-1 ${
                          mapped ? 'opacity-65 cursor-default' : 'cursor-pointer'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={mapped}
                          checked={mapped ? false : checked}
                          onChange={() => toggleKey(setSelectedAi, key)}
                          className="accent-[#315eff] w-3.5 h-3.5 mt-0.5 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-extrabold text-[var(--ms-text)] truncate">
                            {r.name}{' '}
                            <span className="font-mono font-semibold text-[var(--ms-muted)]">
                              · {TABLE_META[r.table].short} {r.address} ({formatModbusAddress(r.table, r.address)}) · {r.format}
                              {r.unit ? ` · ${r.unit}` : ''}
                            </span>
                          </div>
                          {r.description && (
                            <div className="text-[11px] text-[var(--ms-muted)] truncate">
                              {r.description}
                            </div>
                          )}
                          {test?.status === 'ok' && (
                            <div className="text-[11px] font-bold text-[#315eff] dark:text-[#ffcf33] inline-flex items-center gap-1 mt-0.5">
                              <Check className="w-3 h-3" />
                              <span>{test.message}</span>
                            </div>
                          )}
                          {test?.status === 'err' && (
                            <div className="text-[11px] font-bold text-[var(--ms-text)] mt-0.5">
                              Test ERR: {test.message}
                            </div>
                          )}
                        </div>
                      </label>

                      <div className="flex items-center gap-1.5 shrink-0 pl-6 sm:pl-0">
                        {mapped && (
                          <span className="text-[10px] font-extrabold text-[var(--ms-muted)]">Mapped</span>
                        )}
                        <button
                          type="button"
                          disabled={test?.status === 'testing'}
                          onClick={() => void handleTestAiReg(r)}
                          className="ms-btn ms-btn-surface h-7 px-2 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                        >
                          {test?.status === 'testing' ? 'Testing...' : 'Test'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {aiSources.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] shrink-0">
                <span className="font-bold text-[var(--ms-muted)]">Sources:</span>
                {aiSources.map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 font-semibold text-[#315eff] dark:text-[#ffcf33] hover:underline truncate max-w-[200px]"
                  >
                    <span className="truncate">{src.title}</span>
                    <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                  </a>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1 shrink-0">
              <span className="text-[11.5px] font-bold text-[var(--ms-muted)] tabular-nums">
                {selectedAi.size} new selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="ms-btn ms-btn-surface h-9 px-3.5 text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={selectedAi.size === 0}
                  onClick={handleAddAiSelected}
                  className="ms-btn ms-btn-blue h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-extrabold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Selected</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
