import { useEffect } from 'react';
import { ShieldAlert, X } from 'lucide-react';

export function ErrorPopup({ popup, onDismiss, onClearAndDismiss }) {
  useEffect(() => {
    if (!popup) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [popup, onDismiss]);

  if (!popup) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="nova-error-popup-title"
      aria-describedby="nova-error-popup-desc"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
      onClick={onDismiss}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-red-500/60 bg-[var(--nova-card)] shadow-2xl shadow-red-950/40 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-red-500/15 border-b border-red-500/30 px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-red-500/20 border border-red-500/40 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-red-500" />
            </div>
            <h2
              id="nova-error-popup-title"
              className="text-base font-bold text-red-500 truncate"
            >
              {popup.title || 'Download Unavailable'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close popup"
            className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-red-400 hover:text-red-300 hover:bg-red-500/15 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-5">
          <p
            id="nova-error-popup-desc"
            className="text-sm text-[var(--nova-text-body)] leading-relaxed"
          >
            {popup.message}
          </p>

          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onDismiss}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-[var(--nova-border-strong)] bg-[var(--nova-elevated-alt)] hover:bg-[var(--nova-elevated-hover)] text-sm font-medium text-[var(--nova-text)] transition-colors"
            >
              Close
            </button>
            {onClearAndDismiss && (
              <button
                type="button"
                onClick={onClearAndDismiss}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-sm font-semibold text-white transition-colors"
              >
                New Link
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
