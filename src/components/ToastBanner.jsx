import { X } from 'lucide-react';

export function ToastBanner({ message, onDismiss }) {
  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-6 right-4 left-4 md:left-auto md:max-w-sm z-50 rounded-xl bg-[var(--nova-toast-bg)] border border-violet-500/40 shadow-xl px-4 py-3 flex items-center justify-between gap-3"
    >
      <p className="text-sm text-[var(--nova-text-primary)]">{message}</p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss message"
        className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[var(--nova-text-muted)] hover:text-[var(--nova-text)] hover:bg-[var(--nova-hover-tint)] transition-colors shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
