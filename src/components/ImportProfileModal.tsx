import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  FileJson,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import type { RegisterItem } from '../lib/modbusTypes';
import {
  REQUIRED_KEYS,
  buildRegistersFromPlcProfile,
  plcModbusTypeToTable,
  validatePlcProfileJson,
  type BuildImportResult,
  type PlcProfileValidationResult,
} from '../lib/plcProfileImport';
import { TABLE_META } from '../lib/modbusFormat';

interface ImportProfileModalProps {
  open: boolean;
  connected: boolean;
  existingRegisters: RegisterItem[];
  onClose: () => void;
  onApply: (result: BuildImportResult, syncAfter: boolean, plcLabel: string) => void;
}

export function ImportProfileModal({
  open,
  connected,
  existingRegisters,
  onClose,
  onApply,
}: ImportProfileModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [showPaste, setShowPaste] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [includeDisabled, setIncludeDisabled] = useState(false);
  const [syncAfter, setSyncAfter] = useState(true);
  const [fileError, setFileError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setRawText('');
      setFileName(null);
      setFileError(null);
      setShowPaste(false);
      setDragging(false);
      setMode(existingRegisters.length > 0 ? 'merge' : 'replace');
      setIncludeDisabled(false);
      setSyncAfter(connected);
    }
  }, [open, connected, existingRegisters.length]);

  const validation: PlcProfileValidationResult | null = useMemo(() => {
    if (!rawText.trim()) return null;
    return validatePlcProfileJson(rawText);
  }, [rawText]);

  const existingKeys = useMemo(() => {
    const set = new Set<string>();
    existingRegisters.forEach((r) => set.add(`${r.table}:${r.address}`));
    return set;
  }, [existingRegisters]);

  const previewStats = useMemo(() => {
    if (!validation || !validation.ok) return null;
    const active = includeDisabled
      ? validation.items
      : validation.items.filter((i) => i.enabled);
    let matches = 0;
    let added = 0;
    active.forEach((i) => {
      const k = `${plcModbusTypeToTable(i.modbusType)}:${i.address}`;
      if (existingKeys.has(k)) matches += 1;
      else added += 1;
    });
    return {
      totalToApply: active.length,
      matches,
      added,
      skippedDisabled: validation.items.length - active.length,
    };
  }, [validation, includeDisabled, existingKeys]);

  if (!open) return null;

  const readFile = async (file: File) => {
    if (file.size > 5 * 1024 * 1024) {
      setFileName(file.name);
      setRawText('');
      setFileError(`File "${file.name}" exceeds the 5 MB limit.`);
      return;
    }
    const text = await file.text();
    setFileError(null);
    setFileName(file.name);
    setRawText(text);
    setShowPaste(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void readFile(file);
  };

  const handleApply = () => {
    if (!validation || !validation.ok) return;
    const result = buildRegistersFromPlcProfile(
      validation.items,
      existingRegisters,
      mode,
      includeDisabled
    );
    const plcLabel =
      validation.summary.plcIds.length === 1
        ? validation.summary.plcIds[0]
        : 'PLC profile';
    onApply(result, syncAfter && connected, plcLabel);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="ms-card w-full max-w-[820px] max-h-[90vh] flex flex-col overflow-hidden bg-[var(--ms-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b-2 border-[var(--ms-ink)] flex items-center justify-between gap-3 bg-[var(--ms-card)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-[8px] bg-[#ffcf33] border-2 border-[#111111] shadow-[2px_2px_0px_#111111] flex items-center justify-center shrink-0">
              <FileJson className="w-4 h-4 text-[#111111]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] sm:text-base font-extrabold text-[var(--ms-text)] leading-tight truncate">
                Import PLC Register Profile
              </h2>
              <p className="text-[11px] font-semibold text-[var(--ms-muted)] truncate">
                Strict validation for exported emulator JSON ({REQUIRED_KEYS.length} locked fields)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="ms-btn ms-btn-surface w-8 h-8 inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Upload Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`rounded-[12px] border-2 border-dashed p-4 transition-colors ${
              dragging
                ? 'border-[#315eff] bg-[#dcebff]/50 dark:bg-[#223966]/40'
                : 'border-[var(--ms-ink)]/50 bg-[var(--ms-card-subtle)]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void readFile(file);
                e.target.value = '';
              }}
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[10px] bg-[#315eff] text-white border-2 border-[var(--ms-ink)] shadow-[2px_2px_0px_var(--ms-shadow-color)] flex items-center justify-center shrink-0">
                  <Upload className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[13px] font-extrabold text-[var(--ms-text)] truncate">
                    {fileName ? fileName : 'Drop PLC profile .json file here'}
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--ms-muted)]">
                    Verifies plcId, tag, label, category, modbusType, functionCode, address, modbusAddress, dataType, value &amp; duplicates
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="ms-btn ms-btn-blue h-8 inline-flex items-center gap-1.5 px-3 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Choose JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPaste((s) => !s)}
                  className="ms-btn ms-btn-surface h-8 inline-flex items-center gap-1.5 px-2.5 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>{showPaste ? 'Hide Paste' : 'Paste'}</span>
                </button>
              </div>
            </div>

            {showPaste && (
              <div className="mt-3">
                <textarea
                  value={rawText}
                  onChange={(e) => {
                    setFileName(null);
                    setRawText(e.target.value);
                  }}
                  rows={6}
                  spellCheck={false}
                  placeholder='[{"plcId":"mitsubishi-fx5u-32mr","tag":"X0","label":"Start Sensor", ...}]'
                  className="w-full rounded-[8px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card)] p-2.5 font-mono text-[11px] text-[var(--ms-text)] focus:outline-none focus:border-[#315eff]"
                />
              </div>
            )}
          </div>

          {/* File-level error */}
          {fileError && (
            <div className="rounded-[12px] border-2 border-[#dc2626] bg-[#fee2e2] dark:bg-[#451a1a] p-3.5 flex items-center gap-2 text-[#991b1b] dark:text-[#fca5a5] text-[13px] font-extrabold">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{fileError}</span>
            </div>
          )}

          {/* Validation Errors */}
          {validation && !validation.ok && (
            <div className="rounded-[12px] border-2 border-[#dc2626] bg-[#fee2e2] dark:bg-[#451a1a] p-3.5 space-y-2">
              <div className="flex items-center gap-2 text-[#991b1b] dark:text-[#fca5a5]">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span className="text-[13px] font-extrabold">
                  Schema validation failed ({validation.errors.length} error
                  {validation.errors.length > 1 ? 's' : ''})
                </span>
              </div>
              <p className="text-[11px] font-semibold text-[#7f1d1d] dark:text-[#fecaca]">
                Fix the mismatched field(s) in your exported JSON before importing.
              </p>
              <div className="max-h-[200px] overflow-y-auto rounded-[8px] border border-[#dc2626]/40 bg-white/80 dark:bg-black/30 divide-y divide-[#dc2626]/20 font-mono text-[11px]">
                {validation.errors.slice(0, 50).map((err, idx) => (
                  <div key={idx} className="px-2.5 py-1.5 text-[#7f1d1d] dark:text-[#fecaca]">
                    <span className="font-bold">
                      {err.index >= 0 ? `#${err.index + 1}` : 'ROOT'}
                      {err.tag ? ` (${err.tag})` : ''} · {err.field}:
                    </span>{' '}
                    {err.message}
                  </div>
                ))}
                {validation.errors.length > 50 && (
                  <div className="px-2.5 py-1.5 font-bold text-[#991b1b] dark:text-[#fca5a5]">
                    …and {validation.errors.length - 50} more errors.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Validated Preview */}
          {validation && validation.ok && (
            <div className="space-y-3.5">
              {/* Summary Bar */}
              <div className="rounded-[12px] border-2 border-[var(--ms-ink)] bg-[#e8f1ff] dark:bg-[#1a2744] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[#1e40af] dark:text-[#93c5fd]">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span className="text-[13px] font-extrabold">
                      Schema valid · {validation.summary.total} registers
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] font-bold">
                    {validation.summary.plcIds.map((id) => (
                      <span
                        key={id}
                        className="px-2 py-0.5 rounded-[6px] bg-[#ffcf33] text-[#111111] border-2 border-[#111111]"
                      >
                        {id}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-bold text-[var(--ms-text)] tabular-nums">
                  <span>Holding: {validation.summary.holding}</span>
                  <span>Input: {validation.summary.input}</span>
                  <span>Coils: {validation.summary.coil}</span>
                  <span>Discrete: {validation.summary.discrete}</span>
                  <span className="text-[var(--ms-muted)]">
                    Pinned: {validation.summary.pinned} · 2D: {validation.summary.mappedOn2D}
                  </span>
                </div>
              </div>

              {/* Warnings */}
              {validation.warnings.length > 0 && (
                <div className="rounded-[10px] border-2 border-[#d97706] bg-[#fef3c7] dark:bg-[#45310f] px-3 py-2.5 space-y-1">
                  {validation.warnings.map((w, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2 text-[11px] font-semibold text-[#92400e] dark:text-[#fde68a]"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Mode Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setMode('merge')}
                  className={`text-left rounded-[10px] p-3 border-2 cursor-pointer transition-all ${
                    mode === 'merge'
                      ? 'bg-[#ffcf33]/25 border-[#111111] dark:border-[#ffcf33] shadow-[2px_2px_0px_var(--ms-shadow-color)]'
                      : 'bg-[var(--ms-card-subtle)] border-[var(--ms-ink)]/30 hover:border-[var(--ms-ink)]'
                  }`}
                >
                  <div className="text-[12px] font-extrabold text-[var(--ms-text)]">
                    Merge &amp; Relabel (Recommended)
                  </div>
                  <div className="text-[11px] font-semibold text-[var(--ms-muted)] mt-0.5">
                    Matches existing registers by (table, address), preserves live RX values &amp; trends, adds missing tags.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setMode('replace')}
                  className={`text-left rounded-[10px] p-3 border-2 cursor-pointer transition-all ${
                    mode === 'replace'
                      ? 'bg-[#315eff]/15 border-[#315eff] shadow-[2px_2px_0px_var(--ms-shadow-color)]'
                      : 'bg-[var(--ms-card-subtle)] border-[var(--ms-ink)]/30 hover:border-[var(--ms-ink)]'
                  }`}
                >
                  <div className="text-[12px] font-extrabold text-[var(--ms-text)]">
                    Replace Watch List
                  </div>
                  <div className="text-[11px] font-semibold text-[var(--ms-muted)] mt-0.5">
                    Clears current list and loads all entries cleanly (values wait for real PLC RX reads).
                  </div>
                </button>
              </div>

              {/* Options */}
              <div className="flex flex-wrap items-center gap-4 text-[12px] font-bold text-[var(--ms-text)]">
                {validation.summary.disabled > 0 && (
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeDisabled}
                      onChange={(e) => setIncludeDisabled(e.target.checked)}
                      className="w-4 h-4 accent-[#315eff]"
                    />
                    <span>Include disabled entries ({validation.summary.disabled})</span>
                  </label>
                )}

                {connected && (
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncAfter}
                      onChange={(e) => setSyncAfter(e.target.checked)}
                      className="w-4 h-4 accent-[#315eff]"
                    />
                    <span>Poll live values from PLC right after import</span>
                  </label>
                )}
              </div>

              {/* Register Table Preview */}
              <div className="rounded-[10px] border-2 border-[var(--ms-ink)] overflow-hidden">
                <div className="max-h-[250px] overflow-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="sticky top-0 bg-[var(--ms-card-subtle)] border-b-2 border-[var(--ms-ink)] font-extrabold text-[var(--ms-muted)] uppercase tracking-wide">
                      <tr>
                        <th className="px-2.5 py-2">Tag</th>
                        <th className="px-2.5 py-2">Label</th>
                        <th className="px-2.5 py-2">Table</th>
                        <th className="px-2.5 py-2">Addr</th>
                        <th className="px-2.5 py-2">Type</th>
                        <th className="px-2.5 py-2">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--ms-ink)]/15 font-semibold">
                      {(includeDisabled
                        ? validation.items
                        : validation.items.filter((i) => i.enabled)
                      ).map((item) => {
                        const table = plcModbusTypeToTable(item.modbusType);
                        const exists = existingKeys.has(`${table}:${item.address}`);
                        const actionLabel =
                          mode === 'replace' ? 'LOAD' : exists ? 'RELABEL' : 'ADD';
                        return (
                          <tr
                            key={`${item.modbusType}:${item.address}`}
                            className={!item.enabled ? 'opacity-55' : ''}
                          >
                            <td className="px-2.5 py-1.5 font-mono font-bold text-[var(--ms-text)] whitespace-nowrap">
                              {item.tag}
                            </td>
                            <td className="px-2.5 py-1.5 text-[var(--ms-text)] whitespace-nowrap">
                              {item.label}
                              {item.unit ? (
                                <span className="ml-1 text-[var(--ms-muted)]">({item.unit})</span>
                              ) : null}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-[var(--ms-muted)] whitespace-nowrap">
                              {TABLE_META[table].short} · {item.functionCode}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-[var(--ms-text)] tabular-nums whitespace-nowrap">
                              {item.modbusAddress}{' '}
                              <span className="text-[var(--ms-muted)]">(@{item.address})</span>
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-[var(--ms-text)] whitespace-nowrap">
                              {item.dataType}
                            </td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap">
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded-[5px] text-[10px] font-extrabold border border-[#111111] ${
                                  actionLabel === 'RELABEL'
                                    ? 'bg-[#ffcf33] text-[#111111]'
                                    : actionLabel === 'ADD'
                                      ? 'bg-[#315eff] text-white'
                                      : 'bg-[#dcebff] text-[#111111]'
                                }`}
                              >
                                {actionLabel}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t-2 border-[var(--ms-ink)] bg-[var(--ms-card-subtle)] flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] font-bold text-[var(--ms-muted)] tabular-nums">
            {previewStats
              ? mode === 'merge'
                ? `${previewStats.matches} relabel · ${previewStats.added} add${
                    previewStats.skippedDisabled > 0
                      ? ` · ${previewStats.skippedDisabled} disabled skipped`
                      : ''
                  }`
                : `Load ${previewStats.totalToApply} registers (replaces current list)`
              : 'Upload or paste a valid PLC profile JSON to preview mapping.'}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="ms-btn ms-btn-surface h-9 px-3.5 text-xs font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!validation || !validation.ok || (previewStats?.totalToApply ?? 0) === 0}
              onClick={handleApply}
              className="ms-btn ms-btn-blue h-9 px-4 text-xs font-extrabold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              Apply Profile
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
