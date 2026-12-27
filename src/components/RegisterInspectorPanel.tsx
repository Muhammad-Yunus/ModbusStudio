import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileJson,
  Gauge,
  Grid3X3,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ByteOrder,
  DataFormat,
  PacketLogEntry,
  RegisterItem,
  ServerLogEntry,
} from '../lib/modbusTypes';
import { fetchJson } from '../lib/apiClient';
import {
  TABLE_META,
  buildPreviewTxHex,
  encodeWriteInput,
  formatHexOffset,
  formatHexWord,
  formatModbusAddress,
  formatRegisterValue,
  formatShortNumericValue,
  formatTimeClock,
  toSigned16,
} from '../lib/modbusFormat';
import { RockerSwitch } from './RockerSwitch';
import { RegisterChart } from './RegisterChart';

export type InspectorTab = 'inspect' | 'export';
type ScopeMode = 'trend' | 'bits' | 'gauge';
type MonitorView = 'frames' | 'server';

interface RegisterInspectorPanelProps {
  selected: RegisterItem | null;
  registersCount: number;
  unitId: number;
  byteOrder: ByteOrder;
  pollIntervalMs: number;
  pollCount: number;
  lastLatencyMs: number | null;
  lastError: string | null;
  isPolling: boolean;
  isDemoMode: boolean;
  activeTab: InspectorTab;
  packetLog: PacketLogEntry[];
  onTabChange: (tab: InspectorTab) => void;
  onFormatChange: (id: string, format: DataFormat) => void;
  onByteOrderChange: (order: ByteOrder) => void;
  onTogglePolling: () => void;
  onPrevRegister: () => void;
  onNextRegister: () => void;
  onWriteHolding: (item: RegisterItem, input: string | number, overrideFc?: 6 | 16, overrideWords?: number[]) => void;
  onForceCoil: (item: RegisterItem, on: boolean) => void;
  onPulseCoil: (item: RegisterItem) => void;
  onCopyText: (text: string, label: string) => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onClearLog: () => void;
  onResetDemo: () => void;
}

const BYTE_ORDERS: ByteOrder[] = ['AB CD', 'CD AB', 'BA DC', 'DC BA'];
const FORMAT_BUTTONS: DataFormat[] = ['UINT16', 'INT16', 'HEX', 'BIN', 'FLOAT32', 'UINT32'];

export function RegisterInspectorPanel({
  selected,
  registersCount,
  unitId,
  byteOrder,
  pollIntervalMs,
  pollCount,
  lastLatencyMs,
  lastError,
  isPolling,
  isDemoMode,
  activeTab,
  packetLog,
  onTabChange,
  onFormatChange,
  onByteOrderChange,
  onTogglePolling,
  onPrevRegister,
  onNextRegister,
  onWriteHolding,
  onForceCoil,
  onPulseCoil,
  onCopyText,
  onExportCsv,
  onExportJson,
  onImportJson,
  onClearLog,
  onResetDemo,
}: RegisterInspectorPanelProps) {
  const [scopeMode, setScopeMode] = useState<ScopeMode>('trend');
  const [writeInput, setWriteInput] = useState('');
  const [writeError, setWriteError] = useState<string | null>(null);
  const [logFilter, setLogFilter] = useState<'ALL' | 'TX' | 'RX' | 'ERR'>('ALL');
  const [monitorView, setMonitorView] = useState<MonitorView>('frames');
  const [serverLogs, setServerLogs] = useState<ServerLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const fetchServerLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const data = await fetchJson<{ ok: boolean; logs?: ServerLogEntry[] }>(
        '/api/modbus/logs?limit=100'
      );
      if (data.ok && Array.isArray(data.logs)) {
        setServerLogs(data.logs);
      }
    } catch {
      // Ignore fetch failure cleanly
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'export' && monitorView === 'server') {
      void fetchServerLogs();
    }
  }, [activeTab, monitorView, fetchServerLogs]);

  useEffect(() => {
    if (!selected) return;
    setWriteError(null);
    if (selected.table === 'coil' || selected.table === 'discrete') {
      setWriteInput(selected.hasValue ? String(selected.rawValue ? 1 : 0) : '');
    } else if (!selected.hasValue) {
      setWriteInput('');
    } else if (selected.format === 'INT16') {
      setWriteInput(String(toSigned16(selected.rawValue)));
    } else if (selected.format === 'FLOAT32' || selected.format === 'UINT32') {
      setWriteInput(formatShortNumericValue(selected, byteOrder));
    } else if (selected.format === 'HEX') {
      setWriteInput(formatHexWord(selected.rawValue));
    } else {
      setWriteInput(String(selected.rawValue));
    }
  }, [selected?.id, selected?.format, selected?.table, selected?.hasValue, byteOrder]);

  const cycleByteOrder = () => {
    const idx = BYTE_ORDERS.indexOf(byteOrder);
    onByteOrderChange(BYTE_ORDERS[(idx + 1) % BYTE_ORDERS.length]);
  };

  const handleBitToggle = (bitIndex: number) => {
    if (!selected || selected.table !== 'holding' || !selected.hasValue) return;
    const nextVal = (selected.rawValue ^ (1 << bitIndex)) & 0xffff;
    setWriteInput(String(nextVal));
    onWriteHolding(selected, nextVal, 6, [nextVal]);
  };

  const handleApplyWrite = () => {
    if (!selected || selected.table !== 'holding') return;
    const encoded = encodeWriteInput(writeInput, selected.format, byteOrder);
    if (!encoded.ok) {
      setWriteError(encoded.error);
      return;
    }
    setWriteError(null);
    onWriteHolding(selected, writeInput, encoded.fc, encoded.values);
  };

  const filteredLog = packetLog.filter((entry) =>
    logFilter === 'ALL' ? true : entry.direction === logFilter
  );

  // Build truthful TX ADU frame preview based on real format/FC
  let previewTx = '';
  let writeButtonLabel = 'Write FC06';
  if (selected) {
    if (selected.table === 'coil') {
      previewTx = buildPreviewTxHex(
        unitId,
        5,
        selected.address,
        [selected.rawValue ? 0xff00 : 0x0000],
        Math.max(1, pollCount + 1)
      );
    } else if (selected.table === 'holding') {
      const encoded = encodeWriteInput(writeInput, selected.format, byteOrder);
      if (encoded.ok) {
        writeButtonLabel = encoded.fc === 16 ? 'Write FC16' : 'Write FC06';
        previewTx = buildPreviewTxHex(unitId, encoded.fc, selected.address, encoded.values, Math.max(1, pollCount + 1));
      } else {
        previewTx = buildPreviewTxHex(unitId, 6, selected.address, [selected.rawValue], Math.max(1, pollCount + 1));
      }
    } else {
      previewTx = buildPreviewTxHex(
        unitId,
        TABLE_META[selected.table].readFc,
        selected.address,
        [1],
        Math.max(1, pollCount + 1)
      );
    }
  }

  return (
    <aside className="ms-card p-4 sm:p-5 flex flex-col min-w-0">
      {/* Top 2-Tab Switcher */}
      <div className="grid grid-cols-2 gap-2.5 mb-4">
        <button
          type="button"
          onClick={() => onTabChange('inspect')}
          className={`px-3 py-2 text-[13px] font-extrabold rounded-[8px] transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'inspect'
              ? 'bg-[var(--ms-card)] text-[var(--ms-text)] border-2 border-[var(--ms-ink)] shadow-[2px_2px_0px_var(--ms-shadow-color)]'
              : 'bg-transparent text-[var(--ms-muted)] hover:text-[var(--ms-text)] hover:bg-[var(--ms-card-subtle)] border-2 border-transparent'
          }`}
        >
          Inspect
        </button>
        <button
          type="button"
          onClick={() => onTabChange('export')}
          className={`px-3 py-2 text-[13px] font-extrabold rounded-[8px] transition-all cursor-pointer whitespace-nowrap tabular-nums ${
            activeTab === 'export'
              ? 'bg-[var(--ms-card)] text-[var(--ms-text)] border-2 border-[var(--ms-ink)] shadow-[2px_2px_0px_var(--ms-shadow-color)]'
              : 'bg-transparent text-[var(--ms-muted)] hover:text-[var(--ms-text)] hover:bg-[var(--ms-card-subtle)] border-2 border-transparent'
          }`}
        >
          Export <span className="font-bold text-[#315eff] dark:text-[#86b0ff]">{registersCount} ready</span>
        </button>
      </div>

      {/* ---------- INSPECT TAB ---------- */}
      {activeTab === 'inspect' && (
        <>
          {!selected ? (
            <div className="py-16 text-center text-sm font-medium text-[var(--ms-muted)]">
              Select a register from the explorer to inspect live readings, decode bits, or send write commands.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Header: Name + subtitle + Copy button */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-[16.5px] font-extrabold text-[var(--ms-text)] truncate">
                    {selected.name}
                  </h2>
                  <p className="text-[12px] text-[var(--ms-muted)] font-medium mt-0.5 truncate tabular-nums">
                    {TABLE_META[selected.table].label} · FC0{TABLE_META[selected.table].readFc} →{' '}
                    {formatHexOffset(selected.address)} ({formatModbusAddress(selected.table, selected.address)})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onCopyText(
                      `${selected.name}=${formatRegisterValue(selected, undefined, byteOrder)} (${selected.hasValue ? formatHexWord(selected.rawValue) : 'no data'})`,
                      'Register reading copied'
                    )
                  }
                  className="ms-btn ms-btn-surface h-8 inline-flex items-center gap-1.5 px-2.5 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </button>
              </div>

              {/* Checkered Scope Preview Box */}
              <div className="relative rounded-[10px] border-2 border-[var(--ms-ink)] ms-scope-grid min-h-[188px] overflow-hidden flex items-center justify-center">
                {/* Floating top-left readout chip */}
                <div className="absolute top-2.5 left-2.5 z-10 bg-[var(--ms-card)] border-2 border-[var(--ms-ink)] rounded-[7px] px-2 py-0.5 text-[11px] font-extrabold text-[var(--ms-text)] tabular-nums shadow-[2px_2px_0px_var(--ms-shadow-color)]">
                  {!selected.hasValue
                    ? `${TABLE_META[selected.table].short} · NO DATA`
                    : selected.table === 'coil' || selected.table === 'discrete'
                    ? `${TABLE_META[selected.table].short} · ${selected.rawValue ? 'ON (1)' : 'OFF (0)'}`
                    : `${selected.format} · ${formatHexWord(selected.rawValue)} (${formatShortNumericValue(selected, byteOrder)})`}
                </div>

                {/* Scope body */}
                {scopeMode === 'trend' && <RegisterChart item={selected} byteOrder={byteOrder} />}

                {scopeMode === 'bits' && (
                  <div className="w-full px-3 pt-11 pb-12">
                    <div className="grid grid-cols-8 gap-1.5">
                      {Array.from({ length: 16 }, (_, i) => {
                        const bitIdx = 15 - i;
                        const isOn = selected.hasValue && ((selected.rawValue >> bitIdx) & 1) === 1;
                        const writable = selected.table === 'holding' && selected.hasValue;
                        return (
                          <button
                            key={bitIdx}
                            type="button"
                            disabled={!writable}
                            onClick={() => handleBitToggle(bitIdx)}
                            title={`Bit ${bitIdx}${writable ? ' — click to toggle & write' : ''}`}
                            className={`h-10 rounded-[6px] border-2 flex flex-col items-center justify-center tabular-nums transition-colors ${
                              writable ? 'cursor-pointer' : 'cursor-default opacity-70'
                            } ${
                              isOn
                                ? 'bg-[#315eff] text-white border-[#111111]'
                                : 'bg-[var(--ms-card)] text-[var(--ms-text)] border-[var(--ms-ink)] hover:bg-[var(--ms-row-active)]'
                            }`}
                          >
                            <span className="text-[9px] font-bold leading-none opacity-75">b{bitIdx}</span>
                            <span className="text-xs font-extrabold leading-tight">
                              {selected.hasValue ? (isOn ? '1' : '0') : '—'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {scopeMode === 'gauge' && (
                  <div className="w-full px-5 pt-10 pb-12 text-center">
                    <div className="text-[32px] font-extrabold tabular-nums text-[var(--ms-text)] leading-none mb-2">
                      {formatRegisterValue(selected, undefined, byteOrder)}
                    </div>
                    <div className="text-xs font-medium text-[var(--ms-muted)] mb-3 line-clamp-1">
                      {selected.description}
                    </div>
                    {!selected.hasValue ? (
                      <span className="text-xs font-bold text-[var(--ms-muted)]">No live RX value yet</span>
                    ) : selected.table === 'coil' || selected.table === 'discrete' ? (
                      <div className="inline-flex items-center gap-2.5 px-3 py-1 rounded-[8px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card)] shadow-[2px_2px_0px_var(--ms-shadow-color)] text-xs font-extrabold">
                        <span
                          className={`w-2.5 h-2.5 rounded-full border-[1.5px] border-[#111111] ${
                            selected.rawValue ? 'bg-[#ffcf33]' : 'bg-[var(--ms-card-subtle)]'
                          }`}
                        />
                        <span>{selected.rawValue ? 'ENERGIZED / HIGH (1)' : 'DE-ENERGIZED / LOW (0)'}</span>
                      </div>
                    ) : (
                      <div className="max-w-[300px] mx-auto">
                        <div className="h-4 rounded-[6px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card)] overflow-hidden p-0.5">
                          <div
                            className="h-full rounded-[3px] bg-[#315eff] transition-all duration-200"
                            style={{
                              width: `${Math.max(
                                2,
                                Math.min(
                                  100,
                                  ((selected.rawValue - (selected.min ?? 0)) /
                                    Math.max(1, (selected.max ?? 65535) - (selected.min ?? 0))) *
                                    100
                                )
                              )}%`,
                            }}
                          />
                        </div>
                        <div className="flex justify-between text-[11px] font-bold text-[var(--ms-muted)] mt-1 tabular-nums">
                          <span>min {selected.min ?? 0}</span>
                          <span>max {selected.max ?? 65535}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Bottom-right floating mini toolbar */}
                <div className="absolute bottom-2 right-2 z-10 inline-flex items-center gap-1 bg-[var(--ms-card)] border-2 border-[var(--ms-ink)] rounded-[8px] p-0.5 shadow-[2px_2px_0px_var(--ms-shadow-color)]">
                  <button
                    type="button"
                    onClick={() => setScopeMode('trend')}
                    className={`px-2 py-1 rounded-[5px] text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                      scopeMode === 'trend'
                        ? 'bg-[#315eff] text-white'
                        : 'text-[var(--ms-muted)] hover:text-[var(--ms-text)]'
                    }`}
                  >
                    <Activity className="w-3 h-3" />
                    <span>Trend</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScopeMode('bits')}
                    className={`px-2 py-1 rounded-[5px] text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                      scopeMode === 'bits'
                        ? 'bg-[#315eff] text-white'
                        : 'text-[var(--ms-muted)] hover:text-[var(--ms-text)]'
                    }`}
                  >
                    <Grid3X3 className="w-3 h-3" />
                    <span>Bits</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScopeMode('gauge')}
                    className={`px-2 py-1 rounded-[5px] text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                      scopeMode === 'gauge'
                        ? 'bg-[#315eff] text-white'
                        : 'text-[var(--ms-muted)] hover:text-[var(--ms-text)]'
                    }`}
                  >
                    <Gauge className="w-3 h-3" />
                    <span>Read</span>
                  </button>
                </div>
              </div>

              {/* Data Format selector row */}
              {selected.table !== 'coil' && selected.table !== 'discrete' && (
                <div>
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-extrabold text-[var(--ms-text)]">Data Format</span>
                    <button
                      type="button"
                      onClick={cycleByteOrder}
                      title="Click to swap 32-bit word/byte order"
                      className="text-[11.5px] font-extrabold text-[#315eff] dark:text-[#86b0ff] hover:underline cursor-pointer tabular-nums"
                    >
                      order: {byteOrder}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {FORMAT_BUTTONS.map((fmt) => {
                      const active = selected.format === fmt;
                      return (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => onFormatChange(selected.id, fmt)}
                          className={`px-2.5 py-1 text-[11.5px] font-extrabold rounded-[7px] cursor-pointer transition-all whitespace-nowrap border-2 ${
                            active
                              ? 'bg-[#315eff] text-white border-[var(--ms-ink)] shadow-[2px_2px_0px_var(--ms-shadow-color)]'
                              : 'bg-[var(--ms-card)] text-[var(--ms-text)] border-[var(--ms-ink)] hover:bg-[var(--ms-card-subtle)]'
                          }`}
                        >
                          {fmt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Polling Transport Bar */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onTogglePolling}
                      title={isPolling ? 'Pause Auto Poll' : 'Start Auto Poll'}
                      className={`ms-btn w-8 h-8 inline-flex items-center justify-center cursor-pointer ${
                        isPolling ? 'ms-btn-blue' : 'ms-btn-surface'
                      }`}
                    >
                      {isPolling ? (
                        <Pause className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={onPrevRegister}
                      aria-label="Previous register"
                      className="ms-btn ms-btn-surface w-8 h-8 inline-flex items-center justify-center cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={onNextRegister}
                      aria-label="Next register"
                      className="ms-btn ms-btn-surface w-8 h-8 inline-flex items-center justify-center cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="text-[12px] font-semibold tabular-nums text-[var(--ms-muted)] text-right truncate">
                    {pollCount} polls · {pollIntervalMs} ms
                    {lastLatencyMs !== null ? ` · ${lastLatencyMs} ms RTT` : ''}
                  </div>
                </div>

                {/* 8-segment poll activity progress bar */}
                <div className="grid grid-cols-8 gap-1.5">
                  {Array.from({ length: 8 }, (_, idx) => {
                    const activeIdx = pollCount % 8;
                    const filled = isPolling && pollCount > 0 && idx === activeIdx;
                    return (
                      <div
                        key={idx}
                        className={`h-2 rounded-full border-[1.5px] border-[var(--ms-ink)] transition-colors ${
                          filled ? 'bg-[#315eff]' : 'bg-[var(--ms-card-subtle)]'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Set Control Panel */}
              <div className="pt-3 border-t-2 border-[var(--ms-ink)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-[13px] font-extrabold text-[var(--ms-text)]">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#315eff]" />
                    <span>Set Control</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCopyText(previewTx, 'TX Modbus frame copied')}
                    className="ms-btn ms-btn-surface h-7 inline-flex items-center gap-1 px-2.5 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Copy TX</span>
                  </button>
                </div>

                {selected.table === 'coil' && (
                  <div className="flex items-center justify-between gap-3 p-2.5 rounded-[10px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card-subtle)]">
                    <div className="flex items-center gap-2.5">
                      <RockerSwitch
                        size="md"
                        checked={Boolean(selected.rawValue)}
                        label={`Switch coil ${selected.name}`}
                        onChange={(next) => onForceCoil(selected, next)}
                      />
                      <div className="text-xs">
                        <div className="font-extrabold text-[var(--ms-text)]">
                          {selected.hasValue
                            ? selected.rawValue
                              ? 'Coil ON (0xFF00)'
                              : 'Coil OFF (0x0000)'
                            : 'State Unknown'}
                        </div>
                        <div className="text-[11px] text-[var(--ms-muted)] font-medium">
                          FC05 Write Single Coil
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onPulseCoil(selected)}
                      className="ms-btn ms-btn-yellow h-8 px-3 text-xs font-extrabold cursor-pointer whitespace-nowrap"
                    >
                      Pulse 500ms
                    </button>
                  </div>
                )}

                {selected.table === 'holding' && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={writeInput}
                        onChange={(e) => {
                          setWriteInput(e.target.value);
                          setWriteError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleApplyWrite();
                        }}
                        placeholder={
                          selected.format === 'FLOAT32'
                            ? 'Float (e.g. 142.5)'
                            : selected.format === 'INT16'
                            ? 'Signed (e.g. -50)'
                            : 'Value (e.g. 1500 or 0x05DC)'
                        }
                        className="ms-input flex-1 min-w-0 h-9 px-2.5 text-[13px] font-bold tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={handleApplyWrite}
                        className="ms-btn ms-btn-blue h-9 inline-flex items-center gap-1.5 px-3 text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{writeButtonLabel}</span>
                      </button>
                    </div>
                    {writeError && (
                      <div className="text-[11px] font-bold text-[#dc2626] dark:text-[#fca5a5]">
                        {writeError}
                      </div>
                    )}
                    {selected.format !== 'FLOAT32' && selected.format !== 'UINT32' && selected.hasValue && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const next = Math.max(0, selected.rawValue - 50);
                            setWriteInput(String(selected.format === 'INT16' ? toSigned16(next) : next));
                            onWriteHolding(selected, next, 6, [next]);
                          }}
                          className="ms-btn ms-btn-surface h-7 px-2.5 text-[11px] font-extrabold tabular-nums cursor-pointer"
                        >
                          -50
                        </button>
                        <input
                          type="range"
                          aria-label={`Adjust ${selected.name}`}
                          min={selected.min ?? 0}
                          max={selected.max ?? 5000}
                          value={Math.min(selected.max ?? 5000, Math.max(selected.min ?? 0, selected.rawValue))}
                          onChange={(e) => setWriteInput(e.target.value)}
                          onMouseUp={handleApplyWrite}
                          onTouchEnd={handleApplyWrite}
                          className="flex-1 accent-[#315eff] cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = Math.min(65535, selected.rawValue + 50);
                            setWriteInput(String(selected.format === 'INT16' ? toSigned16(next) : next));
                            onWriteHolding(selected, next, 6, [next]);
                          }}
                          className="ms-btn ms-btn-surface h-7 px-2.5 text-[11px] font-extrabold tabular-nums cursor-pointer"
                        >
                          +50
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {(selected.table === 'input' || selected.table === 'discrete') && (
                  <div className="rounded-[8px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card-subtle)] px-3 py-2 text-xs font-semibold text-[var(--ms-muted)]">
                    Read-only register table ({TABLE_META[selected.table].label}). Writes are disabled by Modbus specification.
                  </div>
                )}

                {/* TX ADU frame preview bar */}
                <div className="rounded-[8px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card-subtle)] px-2.5 py-2 text-[11px] text-[var(--ms-text)] truncate tabular-nums">
                  <span className="font-extrabold text-[#315eff] dark:text-[#ffcf33] mr-1.5">TX</span>
                  <span className="font-mono font-semibold">{previewTx}</span>
                </div>
              </div>

              {/* Bottom 2-column Metadata (strictly real values — zero hardcoded latency!) */}
              <div className="grid grid-cols-2 gap-3 pt-2 border-t-2 border-[var(--ms-ink)] text-xs">
                <div>
                  <div className="text-[var(--ms-muted)] font-semibold mb-0.5">Raw Word / Signed</div>
                  <div className="font-extrabold text-[var(--ms-text)] tabular-nums">
                    {selected.hasValue
                      ? `${formatHexWord(selected.rawValue)} · ${toSigned16(selected.rawValue)}`
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--ms-muted)] font-semibold mb-0.5">Last Response</div>
                  <div
                    title={lastError ?? undefined}
                    className={`font-extrabold tabular-nums truncate ${
                      lastError ? 'text-[#dc2626] dark:text-[#ffcf33]' : 'text-[var(--ms-text)]'
                    }`}
                  >
                    {lastError
                      ? `ERR · ${lastError}`
                      : lastLatencyMs !== null
                      ? `RX OK · ${lastLatencyMs} ms`
                      : 'No data yet'}
                  </div>
                </div>
              </div>

              {selected.aliases && selected.aliases.length > 0 && (
                <div className="pt-1 text-xs">
                  <div className="text-[var(--ms-muted)] font-semibold mb-1.5">
                    Aliases ({selected.aliases.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-bold text-[var(--ms-text)]">
                    {selected.aliases.map((alias) => (
                      <span
                        key={alias}
                        className="px-2 py-0.5 rounded-[6px] bg-[var(--ms-card-subtle)] border-[1.5px] border-[var(--ms-ink)]"
                      >
                        {alias}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ---------- EXPORT & BUS / SERVER LOG TAB ---------- */}
      {activeTab === 'export' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onExportCsv}
              className="ms-btn ms-btn-blue h-9 inline-flex items-center justify-center gap-1.5 text-xs font-extrabold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={onExportJson}
              className="ms-btn ms-btn-surface h-9 inline-flex items-center justify-center gap-1.5 text-xs font-extrabold cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="ms-btn ms-btn-surface h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-extrabold cursor-pointer flex-1">
              <Upload className="w-3.5 h-3.5" />
              <span>Import JSON Map</span>
              <input
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportJson(file);
                  e.target.value = '';
                }}
              />
            </label>
            {isDemoMode && (
              <button
                type="button"
                onClick={onResetDemo}
                className="ms-btn ms-btn-yellow h-9 inline-flex items-center gap-1.5 px-3 text-xs font-extrabold cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Demo</span>
              </button>
            )}
          </div>

          {/* Bus Monitor / Server Trace switcher */}
          <div className="pt-3 border-t-2 border-[var(--ms-ink)]">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMonitorView('frames')}
                  className={`px-2.5 py-1 text-xs font-extrabold rounded-[7px] border-2 cursor-pointer ${
                    monitorView === 'frames'
                      ? 'bg-[#315eff] text-white border-[var(--ms-ink)] shadow-[2px_2px_0px_var(--ms-shadow-color)]'
                      : 'bg-[var(--ms-card)] text-[var(--ms-text)] border-[var(--ms-ink)]'
                  }`}
                >
                  Bus Frames ({filteredLog.length})
                </button>
                <button
                  type="button"
                  onClick={() => setMonitorView('server')}
                  className={`px-2.5 py-1 text-xs font-extrabold rounded-[7px] border-2 cursor-pointer ${
                    monitorView === 'server'
                      ? 'bg-[#315eff] text-white border-[var(--ms-ink)] shadow-[2px_2px_0px_var(--ms-shadow-color)]'
                      : 'bg-[var(--ms-card)] text-[var(--ms-text)] border-[var(--ms-ink)]'
                  }`}
                >
                  Server Trace
                </button>
              </div>

              {monitorView === 'frames' ? (
                <button
                  type="button"
                  onClick={onClearLog}
                  className="ms-btn ms-btn-surface h-7 inline-flex items-center gap-1 px-2 text-[11px] font-bold cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void fetchServerLogs()}
                  disabled={loadingLogs}
                  className="ms-btn ms-btn-surface h-7 inline-flex items-center gap-1 px-2 text-[11px] font-bold cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingLogs ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              )}
            </div>

            {monitorView === 'frames' && (
              <>
                <div className="flex items-center gap-1.5 mb-3">
                  {(['ALL', 'TX', 'RX', 'ERR'] as const).map((f) => {
                    const active = logFilter === f;
                    return (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setLogFilter(f)}
                        className={`px-2.5 py-1 text-[11px] font-extrabold rounded-[7px] cursor-pointer border-2 transition-all ${
                          active
                            ? 'bg-[#ffcf33] text-[#111111] border-[#111111] shadow-[2px_2px_0px_#111111]'
                            : 'bg-[var(--ms-card)] text-[var(--ms-text)] border-[var(--ms-ink)] hover:bg-[var(--ms-card-subtle)]'
                        }`}
                      >
                        {f}
                      </button>
                    );
                  })}
                </div>

                <div className="ms-scroll rounded-[10px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card-subtle)] max-h-[380px] overflow-y-auto p-2 space-y-2">
                  {filteredLog.length === 0 ? (
                    <div className="p-6 text-center text-xs font-semibold text-[var(--ms-muted)]">
                      No frames recorded yet. Click Read or Auto Poll to capture live Modbus TCP traffic.
                    </div>
                  ) : (
                    filteredLog.map((entry) => {
                      const badgeStyle =
                        entry.direction === 'TX'
                          ? 'bg-[#315eff] text-white border-[#111111]'
                          : entry.direction === 'RX'
                          ? 'bg-[#ffcf33] text-[#111111] border-[#111111]'
                          : 'bg-[#111111] text-[#ffcf33] border-[#111111]';

                      return (
                        <div
                          key={entry.id}
                          className="rounded-[9px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card)] shadow-[2px_2px_0px_var(--ms-shadow-color)] overflow-hidden"
                        >
                          <div className="px-2.5 py-2 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`px-1.5 py-0.5 rounded-[5px] border-[1.5px] font-extrabold text-[10px] tracking-wide shrink-0 leading-none ${badgeStyle}`}
                              >
                                {entry.direction}
                              </span>
                              <span className="text-[12px] font-extrabold text-[var(--ms-text)] truncate">
                                {entry.summary}
                              </span>
                            </div>
                            <span className="text-[10.5px] font-bold text-[var(--ms-muted)] shrink-0 tabular-nums">
                              {formatTimeClock(entry.timestamp)}
                              {entry.latencyMs !== undefined ? ` · ${entry.latencyMs}ms` : ''}
                            </span>
                          </div>
                          {entry.hex && (
                            <div className="px-2.5 py-1.5 border-t-[1.5px] border-[var(--ms-ink)] bg-[var(--ms-row-active)] font-mono text-[10.5px] font-semibold text-[var(--ms-text)] break-all leading-snug">
                              {entry.hex}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}

            {monitorView === 'server' && (
              <div className="ms-scroll rounded-[10px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card-subtle)] max-h-[410px] overflow-y-auto p-2 space-y-2">
                {serverLogs.length === 0 ? (
                  <div className="p-6 text-center text-xs font-semibold text-[var(--ms-muted)]">
                    No server trace events recorded yet.
                  </div>
                ) : (
                  serverLogs.map((log) => {
                    const badgeStyle =
                      log.level === 'ERROR'
                        ? 'bg-[#111111] text-[#ffcf33] border-[#111111]'
                        : log.level === 'WARN'
                        ? 'bg-[#ffcf33] text-[#111111] border-[#111111]'
                        : 'bg-[#315eff] text-white border-[#111111]';

                    return (
                      <div
                        key={log.id}
                        className="rounded-[9px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card)] shadow-[2px_2px_0px_var(--ms-shadow-color)] p-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`px-1.5 py-0.5 rounded-[5px] border-[1.5px] font-extrabold text-[9.5px] shrink-0 leading-none ${badgeStyle}`}
                            >
                              {log.level}
                            </span>
                            <span className="text-[11.5px] font-extrabold text-[var(--ms-text)] truncate">
                              {log.event}
                            </span>
                          </div>
                          <span className="text-[10px] font-bold text-[var(--ms-muted)] shrink-0 tabular-nums">
                            {formatTimeClock(Date.parse(log.ts))}
                          </span>
                        </div>
                        <div className="text-[11px] font-medium text-[var(--ms-text)] leading-snug">
                          {log.message}
                          {log.target ? ` · ${log.target}` : ''}
                          {log.requestId ? ` · req ${log.requestId}` : ''}
                          {log.latencyMs !== undefined ? ` · ${log.latencyMs}ms` : ''}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
