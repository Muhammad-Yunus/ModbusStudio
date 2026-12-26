import {
  Moon,
  Plus,
  PlugZap,
  Settings,
  Sparkles,
  Sun,
  Terminal,
  Unplug,
} from 'lucide-react';

interface HeaderProps {
  view: 'landing' | 'workspace';
  darkMode: boolean;
  connected: boolean;
  connecting: boolean;
  onToggleDark: () => void;
  onGoHome: () => void;
  onLaunchDemo: () => void;
  onAddRegister?: () => void;
  onToggleConnection?: () => void;
  onOpenPacketLog?: () => void;
  onOpenSettings: () => void;
}

export function Header({
  view,
  darkMode,
  connected,
  connecting,
  onToggleDark,
  onGoHome,
  onLaunchDemo,
  onAddRegister,
  onToggleConnection,
  onOpenPacketLog,
  onOpenSettings,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-40 w-full bg-[var(--ms-card)] border-b-2 border-[var(--ms-ink)]">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-[56px] flex items-center justify-between gap-4">
        {/* Zone 1: Brand wordmark + optional back action in workspace */}
        <div className="flex items-center gap-3 min-w-0 shrink-0">
          <button
            type="button"
            onClick={onGoHome}
            className="ms-btn ms-btn-yellow h-9 inline-flex items-center justify-center px-3 text-[13px] sm:text-sm font-extrabold tracking-tight whitespace-nowrap shrink-0 cursor-pointer"
          >
            Modbus Studio
          </button>
        </div>

        {/* Zone 2: Right actions (strictly uniform h-9 across every button) */}
        <div className="flex items-center gap-2 shrink-0">
          {view === 'workspace' && (
            <>
              <button
                type="button"
                onClick={onAddRegister}
                className="ms-btn ms-btn-surface h-9 hidden sm:inline-flex items-center justify-center gap-1.5 px-3 text-[13px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Reg</span>
              </button>
              <button
                type="button"
                onClick={onToggleConnection}
                disabled={connecting}
                className={`ms-btn h-9 inline-flex items-center justify-center gap-1.5 px-3 text-[13px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                  connected ? 'ms-btn-surface' : 'ms-btn-blue'
                }`}
              >
                {connected ? (
                  <>
                    <Unplug className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Disconnect</span>
                  </>
                ) : (
                  <>
                    <PlugZap className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{connecting ? 'Connecting...' : 'Connect'}</span>
                  </>
                )}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onOpenPacketLog}
            title="Open Bus Monitor & Frame Log"
            aria-label="Open Bus Monitor"
            className="ms-btn ms-btn-dark w-9 h-9 inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Terminal className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleDark}
            title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="ms-btn ms-btn-surface w-9 h-9 inline-flex items-center justify-center shrink-0 cursor-pointer text-amber-500 dark:text-amber-300"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4 fill-amber-400 text-amber-500" />}
          </button>

          {view === 'landing' && (
            <button
              type="button"
              onClick={onLaunchDemo}
              className="ms-btn ms-btn-blue h-9 inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 text-[13px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Demo PLC</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            title="Global Settings (Timeout, Retries, Defaults)"
            aria-label="Open Settings"
            className="ms-btn ms-btn-surface w-9 h-9 inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
