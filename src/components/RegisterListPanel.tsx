import {
  Play,
  Radar,
  RefreshCw,
  Search,
  Settings2,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ByteOrder,
  DataFormat,
  FunctionCode,
  RegisterItem,
  RegisterTable,
} from '../lib/modbusTypes';
import {
  TABLE_META,
  formatModbusAddress,
  formatRegisterValue,
} from '../lib/modbusFormat';
import { RockerSwitch } from './RockerSwitch';

export type FilterTab = 'all' | RegisterTable;

interface RegisterListPanelProps {
  registers: RegisterItem[];
  selectedId: string | null;
  activeTab: FilterTab;
  searchQuery: string;
  byteOrder: ByteOrder;
  isPolling: boolean;
  isReading: boolean;
  scanFc: 1 | 2 | 3 | 4;
  scanAddress: number;
  scanQuantity: number;
  onTabChange: (tab: FilterTab) => void;
  onSearchChange: (q: string) => void;
  onSelectRegister: (id: string) => void;
  onFormatChange: (id: string, format: DataFormat) => void;
  onDeleteRegister: (id: string) => void;
  onQuickCoilToggle: (item: RegisterItem) => void;
  onOpenSettings: () => void;
  onOpenDiscover: () => void;
  onOpenImport: () => void;
  onScanFcChange: (fc: 1 | 2 | 3 | 4) => void;
  onScanAddressChange: (addr: number) => void;
  onScanQuantityChange: (qty: number) => void;
  onReadOnce: () => void;
  onTogglePolling: () => void;
}

/**
 * Strictly uses the reference image's exact 4-color theme palette:
 * Royal Cobalt Blue (#315eff), Sunny Yellow (#ffcf33), Soft Sky (#dcebff), White (#ffffff), and Ink (#111111).
 */
const TABLE_ICON_STYLE: Record<RegisterTable, string> = {
  holding: 'bg-[#315eff] text-white border-[var(--ms-ink)] shadow-[2px_2px_0px_var(--ms-shadow-color)]',
  input: 'bg-[#dcebff] text-[#111111] border-[#111111] dark:bg-[#223966] dark:text-white dark:border-[#dce6fa] shadow-[2px_2px_0px_var(--ms-shadow-color)]',
  coil: 'bg-[#ffcf33] text-[#111111] border-[#111111] dark:border-[#dce6fa] shadow-[2px_2px_0px_var(--ms-shadow-color)]',
  discrete: 'bg-[var(--ms-card)] text-[var(--ms-text)] border-[var(--ms-ink)] shadow-[2px_2px_0px_var(--ms-shadow-color)]',
};

const FORMAT_OPTIONS: DataFormat[] = ['UINT16', 'INT16', 'FLOAT32', 'UINT32', 'HEX', 'BIN'];

export function RegisterListPanel({
  registers,
  selectedId,
  activeTab,
  searchQuery,
  byteOrder,
  isPolling,
  isReading,
  scanFc,
  scanAddress,
  scanQuantity,
  onTabChange,
  onSearchChange,
  onSelectRegister,
  onFormatChange,
  onDeleteRegister,
  onQuickCoilToggle,
  onOpenSettings,
  onOpenDiscover,
  onOpenImport,
  onScanFcChange,
  onScanAddressChange,
  onScanQuantityChange,
  onReadOnce,
  onTogglePolling,
}: RegisterListPanelProps) {
  const counts: Record<FilterTab, number> = {
    all: registers.length,
    holding: registers.filter((r) => r.table === 'holding').length,
    input: registers.filter((r) => r.table === 'input').length,
    coil: registers.filter((r) => r.table === 'coil').length,
    discrete: registers.filter((r) => r.table === 'discrete').length,
  };

  const filtered = registers.filter((r) => {
    if (activeTab !== 'all' && r.table !== activeTab) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const addrStr = formatModbusAddress(r.table, r.address).toLowerCase();
    return (
      r.name.toLowerCase().includes(q) ||
      r.description.toLowerCase().includes(q) ||
      addrStr.includes(q) ||
      String(r.address).includes(q) ||
      TABLE_META[r.table].short.toLowerCase().includes(q) ||
      (r.aliases ?? []).some((a) => a.toLowerCase().includes(q))
    );
  });

  const tabs: { key: FilterTab; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: counts.all },
    { key: 'holding', label: 'Holding', count: counts.holding },
    { key: 'input', label: 'Input', count: counts.input },
    { key: 'coil', label: 'Coils', count: counts.coil },
    { key: 'discrete', label: 'Discrete', count: counts.discrete },
  ];

  return (
    <section className="ms-card overflow-hidden flex flex-col min-w-0">
      {/* Filter tabs header (matches Screenshot 2: All 15 | Mapped 15 | Extras 0 | [Folder]) */}
      <div className="p-3 sm:px-4 sm:py-3 border-b-2 border-[var(--ms-ink)] flex flex-wrap items-center justify-between gap-2 bg-[var(--ms-card)]">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onTabChange(tab.key)}
                className={`px-2.5 py-1 text-xs font-bold rounded-[7px] transition-all cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  active
                    ? 'bg-[#ffcf33] text-[#111111] border-2 border-[#111111] shadow-[2px_2px_0px_#111111]'
                    : 'text-[var(--ms-muted)] hover:text-[var(--ms-text)] hover:bg-[var(--ms-card-subtle)] border-2 border-transparent'
                }`}
              >
                {tab.label} <span className={active ? 'opacity-85' : 'opacity-65'}>{tab.count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenImport}
            title="Import locked PLC emulator JSON profile"
            className="ms-btn ms-btn-surface h-8 inline-flex items-center gap-1.5 px-2.5 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import</span>
          </button>
          <button
            type="button"
            onClick={onOpenDiscover}
            className="ms-btn ms-btn-yellow h-8 inline-flex items-center gap-1.5 px-2.5 text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Radar className="w-3.5 h-3.5" />
            <span>Discover</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="ms-btn ms-btn-surface h-8 inline-flex items-center gap-1.5 px-2.5 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Target</span>
          </button>
        </div>
      </div>

      {/* Search bar + compact QModMaster Poll Bar */}
      <div className="px-3 sm:px-4 pt-3 pb-3 space-y-2.5 border-b-2 border-[var(--ms-ink)] bg-[var(--ms-card)]">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--ms-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter by register name, address, or alias (e.g. 40001, Pump)..."
            className="ms-input w-full pl-8.5 pr-3 py-1.5 text-[13px]"
          />
        </div>

        {/* QModMaster-inspired quick scan bar */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Scan Function Code"
            value={scanFc}
            onChange={(e) => onScanFcChange(Number(e.target.value) as 1 | 2 | 3 | 4)}
            className="ms-input h-8 px-2 text-xs font-bold cursor-pointer"
          >
            <option value={3}>FC03 Holding</option>
            <option value={4}>FC04 Input</option>
            <option value={1}>FC01 Coils</option>
            <option value={2}>FC02 Discrete</option>
          </select>

          <label className="inline-flex items-center gap-1 text-[var(--ms-muted)] font-bold">
            <span>Start</span>
            <input
              type="number"
              min={0}
              max={65535}
              value={scanAddress}
              onChange={(e) => onScanAddressChange(Math.max(0, Math.min(65535, Number(e.target.value) || 0)))}
              className="ms-input h-8 w-16 px-2 text-xs font-bold tabular-nums text-[var(--ms-text)]"
            />
          </label>

          <label className="inline-flex items-center gap-1 text-[var(--ms-muted)] font-bold">
            <span>Qty</span>
            <input
              type="number"
              min={1}
              max={64}
              value={scanQuantity}
              onChange={(e) => onScanQuantityChange(Math.max(1, Math.min(64, Number(e.target.value) || 1)))}
              className="ms-input h-8 w-14 px-2 text-xs font-bold tabular-nums text-[var(--ms-text)]"
            />
          </label>

          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              onClick={onReadOnce}
              disabled={isReading}
              className="ms-btn ms-btn-surface h-8 inline-flex items-center gap-1 px-2.5 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3 h-3 ${isReading ? 'animate-spin' : ''}`} />
              <span>Read</span>
            </button>
            <button
              type="button"
              onClick={onTogglePolling}
              className={`ms-btn h-8 inline-flex items-center gap-1 px-2.5 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 ${
                isPolling ? 'ms-btn-yellow' : 'ms-btn-blue'
              }`}
            >
              {isPolling ? (
                <>
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>Stop Poll</span>
                </>
              ) : (
                <>
                  <Play className="w-2.5 h-2.5 fill-current" />
                  <span>Auto Poll</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Register Rows — strict ink dividers, theme palette badges, rocker toggle switch */}
      <div className="ms-scroll overflow-y-auto max-h-[620px] divide-y divide-[var(--ms-ink)]">
        {filtered.length === 0 ? (
          <div className="py-12 px-6 text-center text-sm text-[var(--ms-muted)]">
            No registers match your filter. Try clearing the search or clicking{' '}
            <strong className="text-[var(--ms-text)]">Add Reg</strong> to map a new address.
          </div>
        ) : (
          filtered.map((item) => {
            const isSelected = item.id === selectedId;
            const meta = TABLE_META[item.table];
            const isBit = item.table === 'coil' || item.table === 'discrete';
            const displayAddr = formatModbusAddress(item.table, item.address);
            const valueText = formatRegisterValue(item, undefined, byteOrder);
            const readFc = meta.readFc as FunctionCode;

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectRegister(item.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectRegister(item.id);
                  }
                }}
                className={`group px-3 sm:px-4 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--ms-row-active)]'
                    : 'bg-[var(--ms-card)] hover:bg-[var(--ms-row-hover)]'
                }`}
              >
                {/* Left theme-matched square icon + Register name + address/value */}
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className={`w-9 h-9 rounded-[8px] border-2 flex items-center justify-center text-[11px] font-extrabold tracking-tight shrink-0 ${
                      TABLE_ICON_STYLE[item.table]
                    }`}
                  >
                    {meta.short}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[13.5px] font-extrabold text-[var(--ms-text)] truncate">
                        {item.name}
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-[5px] bg-[var(--ms-card-subtle)] border border-[var(--ms-ink)] text-[var(--ms-text)] shrink-0 leading-none">
                        {item.access}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[12px] tabular-nums mt-0.5">
                      <span className="text-[var(--ms-muted)] font-medium">
                        {displayAddr} · FC0{readFc}
                      </span>
                      <span className="text-[var(--ms-muted)]" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={`font-extrabold truncate ${
                          isBit
                            ? item.rawValue
                              ? 'text-[#315eff] dark:text-[#ffcf33]'
                              : 'text-[var(--ms-muted)]'
                            : 'text-[#315eff] dark:text-[#86b0ff]'
                        }`}
                      >
                        {valueText}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right control: Animated saklar toggle for coils, crisp black-bordered select for registers */}
                <div
                  className="flex items-center gap-2 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  {isBit ? (
                    item.table === 'coil' ? (
                      <RockerSwitch
                        checked={Boolean(item.rawValue)}
                        label={`Toggle coil ${item.name}`}
                        onChange={() => onQuickCoilToggle(item)}
                      />
                    ) : (
                      <span
                        className={`px-2 py-0.5 text-[10.5px] font-extrabold rounded-[6px] border-[1.5px] border-[var(--ms-ink)] ${
                          !item.hasValue
                            ? 'bg-[var(--ms-card-subtle)] text-[var(--ms-muted)] opacity-75'
                            : item.rawValue
                              ? 'bg-[#ffcf33] text-[#111111]'
                              : 'bg-[var(--ms-card-subtle)] text-[var(--ms-muted)]'
                        }`}
                      >
                        {!item.hasValue ? '—' : item.rawValue ? 'HIGH' : 'LOW'}
                      </span>
                    )
                  ) : (
                    <select
                      aria-label={`Data format for ${item.name}`}
                      value={item.format}
                      onChange={(e) => onFormatChange(item.id, e.target.value as DataFormat)}
                      className={`hidden sm:block text-[11.5px] font-bold px-2.5 py-1 rounded-[7px] border-[1.5px] border-[var(--ms-ink)] cursor-pointer bg-[var(--ms-card)] text-[var(--ms-text)] transition-shadow ${
                        isSelected ? 'shadow-[2px_2px_0px_var(--ms-shadow-color)]' : 'hover:shadow-[1px_1px_0px_var(--ms-shadow-color)]'
                      }`}
                    >
                      {FORMAT_OPTIONS.map((fmt) => (
                        <option key={fmt} value={fmt}>
                          {fmt}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => onDeleteRegister(item.id)}
                    title="Remove register from watch list"
                    aria-label={`Remove ${item.name}`}
                    className="p-1.5 rounded-[6px] text-[var(--ms-muted)] hover:text-[#111111] hover:bg-[#ffcf33] border border-transparent hover:border-[#111111] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
