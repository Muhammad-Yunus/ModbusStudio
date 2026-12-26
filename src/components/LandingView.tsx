import { useState, type FormEvent } from 'react';
import {
  FileJson,
  FolderOpen,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ConnectionProfile } from '../lib/modbusTypes';
import { ModbusLogo } from './ModbusLogo';
import { ZigzagDivider } from './ZigzagDivider';

interface LandingViewProps {
  savedProfiles: ConnectionProfile[];
  connecting: boolean;
  connectionError: string | null;
  connectionHint: string | null;
  onConnectTarget: (host: string, port: number, unitId: number, name?: string) => void;
  onLaunchDemo: () => void;
  onDeleteProfile: (id: string) => void;
}

export function LandingView({
  savedProfiles,
  connecting,
  connectionError,
  connectionHint,
  onConnectTarget,
  onLaunchDemo,
  onDeleteProfile,
}: LandingViewProps) {
  const [host, setHost] = useState('192.168.127.254');
  const [port, setPort] = useState('502');
  const [unitId, setUnitId] = useState('1');
  const [showProfiles, setShowProfiles] = useState(false);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsedPort = Number(port) || 502;
    const parsedUnit = Number(unitId);
    const safeUnit = Number.isFinite(parsedUnit) ? Math.min(247, Math.max(0, Math.round(parsedUnit))) : 1;
    onConnectTarget(host.trim() || '192.168.127.254', parsedPort, safeUnit);
  };

  return (
    <main className="relative flex-1 flex flex-col items-center justify-center px-4 sm:px-6 py-4 sm:py-6 overflow-x-hidden">
      {/* Split two-tone backdrop with sawtooth zigzag divider at ~half height */}
      <div className="pointer-events-none absolute inset-0 flex flex-col" aria-hidden="true">
        <div className="h-[52%] ms-hero-bg shrink-0" />
        <ZigzagDivider />
        <div className="flex-1 ms-cream-bg" />
      </div>

      <div className="relative z-10 w-full max-w-[780px] mx-auto text-center">
        {/* Compacted 3D Sticker Wordmark */}
        <ModbusLogo compact className="mb-2" />

        {/* Yellow-highlighted headline bar */}
        <h1 className="text-[20px] sm:text-[26px] md:text-[30px] font-extrabold tracking-tight text-[#111111] leading-tight mb-5 sm:mb-6 text-balance">
          <span className="bg-[#ffcf33] px-3 py-0.5 inline-block box-decoration-clone">
            Modbus TCP Explorer for PLC &amp; Gateway
          </span>
        </h1>

        {/* Main Centered Connection Card bridging the zigzag seam */}
        <div className="ms-card max-w-[560px] mx-auto p-5 sm:p-6 text-center">
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_90px_82px] gap-2.5 text-left">
              <div>
                <label htmlFor="ms-host" className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Host / IP Address
                </label>
                <input
                  id="ms-host"
                  type="text"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="192.168.127.254"
                  className="ms-input w-full h-9 px-3 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="ms-port" className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Port
                </label>
                <input
                  id="ms-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  className="ms-input w-full h-9 px-3 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="ms-unit" className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Unit ID
                </label>
                <input
                  id="ms-unit"
                  type="number"
                  min={0}
                  max={247}
                  value={unitId}
                  onChange={(e) => setUnitId(e.target.value)}
                  className="ms-input w-full h-9 px-3 text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            {connectionError && (
              <div className="text-left rounded-[10px] border-2 border-[var(--ms-ink)] bg-[#ffcf33]/25 dark:bg-[#ffcf33]/15 p-2.5 text-xs">
                <div className="font-extrabold text-[var(--ms-text)]">{connectionError}</div>
                {connectionHint && (
                  <div className="text-[var(--ms-muted)] mt-0.5 leading-snug">{connectionHint}</div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="submit"
                disabled={connecting}
                className="ms-btn ms-btn-blue h-10 inline-flex items-center justify-center gap-2 px-4 text-[13px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderOpen className="w-4 h-4" />
                <span>{connecting ? 'Connecting...' : 'Connect Target'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowProfiles(true)}
                className="ms-btn ms-btn-surface h-10 inline-flex items-center justify-center gap-1.5 px-4 text-[13px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileJson className="w-4 h-4" />
                <span>Saved Profiles ({savedProfiles.length})</span>
              </button>

              <button
                type="button"
                onClick={onLaunchDemo}
                className="ms-btn ms-btn-yellow h-10 inline-flex items-center justify-center gap-1.5 px-4 text-[13px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>Try Demo</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Saved Profiles Modal (keeps main landing screen strictly single-screen & scroll-free) */}
      {showProfiles && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setShowProfiles(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="saved-profiles-title"
            className="ms-card w-full max-w-[460px] p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 mb-3.5">
              <h2 id="saved-profiles-title" className="text-[16px] font-extrabold text-[var(--ms-text)]">
                Saved Profiles ({savedProfiles.length})
              </h2>
              <button
                type="button"
                onClick={() => setShowProfiles(false)}
                aria-label="Close saved profiles"
                className="p-1.5 rounded-[7px] hover:bg-[var(--ms-card-subtle)] cursor-pointer text-[var(--ms-muted)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="ms-scroll max-h-[320px] overflow-y-auto space-y-2 pr-0.5">
              {savedProfiles.length === 0 ? (
                <div className="py-8 text-center text-xs font-medium text-[var(--ms-muted)]">
                  No saved profiles yet. Connect to a target to save it automatically.
                </div>
              ) : (
                savedProfiles.map((profile) => (
                  <div
                    key={profile.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-[10px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card-subtle)] hover:bg-[var(--ms-row-active)] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setShowProfiles(false);
                        if (profile.mode === 'demo') {
                          onLaunchDemo();
                        } else {
                          setHost(profile.host);
                          setPort(String(profile.port));
                          setUnitId(String(profile.unitId));
                          onConnectTarget(profile.host, profile.port, profile.unitId, profile.name);
                        }
                      }}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="text-[13px] font-extrabold text-[var(--ms-text)] truncate flex items-center gap-2">
                        <span>{profile.name}</span>
                        {profile.mode === 'demo' && (
                          <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-[5px] bg-[#ffcf33] text-[#111111] border-[1.5px] border-[#111111] leading-none">
                            Demo
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--ms-muted)] tabular-nums truncate mt-0.5">
                        {profile.host}:{profile.port} · Unit {profile.unitId}
                      </div>
                    </button>
                    {profile.mode !== 'demo' && (
                      <button
                        type="button"
                        onClick={() => onDeleteProfile(profile.id)}
                        title="Remove saved profile"
                        aria-label={`Remove ${profile.name}`}
                        className="p-1.5 rounded-[7px] text-[var(--ms-muted)] hover:text-[var(--ms-text)] hover:bg-[var(--ms-card)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
