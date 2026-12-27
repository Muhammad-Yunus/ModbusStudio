import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  FileJson,
  FolderOpen,
  Pencil,
  Plus,
  PlugZap,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AppSettings, ConnectionProfile } from '../lib/modbusTypes';
import { validateTargetFields, type TargetFieldErrors } from '../lib/modbusFormat';
import { ModbusLogo } from './ModbusLogo';
import { ZigzagDivider } from './ZigzagDivider';

interface LandingViewProps {
  appSettings: AppSettings;
  savedProfiles: ConnectionProfile[];
  connecting: boolean;
  connectionError: string | null;
  connectionHint: string | null;
  onConnectTarget: (host: string, port: number, unitId: number, name?: string) => void;
  onConnectProfile: (profile: ConnectionProfile) => void;
  onSaveProfile: (profile: ConnectionProfile, isEdit: boolean) => void;
  onLaunchDemo: () => void;
  onDeleteProfile: (id: string) => void;
}

export function LandingView({
  appSettings,
  savedProfiles,
  connecting,
  connectionError,
  connectionHint,
  onConnectTarget,
  onConnectProfile,
  onSaveProfile,
  onLaunchDemo,
  onDeleteProfile,
}: LandingViewProps) {
  const [host, setHost] = useState(appSettings.defaultHost);
  const [port, setPort] = useState(String(appSettings.defaultPort));
  const [unitId, setUnitId] = useState(String(appSettings.defaultUnitId));
  const dirtyRef = useRef({ host: false, port: false, unitId: false });
  const [formErrors, setFormErrors] = useState<TargetFieldErrors>({});

  useEffect(() => {
    if (!dirtyRef.current.host) setHost(appSettings.defaultHost);
    if (!dirtyRef.current.port) setPort(String(appSettings.defaultPort));
    if (!dirtyRef.current.unitId) setUnitId(String(appSettings.defaultUnitId));
  }, [appSettings.defaultHost, appSettings.defaultPort, appSettings.defaultUnitId]);

  const [showProfiles, setShowProfiles] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftHost, setDraftHost] = useState('');
  const [draftPort, setDraftPort] = useState(String(appSettings.defaultPort));
  const [draftUnit, setDraftUnit] = useState(String(appSettings.defaultUnitId));
  const [draftTimeout, setDraftTimeout] = useState(String(appSettings.connectionTimeoutMs));
  const [draftPoll, setDraftPoll] = useState(String(appSettings.defaultPollIntervalMs));
  const [draftErrors, setDraftErrors] = useState<TargetFieldErrors & { general?: string }>({});

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const res = validateTargetFields({ host, port, unitId, allowDemo: true });
    if (!res.ok || !res.value) {
      setFormErrors(res.errors);
      return;
    }
    setFormErrors({});
    onConnectTarget(res.value.host, res.value.port, res.value.unitId);
  };

  const openCreateForm = () => {
    setEditingId(null);
    setDraftName('');
    setDraftHost(host.trim() || appSettings.defaultHost);
    setDraftPort(port.trim() || String(appSettings.defaultPort));
    setDraftUnit(unitId.trim() || String(appSettings.defaultUnitId));
    setDraftTimeout(String(appSettings.connectionTimeoutMs));
    setDraftPoll(String(appSettings.defaultPollIntervalMs));
    setDraftErrors({});
    setEditorOpen(true);
  };

  const openEditForm = (profile: ConnectionProfile) => {
    setEditingId(profile.id);
    setDraftName(profile.name);
    setDraftHost(profile.host);
    setDraftPort(String(profile.port));
    setDraftUnit(String(profile.unitId));
    setDraftTimeout(String(profile.timeoutMs));
    setDraftPoll(String(profile.pollIntervalMs));
    setDraftErrors({});
    setEditorOpen(true);
  };

  const closeProfilesModal = () => {
    setShowProfiles(false);
    setEditorOpen(false);
    setEditingId(null);
    setDraftErrors({});
  };

  const buildDraftProfile = (): ConnectionProfile | null => {
    const res = validateTargetFields({
      host: draftHost,
      port: draftPort,
      unitId: draftUnit,
      timeoutMs: draftTimeout,
      pollIntervalMs: draftPoll,
      allowDemo: true,
    });
    if (!res.ok || !res.value) {
      setDraftErrors(res.errors);
      return null;
    }
    if (res.value.isDemo && !editingId) {
      setDraftErrors({ general: 'Demo gateway is already available in Saved Profiles.' });
      return null;
    }

    const existing = editingId ? savedProfiles.find((p) => p.id === editingId) : undefined;
    const cleanName = draftName.trim() || `Modbus ${res.value.host}`;

    return {
      ...existing,
      id: existing ? existing.id : `profile-${Date.now()}`,
      name: cleanName,
      host: res.value.host,
      port: res.value.port,
      unitId: res.value.unitId,
      timeoutMs: res.value.timeoutMs,
      pollIntervalMs: res.value.pollIntervalMs,
      mode: res.value.isDemo ? 'demo' : 'tcp',
    };
  };

  const handleSaveDraft = (e: FormEvent, connectAfter = false) => {
    e.preventDefault();
    const built = buildDraftProfile();
    if (!built) return;
    setDraftErrors({});
    onSaveProfile(built, Boolean(editingId));
    setHost(built.host);
    setPort(String(built.port));
    setUnitId(String(built.unitId));
    setFormErrors({});

    if (connectAfter) {
      closeProfilesModal();
      onConnectProfile(built);
    } else {
      setEditorOpen(false);
      setEditingId(null);
    }
  };

  const firstFormError = formErrors.host || formErrors.port || formErrors.unitId;
  const firstDraftError =
    draftErrors.general ||
    draftErrors.host ||
    draftErrors.port ||
    draftErrors.unitId ||
    draftErrors.timeoutMs ||
    draftErrors.pollIntervalMs;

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
          <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_90px_82px] gap-2.5 text-left">
              <div>
                <label htmlFor="ms-host" className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Host / IP Address
                </label>
                <input
                  id="ms-host"
                  type="text"
                  value={host}
                  aria-invalid={Boolean(formErrors.host)}
                  onChange={(e) => {
                    dirtyRef.current.host = true;
                    setHost(e.target.value);
                    if (formErrors.host) setFormErrors((prev) => ({ ...prev, host: undefined }));
                  }}
                  placeholder="192.168.127.254"
                  className={`ms-input w-full h-9 px-3 text-sm font-mono tabular-nums ${
                    formErrors.host ? 'border-[#dc2626]' : ''
                  }`}
                />
              </div>
              <div>
                <label htmlFor="ms-port" className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Port
                </label>
                <input
                  id="ms-port"
                  type="text"
                  inputMode="numeric"
                  value={port}
                  aria-invalid={Boolean(formErrors.port)}
                  onChange={(e) => {
                    dirtyRef.current.port = true;
                    setPort(e.target.value);
                    if (formErrors.port) setFormErrors((prev) => ({ ...prev, port: undefined }));
                  }}
                  placeholder="5020"
                  className={`ms-input w-full h-9 px-3 text-sm font-mono tabular-nums ${
                    formErrors.port ? 'border-[#dc2626]' : ''
                  }`}
                />
              </div>
              <div>
                <label htmlFor="ms-unit" className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                  Unit ID
                </label>
                <input
                  id="ms-unit"
                  type="text"
                  inputMode="numeric"
                  value={unitId}
                  aria-invalid={Boolean(formErrors.unitId)}
                  onChange={(e) => {
                    dirtyRef.current.unitId = true;
                    setUnitId(e.target.value);
                    if (formErrors.unitId) setFormErrors((prev) => ({ ...prev, unitId: undefined }));
                  }}
                  placeholder="1"
                  className={`ms-input w-full h-9 px-3 text-sm font-mono tabular-nums ${
                    formErrors.unitId ? 'border-[#dc2626]' : ''
                  }`}
                />
              </div>
            </div>

            {firstFormError && (
              <div className="text-left rounded-[10px] border-2 border-[var(--ms-ink)] bg-[#ffcf33]/25 dark:bg-[#ffcf33]/15 px-3 py-2 text-xs font-bold text-[var(--ms-text)]">
                {firstFormError}
              </div>
            )}

            {connectionError && !firstFormError && (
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
                onClick={() => {
                  setEditorOpen(false);
                  setShowProfiles(true);
                }}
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

      {/* Saved Profiles Modal with Create, Edit/Rename, and Delete */}
      {showProfiles && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={closeProfilesModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="saved-profiles-title"
            className="ms-card w-full max-w-[490px] p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 mb-3.5">
              <div className="flex items-center gap-2 min-w-0">
                {editorOpen && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditorOpen(false);
                      setEditingId(null);
                      setDraftErrors({});
                    }}
                    aria-label="Back to saved profiles"
                    className="p-1.5 rounded-[7px] hover:bg-[var(--ms-card-subtle)] cursor-pointer text-[var(--ms-muted)] shrink-0"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <h2 id="saved-profiles-title" className="text-[16px] font-extrabold text-[var(--ms-text)] truncate">
                  {editorOpen
                    ? editingId
                      ? 'Edit Profile'
                      : 'Save New Profile'
                    : `Saved Profiles (${savedProfiles.length})`}
                </h2>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {!editorOpen && (
                  <button
                    type="button"
                    onClick={openCreateForm}
                    className="ms-btn ms-btn-yellow h-8 inline-flex items-center gap-1 px-2.5 text-xs font-extrabold cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Save Current</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeProfilesModal}
                  aria-label="Close saved profiles"
                  className="p-1.5 rounded-[7px] hover:bg-[var(--ms-card-subtle)] cursor-pointer text-[var(--ms-muted)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {editorOpen ? (
              <form onSubmit={(e) => handleSaveDraft(e, false)} noValidate className="space-y-3 text-left">
                <div>
                  <label htmlFor="profile-name" className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                    Profile Name
                  </label>
                  <input
                    id="profile-name"
                    type="text"
                    autoFocus
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="e.g. Chiller PLC Line 1"
                    className="ms-input w-full h-9 px-3 text-sm"
                  />
                </div>

                <div className="grid grid-cols-[1fr_92px] gap-2.5">
                  <div>
                    <label htmlFor="profile-host" className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                      Host / IP Address
                    </label>
                    <input
                      id="profile-host"
                      type="text"
                      value={draftHost}
                      onChange={(e) => {
                        setDraftHost(e.target.value);
                        setDraftErrors((prev) => ({ ...prev, host: undefined, general: undefined }));
                      }}
                      placeholder="192.168.127.254"
                      className={`ms-input w-full h-9 px-3 text-sm font-mono tabular-nums ${
                        draftErrors.host ? 'border-[#dc2626]' : ''
                      }`}
                    />
                  </div>
                  <div>
                    <label htmlFor="profile-port" className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                      Port
                    </label>
                    <input
                      id="profile-port"
                      type="text"
                      inputMode="numeric"
                      value={draftPort}
                      onChange={(e) => {
                        setDraftPort(e.target.value);
                        setDraftErrors((prev) => ({ ...prev, port: undefined }));
                      }}
                      className={`ms-input w-full h-9 px-3 text-sm font-mono tabular-nums ${
                        draftErrors.port ? 'border-[#dc2626]' : ''
                      }`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="profile-unit" className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                      Unit ID
                    </label>
                    <input
                      id="profile-unit"
                      type="text"
                      inputMode="numeric"
                      value={draftUnit}
                      onChange={(e) => {
                        setDraftUnit(e.target.value);
                        setDraftErrors((prev) => ({ ...prev, unitId: undefined }));
                      }}
                      className={`ms-input w-full h-9 px-3 text-sm font-mono tabular-nums ${
                        draftErrors.unitId ? 'border-[#dc2626]' : ''
                      }`}
                    />
                  </div>
                  <div>
                    <label htmlFor="profile-timeout" className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                      Timeout (ms)
                    </label>
                    <input
                      id="profile-timeout"
                      type="text"
                      inputMode="numeric"
                      value={draftTimeout}
                      onChange={(e) => {
                        setDraftTimeout(e.target.value);
                        setDraftErrors((prev) => ({ ...prev, timeoutMs: undefined }));
                      }}
                      className={`ms-input w-full h-9 px-3 text-sm font-mono tabular-nums ${
                        draftErrors.timeoutMs ? 'border-[#dc2626]' : ''
                      }`}
                    />
                  </div>
                  <div>
                    <label htmlFor="profile-poll" className="block text-[11px] font-bold text-[var(--ms-muted)] mb-1">
                      Poll (ms)
                    </label>
                    <input
                      id="profile-poll"
                      type="text"
                      inputMode="numeric"
                      value={draftPoll}
                      onChange={(e) => {
                        setDraftPoll(e.target.value);
                        setDraftErrors((prev) => ({ ...prev, pollIntervalMs: undefined }));
                      }}
                      className={`ms-input w-full h-9 px-3 text-sm font-mono tabular-nums ${
                        draftErrors.pollIntervalMs ? 'border-[#dc2626]' : ''
                      }`}
                    />
                  </div>
                </div>

                {firstDraftError && (
                  <div className="rounded-[8px] border-2 border-[var(--ms-ink)] bg-[#ffcf33]/25 dark:bg-[#ffcf33]/15 px-3 py-2 text-xs font-bold text-[var(--ms-text)]">
                    {firstDraftError}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditorOpen(false);
                      setEditingId(null);
                      setDraftErrors({});
                    }}
                    className="ms-btn ms-btn-surface h-9 px-3.5 text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="ms-btn ms-btn-yellow h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-extrabold cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{editingId ? 'Save Changes' : 'Save Profile'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={(e) => handleSaveDraft(e, true)}
                    className="ms-btn ms-btn-blue h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-extrabold cursor-pointer whitespace-nowrap"
                  >
                    <PlugZap className="w-3.5 h-3.5" />
                    <span>{connecting ? 'Connecting...' : 'Save & Connect'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="ms-scroll max-h-[340px] overflow-y-auto space-y-2 pr-0.5">
                {savedProfiles.map((profile) => (
                  <div
                    key={profile.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-[10px] border-2 border-[var(--ms-ink)] bg-[var(--ms-card-subtle)] hover:bg-[var(--ms-row-active)] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        closeProfilesModal();
                        if (profile.mode === 'demo') {
                          onLaunchDemo();
                        } else {
                          setHost(profile.host);
                          setPort(String(profile.port));
                          setUnitId(String(profile.unitId));
                          setFormErrors({});
                          onConnectProfile(profile);
                        }
                      }}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="text-[13px] font-extrabold text-[var(--ms-text)] truncate flex items-center gap-2">
                        <span className="truncate">{profile.name}</span>
                        {profile.mode === 'demo' && (
                          <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-[5px] bg-[#ffcf33] text-[#111111] border-[1.5px] border-[#111111] leading-none shrink-0">
                            Demo
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--ms-muted)] tabular-nums truncate mt-0.5">
                        {profile.host}:{profile.port} · Unit {profile.unitId} · {profile.timeoutMs}/{profile.pollIntervalMs}ms
                      </div>
                    </button>

                    {profile.mode !== 'demo' && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditForm(profile)}
                          title="Edit / rename profile"
                          aria-label={`Edit ${profile.name}`}
                          className="p-1.5 rounded-[7px] text-[var(--ms-muted)] hover:text-[var(--ms-text)] hover:bg-[var(--ms-card)] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteProfile(profile.id)}
                          title="Remove saved profile"
                          aria-label={`Remove ${profile.name}`}
                          className="p-1.5 rounded-[7px] text-[var(--ms-muted)] hover:text-[var(--ms-text)] hover:bg-[var(--ms-card)] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}

                {savedProfiles.filter((p) => p.mode !== 'demo').length === 0 && (
                  <p className="text-center text-[11.5px] font-medium text-[var(--ms-muted)] pt-2 pb-1">
                    No custom profiles saved yet. Click <strong className="text-[var(--ms-text)]">Save Current</strong> to name and save your target settings.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
