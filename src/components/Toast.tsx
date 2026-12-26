import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export interface ToastMessage {
  id: number;
  text: string;
  tone?: 'success' | 'error';
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;
  const isError = toast.tone === 'error';

  return (
    <div className="fixed bottom-4 right-4 z-50 max-w-[92vw] sm:max-w-[380px] ms-toast-enter">
      <div className="ms-bar px-3.5 py-2.5 flex items-center gap-2.5 text-[13px] font-bold text-[var(--ms-text)]">
        {isError ? (
          <AlertCircle className="w-4 h-4 text-[#dc2626] dark:text-[#f87171] shrink-0" />
        ) : (
          <CheckCircle2 className="w-4 h-4 text-[#16a34a] dark:text-[#4ade80] shrink-0" />
        )}
        <span className="truncate">{toast.text}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="ml-1 p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 text-[var(--ms-muted)] cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
