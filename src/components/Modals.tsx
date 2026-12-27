import { useEffect, useState, type FormEvent } from 'react';
import { Activity, Check, Plus, PlugZap, X } from 'lucide-react';
import type { ConnectionProfile, DataFormat, RegisterItem, RegisterTable } from '../lib/modbusTypes';
import {
  TABLE_META,
  formatHexWord,
  formatModbusAddress,
  validateStrictInt,
  validateTargetFields,
  type TargetFieldErrors,
} from '../lib/modbusFormat';
import { fetchJson } from '../lib/apiClient';

interface TargetConfigModalProps {
  open: boolean;
  profile: ConnectionProfile;
  connecting: boolean;
  onClose: () => void;
  onSaveOnly?: (next: ConnectionProfile) => void;
  onSaveAndConnect: (next: ConnectionProfile) => void;
}

export function TargetConfigModal({
  open,
  profile,
  connecting,
  onClose,
  onSaveOnly,
  onSaveAndConnect,
}: TargetConfigModalProps) {
  const [name, setName] = useState(profile.name);
  const [host, setHost] = useState(profile.host);
  const [port, setPort] = useState(String(profile.port));
  const [unitId, setUnitId] = useState(String(profile.unitId));
  const [timeoutMs, setTimeoutMs] = useState(String(profile.timeoutMs));
  const [pollIntervalMs, setPollIntervalMs] = useState(String(profile.pollIntervalMs));
  const [errors, setErrors] = useState<TargetFieldErrors>({});

  useEffect(() => {
    if (!open) return;
    setName(profile.name);
    setHost(profile.host);
    setPort(String(profile.port));
    setUnitId(String(profile.unitId));
    setTimeoutMs(String(profile.timeoutMs));
    setPollIntervalMs(String(profile.pollIntervalMs));
    setErrors({});
  }, [open, profile]);

  if (!open) return null;

  const buildProfile = (): ConnectionProfile | null => {
    const res = validateTargetFields({
      host,
      port,
      unitId,
      timeoutMs,
      pollIntervalMs,
      allowDemo: true,
    });
    if (!res.ok || !res.value) {
      setErrors(res.errors);
      return null;
    }
    setErrors({});
    const nextId = res.value.isDemo
      ? 'demo-moxa-mb3180'
      : profile.mode === 'tcp' && profile.id !== 'demo-moxa-mb3180'
      ? profile.id
      : `profile-${Date.now()}`;
    return {
      ...profile,
      id: nextId,
      name: name.trim() || `Modbus ${res.value.host}`,
      host: res.value.host,
      port: res.value.port,
      unitId: res.value.unitId,
      timeoutMs: res.value.timeoutMs,
      pollIntervalMs: res.value.pollIntervalMs,
      mode: res.value.isDemo ? 'demo' : 'tcp',
    };
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const built = buildProfile();
    if (built) onSaveAndConnect(built);
  };

  const firstError =
    errors.host || errors.port || errors.unitId || errors.timeoutMs || errors.pollIntervalMs;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="target-modal-title"
        className="ms-card w-full max-w-[460px] p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 id="target-modal-title" className="text-[17px] font-extrabold text-[var(--ms-text)]">
            Target Connection Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded-[7px] hover:bg-[var(--ms-card-subtle)] cursor-pointer text-[var(--ms-muted)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Profile Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="ms-input w-full px-3 py-2 text-sm"
              placeholder="e.g. Chiller PLC Line 1"
            />
          </div>

          <div className="grid grid-cols-[1fr_92px] gap-2.5">
            <div>
              <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Host / IP Address</label>
              <input
                type="text"
                value={host}
                onChange={(e) => {
                  setHost(e.target.value);
                  setErrors((prev) => ({ ...prev, host: undefined }));
                }}
                className={`ms-input w-full px-3 py-2 text-sm font-mono ${
                  errors.host ? 'border-[#dc2626]' : ''
                }`}
                placeholder="192.168.127.254"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Port</label>
              <input
                type="text"
                inputMode="numeric"
                value={port}
                onChange={(e) => {
                  setPort(e.target.value);
                  setErrors((prev) => ({ ...prev, port: undefined }));
                }}
                className={`ms-input w-full px-3 py-2 text-sm font-mono tabular-nums ${
                  errors.port ? 'border-[#dc2626]' : ''
                }`}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Unit ID</label>
              <input
                type="text"
                inputMode="numeric"
                value={unitId}
                onChange={(e) => {
                  setUnitId(e.target.value);
                  setErrors((prev) => ({ ...prev, unitId: undefined }));
                }}
                className={`ms-input w-full px-3 py-2 text-sm font-mono tabular-nums ${
                  errors.unitId ? 'border-[#dc2626]' : ''
                }`}
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Timeout (ms)</label>
              <input
                type="text"
                inputMode="numeric"
                value={timeoutMs}
                onChange={(e) => {
                  setTimeoutMs(e.target.value);
                  setErrors((prev) => ({ ...prev, timeoutMs: undefined }));
                }}
                className={`ms-input w-full px-3 py-2 text-sm font-mono tabular-nums ${
                  errors.timeoutMs ? 'border-[#dc2626]' : ''
                }`}
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Poll (ms)</label>
              <input
                type="text"
                inputMode="numeric"
                value={pollIntervalMs}
                onChange={(e) => {
                  setPollIntervalMs(e.target.value);
                  setErrors((prev) => ({ ...prev, pollIntervalMs: undefined }));
                }}
                className={`ms-input w-full px-3 py-2 text-sm font-mono tabular-nums ${
                  errors.pollIntervalMs ? 'border-[#dc2626]' : ''
                }`}
              />
            </div>
          </div>

          {firstError && (
            <div className="rounded-[8px] border-2 border-[var(--ms-ink)] bg-[#ffcf33]/25 dark:bg-[#ffcf33]/15 px-3 py-2 text-xs font-bold text-[var(--ms-text)]">
              {firstError}
            </div>
          )}

          <p className="text-[11.5px] text-[var(--ms-muted)]">
            Tip: use <code className="font-mono">demo://moxa-mb3180</code> to test against the built-in simulated gateway.
          </p>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="ms-btn ms-btn-surface h-9 px-3.5 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>
            {onSaveOnly && (
              <button
                type="button"
                onClick={() => {
                  const built = buildProfile();
                  if (built) onSaveOnly(built);
                }}
                className="ms-btn ms-btn-yellow h-9 px-3.5 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                Save Only
              </button>
            )}
            <button
              type="submit"
              disabled={connecting}
              className="ms-btn ms-btn-blue h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <PlugZap className="w-3.5 h-3.5" />
              <span>{connecting ? 'Connecting...' : 'Save & Connect'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface AddRegisterModalProps {
  open: boolean;
  existingRegisters: RegisterItem[];
  activeProfile: ConnectionProfile;
  onClose: () => void;
  onAdd: (reg: RegisterItem) => void;
}

type TestReadResult =
  | { status: 'testing' }
  | { status: 'ok'; rawValue: number; wordHigh?: number; latencyMs: number; message: string }
  | { status: 'err'; message: string };

export function AddRegisterModal({
  open,
  existingRegisters,
  activeProfile,
  onClose,
  onAdd,
}: AddRegisterModalProps) {
  const [table, setTable] = useState<RegisterTable>('holding');
  const [address, setAddress] = useState('10');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [unit, setUnit] = useState('');
  const [scale, setScale] = useState('1');
  const [format, setFormat] = useState<DataFormat>('UINT16');
  const [formError, setFormError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestReadResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setTestResult(null);
  }, [open]);

  if (!open) return null;

  const isBit = table === 'coil' || table === 'discrete';
  const addrCheck = validateStrictInt(address, 0, 65535, 'Offset address');
  const duplicateReg = addrCheck.ok
    ? existingRegisters.find((r) => r.table === table && r.address === addrCheck.value)
    : undefined;

  const handleTestRead = async () => {
    if (!addrCheck.ok) {
      setFormError(addrCheck.error);
      return;
    }
    setFormError(null);
    setTestResult({ status: 'testing' });
    const qty = !isBit && (format === 'FLOAT32' || format === 'UINT32') ? 2 : 1;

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
            host: activeProfile.host,
            port: activeProfile.port,
            unitId: activeProfile.unitId,
            timeoutMs: activeProfile.timeoutMs,
            fc: TABLE_META[table].readFc,
            address: addrCheck.value,
            quantity: qty,
          }),
        },
        { retryOnGatewayHtml: true }
      );
      if (!data.ok || !Array.isArray(data.values) || data.values.length === 0) {
        setTestResult({
          status: 'err',
          message: data.error ?? 'Device returned no data for this offset.',
        });
        return;
      }
      const raw = data.values[0];
      const wordHigh = data.values.length > 1 ? data.values[1] : undefined;
      setTestResult({
        status: 'ok',
        rawValue: raw,
        wordHigh,
        latencyMs: data.latencyMs ?? 0,
        message: isBit
          ? `Found · ${raw ? 'ON (1)' : 'OFF (0)'} · ${data.latencyMs ?? 0}ms`
          : `Found · ${raw} (${formatHexWord(raw)})${wordHigh !== undefined ? ` + ${formatHexWord(wordHigh)}` : ''} · ${data.latencyMs ?? 0}ms`,
      });
    } catch (err) {
      setTestResult({
        status: 'err',
        message: err instanceof Error ? err.message : 'Unable to probe register.',
      });
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!addrCheck.ok) {
      setFormError(addrCheck.error);
      return;
    }
    if (duplicateReg) {
      setFormError(
        `${TABLE_META[table].short} offset ${addrCheck.value} (${formatModbusAddress(table, addrCheck.value)}) is already mapped as "${duplicateReg.name}".`
      );
      return;
    }
    if (!isBit) {
      const parsedScale = Number(scale);
      if (!Number.isFinite(parsedScale) || parsedScale === 0) {
        setFormError('Scale must be a non-zero number.');
        return;
      }
    }

    const offset = addrCheck.value;
    const safeName = name.trim() || `${TABLE_META[table].short}_${offset}`;
    const hasLive = testResult?.status === 'ok';
    const now = Date.now();
    const item: RegisterItem = {
      id: `${table}-${offset}-${now}`,
      table,
      address: offset,
      name: safeName,
      description: description.trim() || `${TABLE_META[table].label} offset ${offset}`,
      unit: isBit ? undefined : unit.trim() || undefined,
      scale: isBit ? 1 : Number(scale),
      format: isBit ? 'BIN' : format,
      access: TABLE_META[table].access,
      rawValue: hasLive ? testResult.rawValue : 0,
      wordHigh: hasLive ? testResult.wordHigh : undefined,
      hasValue: hasLive,
      samples: hasLive
        ? [{ ts: now, raw: testResult.rawValue, wordHigh: testResult.wordHigh }]
        : [],
      min: 0,
      max: isBit ? 1 : 65535,
      updatedAt: hasLive ? now : null,
      autoMapped: false,
      aliases: [`${TABLE_META[table].short.toLowerCase()}_${offset}`],
    };
    onAdd(item);
    setName('');
    setDescription('');
    setUnit('');
    setScale('1');
    setFormError(null);
    setTestResult(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-reg-title"
        className="ms-card w-full max-w-[460px] p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 id="add-reg-title" className="text-[17px] font-extrabold text-[var(--ms-text)]">
            Add Watch Register
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add register modal"
            className="p-1.5 rounded-[7px] hover:bg-[var(--ms-card-subtle)] cursor-pointer text-[var(--ms-muted)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
          <div className="grid grid-cols-[1fr_110px_auto] gap-2 items-end">
            <div>
              <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Table</label>
              <select
                value={table}
                onChange={(e) => {
                  setTable(e.target.value as RegisterTable);
                  setFormError(null);
                  setTestResult(null);
                }}
                className="ms-input w-full h-9 px-2.5 text-xs font-semibold cursor-pointer"
              >
                <option value="holding">Holding (FC03 / RW)</option>
                <option value="input">Input (FC04 / RO)</option>
                <option value="coil">Coil (FC01 / RW)</option>
                <option value="discrete">Discrete (FC02 / RO)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Offset</label>
              <input
                type="text"
                inputMode="numeric"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setFormError(null);
                  setTestResult(null);
                }}
                className={`ms-input w-full h-9 px-3 text-sm font-mono tabular-nums ${
                  !addrCheck.ok || duplicateReg ? 'border-[#dc2626]' : ''
                }`}
              />
            </div>
            <button
              type="button"
              disabled={testResult?.status === 'testing'}
              onClick={() => void handleTestRead()}
              className="ms-btn ms-btn-yellow h-9 px-3 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>{testResult?.status === 'testing' ? 'Testing...' : 'Test Read'}</span>
            </button>
          </div>

          {duplicateReg && (
            <div className="rounded-[8px] border-2 border-[var(--ms-ink)] bg-[#ffcf33]/25 dark:bg-[#ffcf33]/15 px-3 py-2 text-xs font-bold text-[var(--ms-text)]">
              Duplicate: {TABLE_META[table].short} {duplicateReg.address} ({formatModbusAddress(table, duplicateReg.address)}) is already mapped as &ldquo;{duplicateReg.name}&rdquo;.
            </div>
          )}

          {testResult?.status === 'ok' && (
            <div className="rounded-[8px] border-2 border-[var(--ms-ink)] bg-[var(--ms-row-active)] px-3 py-2 text-xs font-extrabold text-[#315eff] dark:text-[#ffcf33] flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{testResult.message}</span>
            </div>
          )}

          {testResult?.status === 'err' && (
            <div className="rounded-[8px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card-subtle)] px-3 py-2 text-xs font-bold text-[var(--ms-text)]">
              Probe failed: {testResult.message}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Tag / Register Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Chiller_Flow_SP"
              className="ms-input w-full px-3 py-2 text-sm"
            />
          </div>

          {!isBit && (
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Format</label>
                <select
                  value={format}
                  onChange={(e) => {
                    setFormat(e.target.value as DataFormat);
                    setTestResult(null);
                  }}
                  className="ms-input w-full px-2 py-2 text-xs font-mono cursor-pointer"
                >
                  <option value="UINT16">UINT16</option>
                  <option value="INT16">INT16</option>
                  <option value="FLOAT32">FLOAT32</option>
                  <option value="UINT32">UINT32</option>
                  <option value="HEX">HEX</option>
                  <option value="BIN">BIN</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Scale</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={scale}
                  onChange={(e) => {
                    setScale(e.target.value);
                    setFormError(null);
                  }}
                  className="ms-input w-full px-2.5 py-2 text-xs font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Unit</label>
                <input
                  type="text"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="°C / bar"
                  className="ms-input w-full px-2.5 py-2 text-xs"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description or PLC tag note"
              className="ms-input w-full px-3 py-2 text-sm"
            />
          </div>

          {formError && (
            <div className="rounded-[8px] border-2 border-[var(--ms-ink)] bg-[#ffcf33]/25 dark:bg-[#ffcf33]/15 px-3 py-2 text-xs font-bold text-[var(--ms-text)]">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="ms-btn ms-btn-surface h-9 px-4 text-xs font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={Boolean(duplicateReg) || !addrCheck.ok}
              className="ms-btn ms-btn-blue h-9 inline-flex items-center gap-1.5 px-4 text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Register</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
