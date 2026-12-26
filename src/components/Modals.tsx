import { useEffect, useState, type FormEvent } from 'react';
import { Plus, PlugZap, X } from 'lucide-react';
import type { ConnectionProfile, DataFormat, RegisterItem, RegisterTable } from '../lib/modbusTypes';
import { TABLE_META } from '../lib/modbusFormat';

interface TargetConfigModalProps {
  open: boolean;
  profile: ConnectionProfile;
  connecting: boolean;
  onClose: () => void;
  onSaveAndConnect: (next: ConnectionProfile) => void;
}

export function TargetConfigModal({
  open,
  profile,
  connecting,
  onClose,
  onSaveAndConnect,
}: TargetConfigModalProps) {
  const [name, setName] = useState(profile.name);
  const [host, setHost] = useState(profile.host);
  const [port, setPort] = useState(String(profile.port));
  const [unitId, setUnitId] = useState(String(profile.unitId));
  const [timeoutMs, setTimeoutMs] = useState(String(profile.timeoutMs));
  const [pollIntervalMs, setPollIntervalMs] = useState(String(profile.pollIntervalMs));

  useEffect(() => {
    if (!open) return;
    setName(profile.name);
    setHost(profile.host);
    setPort(String(profile.port));
    setUnitId(String(profile.unitId));
    setTimeoutMs(String(profile.timeoutMs));
    setPollIntervalMs(String(profile.pollIntervalMs));
  }, [open, profile]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const isDemo = host.trim().toLowerCase().startsWith('demo://');
    onSaveAndConnect({
      ...profile,
      id: isDemo ? 'demo-moxa-mb3180' : `tcp-${host.trim()}-${port}-${unitId}`,
      name: name.trim() || host.trim(),
      host: host.trim() || 'demo://moxa-mb3180',
      port: Math.min(65535, Math.max(1, Number(port) || 502)),
      unitId: Math.min(247, Math.max(0, Number(unitId) || 1)),
      timeoutMs: Math.min(8000, Math.max(300, Number(timeoutMs) || 2500)),
      pollIntervalMs: Math.min(10000, Math.max(250, Number(pollIntervalMs) || 1000)),
      mode: isDemo ? 'demo' : 'tcp',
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

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Display Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="ms-input w-full px-3 py-2 text-sm"
              placeholder="Moxa MGate MB3180"
            />
          </div>

          <div className="grid grid-cols-[1fr_92px] gap-2.5">
            <div>
              <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Host / IP Address</label>
              <input
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                className="ms-input w-full px-3 py-2 text-sm font-mono"
                placeholder="192.168.127.254"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Port</label>
              <input
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                className="ms-input w-full px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Unit ID</label>
              <input
                type="number"
                min={0}
                max={247}
                value={unitId}
                onChange={(e) => setUnitId(e.target.value)}
                className="ms-input w-full px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Timeout (ms)</label>
              <input
                type="number"
                min={300}
                max={8000}
                step={100}
                value={timeoutMs}
                onChange={(e) => setTimeoutMs(e.target.value)}
                className="ms-input w-full px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Poll (ms)</label>
              <input
                type="number"
                min={250}
                max={10000}
                step={250}
                value={pollIntervalMs}
                onChange={(e) => setPollIntervalMs(e.target.value)}
                className="ms-input w-full px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <p className="text-[11.5px] text-[var(--ms-muted)]">
            Tip: use <code className="font-mono">demo://moxa-mb3180</code> to test against the built-in simulated gateway.
          </p>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="ms-btn ms-btn-surface px-4 py-2 text-xs font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={connecting}
              className="ms-btn ms-btn-blue inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold cursor-pointer"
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
  onClose: () => void;
  onAdd: (reg: RegisterItem) => void;
}

export function AddRegisterModal({ open, onClose, onAdd }: AddRegisterModalProps) {
  const [table, setTable] = useState<RegisterTable>('holding');
  const [address, setAddress] = useState('10');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [unit, setUnit] = useState('');
  const [scale, setScale] = useState('1');
  const [format, setFormat] = useState<DataFormat>('UINT16');

  if (!open) return null;

  const isBit = table === 'coil' || table === 'discrete';

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const offset = Math.max(0, Math.min(65535, Math.round(Number(address) || 0)));
    const safeName = name.trim() || `${TABLE_META[table].short}_${offset}`;
    const item: RegisterItem = {
      id: `${table}-${offset}-${Date.now()}`,
      table,
      address: offset,
      name: safeName,
      description: description.trim() || `${TABLE_META[table].label} offset ${offset}`,
      unit: isBit ? undefined : unit.trim() || undefined,
      scale: isBit ? 1 : Number(scale) || 1,
      format: isBit ? 'BIN' : format,
      access: TABLE_META[table].access,
      rawValue: 0,
      hasValue: false,
      samples: [],
      min: 0,
      max: isBit ? 1 : 65535,
      updatedAt: null,
      autoMapped: false,
      aliases: [`${TABLE_META[table].short.toLowerCase()}_${offset}`],
    };
    onAdd(item);
    setName('');
    setDescription('');
    setUnit('');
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
        className="ms-card w-full max-w-[440px] p-5 sm:p-6"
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

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Table</label>
              <select
                value={table}
                onChange={(e) => setTable(e.target.value as RegisterTable)}
                className="ms-input w-full px-2.5 py-2 text-sm font-semibold cursor-pointer"
              >
                <option value="holding">Holding (FC03 / RW)</option>
                <option value="input">Input (FC04 / RO)</option>
                <option value="coil">Coil (FC01 / RW)</option>
                <option value="discrete">Discrete (FC02 / RO)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--ms-muted)] mb-1">Offset Address</label>
              <input
                type="number"
                min={0}
                max={65535}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="ms-input w-full px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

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
                  onChange={(e) => setFormat(e.target.value as DataFormat)}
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
                  type="number"
                  step="any"
                  value={scale}
                  onChange={(e) => setScale(e.target.value)}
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

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="ms-btn ms-btn-surface px-4 py-2 text-xs font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="ms-btn ms-btn-blue inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold cursor-pointer"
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
