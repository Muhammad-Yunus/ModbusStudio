import { useEffect, useState, type FormEvent } from 'react';
import { RotateCcw, Save, Settings, X } from 'lucide-react';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type ByteOrder,
} from '../lib/modbusTypes';
import { isValidHostOrIp, validateStrictInt } from '../lib/modbusFormat';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onSave: (next: AppSettings, applyToProfiles: boolean) => void;
}

export function SettingsModal({ open, settings, onClose, onSave }: SettingsModalProps) {
  const [defaultHost, setDefaultHost] = useState(settings.defaultHost);
  const [defaultPort, setDefaultPort] = useState(String(settings.defaultPort));
  const [defaultUnitId, setDefaultUnitId] = useState(String(settings.defaultUnitId));
  const [connectionTimeoutMs, setConnectionTimeoutMs] = useState(String(settings.connectionTimeoutMs));
  const [defaultPollIntervalMs, setDefaultPollIntervalMs] = useState(String(settings.defaultPollIntervalMs));
  const [maxReadRetries, setMaxReadRetries] = useState(String(settings.maxReadRetries));
  const [retryDelayMs, setRetryDelayMs] = useState(String(settings.retryDelayMs));
  const [idleCloseSec, setIdleCloseSec] = useState(String(settings.idleCloseSec));
  const [defaultScanFc, setDefaultScanFc] = useState<1 | 2 | 3 | 4>(settings.defaultScanFc);
  const [defaultScanQty, setDefaultScanQty] = useState(String(settings.defaultScanQty));
  const [defaultByteOrder, setDefaultByteOrder] = useState<ByteOrder>(settings.defaultByteOrder);
  const [applyToProfiles, setApplyToProfiles] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDefaultHost(settings.defaultHost);
    setDefaultPort(String(settings.defaultPort));
    setDefaultUnitId(String(settings.defaultUnitId));
    setConnectionTimeoutMs(String(settings.connectionTimeoutMs));
    setDefaultPollIntervalMs(String(settings.defaultPollIntervalMs));
    setMaxReadRetries(String(settings.maxReadRetries));
    setRetryDelayMs(String(settings.retryDelayMs));
    setIdleCloseSec(String(settings.idleCloseSec));
    setDefaultScanFc(settings.defaultScanFc);
    setDefaultScanQty(String(settings.defaultScanQty));
    setDefaultByteOrder(settings.defaultByteOrder);
    setApplyToProfiles(true);
    setError(null);
  }, [open, settings]);

  if (!open) return null;

  const handleReset = () => {
    setDefaultHost(DEFAULT_APP_SETTINGS.defaultHost);
    setDefaultPort(String(DEFAULT_APP_SETTINGS.defaultPort));
    setDefaultUnitId(String(DEFAULT_APP_SETTINGS.defaultUnitId));
    setConnectionTimeoutMs(String(DEFAULT_APP_SETTINGS.connectionTimeoutMs));
    setDefaultPollIntervalMs(String(DEFAULT_APP_SETTINGS.defaultPollIntervalMs));
    setMaxReadRetries(String(DEFAULT_APP_SETTINGS.maxReadRetries));
    setRetryDelayMs(String(DEFAULT_APP_SETTINGS.retryDelayMs));
    setIdleCloseSec(String(DEFAULT_APP_SETTINGS.idleCloseSec));
    setDefaultScanFc(DEFAULT_APP_SETTINGS.defaultScanFc);
    setDefaultScanQty(String(DEFAULT_APP_SETTINGS.defaultScanQty));
    setDefaultByteOrder(DEFAULT_APP_SETTINGS.defaultByteOrder);
    setError(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const host = defaultHost.trim();
    if (!isValidHostOrIp(host, false)) {
      setError('Default Host / IP must be a valid IPv4 address or hostname.');
      return;
    }

    const portRes = validateStrictInt(defaultPort, 1, 65535, 'Default Port');
    if (!portRes.ok) return setError(portRes.error);

    const unitRes = validateStrictInt(defaultUnitId, 0, 247, 'Default Unit ID');
    if (!unitRes.ok) return setError(unitRes.error);

    const timeoutRes = validateStrictInt(connectionTimeoutMs, 300, 10000, 'Connection Timeout');
    if (!timeoutRes.ok) return setError(timeoutRes.error);

    const pollRes = validateStrictInt(defaultPollIntervalMs, 250, 10000, 'Default Poll Interval');
    if (!pollRes.ok) return setError(pollRes.error);

    const retryRes = validateStrictInt(maxReadRetries, 0, 5, 'Max Read Retries');
    if (!retryRes.ok) return setError(retryRes.error);

    const delayRes = validateStrictInt(retryDelayMs, 0, 3000, 'Retry Delay');
    if (!delayRes.ok) return setError(delayRes.error);

    const idleRes = validateStrictInt(idleCloseSec, 10, 600, 'Idle Socket Close');
    if (!idleRes.ok) return setError(idleRes.error);

    const maxQty = defaultScanFc === 1 || defaultScanFc === 2 ? 2000 : 125;
    const qtyRes = validateStrictInt(defaultScanQty, 1, maxQty, 'Default Scan Qty');
    if (!qtyRes.ok) return setError(qtyRes.error);

    setError(null);
    onSave(
      {
        defaultHost: host,
        defaultPort: portRes.value,
        defaultUnitId: unitRes.value,
        connectionTimeoutMs: timeoutRes.value,
        defaultPollIntervalMs: pollRes.value,
        maxReadRetries: retryRes.value,
        retryDelayMs: delayRes.value,
        idleCloseSec: idleRes.value,
        defaultScanFc,
        defaultScanQty: qtyRes.value,
        defaultByteOrder,
      },
      applyToProfiles
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-settings-title"
        className="ms-card w-full max-w-[540px] max-h-[90vh] flex flex-col p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 mb-4 shrink-0">
          <div className="inline-flex items-center gap-2">
            <div className="w-8 h-8 rounded-[8px] bg-[#ffcf33] border-2 border-[#111111] shadow-[2px_2px_0px_#111111] flex items-center justify-center text-[#111111]">
              <Settings className="w-4 h-4" />
            </div>
            <h2 id="app-settings-title" className="text-[17px] font-extrabold text-[var(--ms-text)]">
              Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded-[7px] hover:bg-[var(--ms-card-subtle)] cursor-pointer text-[var(--ms-muted)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="ms-scroll overflow-y-auto pr-0.5 space-y-4">
          {/* Connection Defaults */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-extrabold text-[var(--ms-text)] pb-1 border-b-2 border-[var(--ms-ink)]">
              Connection Defaults
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_92px_84px] gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Default Host / IP
                </label>
                <input
                  type="text"
                  value={defaultHost}
                  onChange={(e) => {
                    setDefaultHost(e.target.value);
                    setError(null);
                  }}
                  className="ms-input w-full h-9 px-3 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Default Port
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={defaultPort}
                  onChange={(e) => {
                    setDefaultPort(e.target.value);
                    setError(null);
                  }}
                  className="ms-input w-full h-9 px-3 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Default Unit ID
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={defaultUnitId}
                  onChange={(e) => {
                    setDefaultUnitId(e.target.value);
                    setError(null);
                  }}
                  className="ms-input w-full h-9 px-3 text-sm font-mono tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Timeout & Retry Policy */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-extrabold text-[var(--ms-text)] pb-1 border-b-2 border-[var(--ms-ink)]">
              Timeout, Retry &amp; Socket Pool
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Timeout (ms)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={connectionTimeoutMs}
                  onChange={(e) => {
                    setConnectionTimeoutMs(e.target.value);
                    setError(null);
                  }}
                  className="ms-input w-full h-9 px-2.5 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Read Retries
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={maxReadRetries}
                  onChange={(e) => {
                    setMaxReadRetries(e.target.value);
                    setError(null);
                  }}
                  className="ms-input w-full h-9 px-2.5 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Retry Delay (ms)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={retryDelayMs}
                  onChange={(e) => {
                    setRetryDelayMs(e.target.value);
                    setError(null);
                  }}
                  className="ms-input w-full h-9 px-2.5 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Idle Close (s)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={idleCloseSec}
                  onChange={(e) => {
                    setIdleCloseSec(e.target.value);
                    setError(null);
                  }}
                  className="ms-input w-full h-9 px-2.5 text-sm font-mono tabular-nums"
                />
              </div>
            </div>
            <p className="text-[11px] text-[var(--ms-muted)]">
              Retries apply strictly to idempotent reads (FC01–FC04). Write commands (FC05/06/15/16) are never silently retried.
            </p>
          </div>

          {/* Explorer & Polling Defaults */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-extrabold text-[var(--ms-text)] pb-1 border-b-2 border-[var(--ms-ink)]">
              Polling &amp; Explorer Defaults
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Poll (ms)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={defaultPollIntervalMs}
                  onChange={(e) => {
                    setDefaultPollIntervalMs(e.target.value);
                    setError(null);
                  }}
                  className="ms-input w-full h-9 px-2.5 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Scan FC
                </label>
                <select
                  value={defaultScanFc}
                  onChange={(e) => {
                    setDefaultScanFc(Number(e.target.value) as 1 | 2 | 3 | 4);
                    setError(null);
                  }}
                  className="ms-input w-full h-9 px-2 text-xs font-bold cursor-pointer"
                >
                  <option value={3}>FC03 Holding</option>
                  <option value={4}>FC04 Input</option>
                  <option value={1}>FC01 Coils</option>
                  <option value={2}>FC02 Discrete</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Scan Qty
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={defaultScanQty}
                  onChange={(e) => {
                    setDefaultScanQty(e.target.value);
                    setError(null);
                  }}
                  className="ms-input w-full h-9 px-2.5 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Byte Order
                </label>
                <select
                  value={defaultByteOrder}
                  onChange={(e) => setDefaultByteOrder(e.target.value as ByteOrder)}
                  className="ms-input w-full h-9 px-2 text-xs font-mono font-bold cursor-pointer"
                >
                  <option value="AB CD">AB CD</option>
                  <option value="CD AB">CD AB</option>
                  <option value="BA DC">BA DC</option>
                  <option value="DC BA">DC BA</option>
                </select>
              </div>
            </div>
            <label className="flex items-start gap-2 pt-1 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={applyToProfiles}
                onChange={(e) => setApplyToProfiles(e.target.checked)}
                className="mt-0.5 w-3.5 h-3.5 accent-[#1e60ff] cursor-pointer"
              />
              <span className="text-[11px] leading-snug text-[var(--ms-muted)]">
                Apply Timeout &amp; Poll Interval to all saved profiles (Demo PLC always follows these defaults).
              </span>
            </label>
          </div>

          {error && (
            <div className="rounded-[8px] border-2 border-[var(--ms-ink)] bg-[#ffcf33]/25 dark:bg-[#ffcf33]/15 px-3 py-2 text-xs font-bold text-[var(--ms-text)]">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t-2 border-[var(--ms-ink)]">
            <button
              type="button"
              onClick={handleReset}
              className="ms-btn ms-btn-surface h-9 inline-flex items-center gap-1.5 px-3 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="ms-btn ms-btn-surface h-9 px-3.5 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="ms-btn ms-btn-blue h-9 inline-flex items-center gap-1.5 px-4 text-xs font-extrabold cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Settings</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
