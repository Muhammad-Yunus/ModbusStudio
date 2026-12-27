import { useEffect, useRef } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';

export interface ConfirmDialogState {
  title: string;
  description: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning';
  onConfirm: () => void;
}

interface ConfirmDialogProps {
  dialog: ConfirmDialogState | null;
  onClose: () => void;
}

export function ConfirmDialog({ dialog, onClose }: ConfirmDialogProps) {
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!dialog) return;
    cancelBtnRef.current?.focus();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [dialog, onClose]);

  if (!dialog) return null;

  const isDanger = (dialog.variant ?? 'danger') === 'danger';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="ms-confirm-title"
      aria-describedby="ms-confirm-desc"
      onClick={onClose}
    >
      <div
        className="ms-card w-full max-w-[420px] overflow-hidden bg-[var(--ms-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b-2 border-[var(--ms-ink)] flex items-center justify-between gap-3 bg-[var(--ms-card)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-[8px] border-2 border-[#111111] shadow-[2px_2px_0px_#111111] flex items-center justify-center shrink-0 ${
                isDanger ? 'bg-[#ef4444] text-white' : 'bg-[#ffcf33] text-[#111111]'
              }`}
            >
              {isDanger ? <Trash2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            </div>
            <h2
              id="ms-confirm-title"
              className="text-[15px] font-extrabold text-[var(--ms-text)] leading-tight truncate"
            >
              {dialog.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close confirmation dialog"
            className="ms-btn ms-btn-surface w-8 h-8 inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-4 space-y-2.5">
          <p
            id="ms-confirm-desc"
            className="text-[13px] font-semibold text-[var(--ms-text)] leading-relaxed"
          >
            {dialog.description}
          </p>
          {dialog.detail && (
            <div className="rounded-[8px] border-2 border-[var(--ms-ink)]/30 bg-[var(--ms-card-subtle)] px-3 py-2 font-mono text-[11px] font-bold text-[var(--ms-muted)] break-all">
              {dialog.detail}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t-2 border-[var(--ms-ink)] bg-[var(--ms-card-subtle)] flex items-center justify-end gap-2">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={onClose}
            className="ms-btn ms-btn-surface h-9 px-3.5 text-xs font-bold cursor-pointer"
          >
            {dialog.cancelLabel ?? 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => {
              const action = dialog.onConfirm;
              onClose();
              action();
            }}
            className={`ms-btn h-9 px-4 text-xs font-extrabold cursor-pointer ${
              isDanger
                ? 'bg-[#ef4444] text-white border-2 border-[#111111] shadow-[2px_2px_0px_#111111] hover:bg-[#dc2626]'
                : 'ms-btn-yellow'
            }`}
          >
            {dialog.confirmLabel ?? 'Remove'}
          </button>
        </div>
      </div>
    </div>
  );
}
