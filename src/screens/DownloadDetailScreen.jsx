import { useEffect } from 'react';
import { Pause, Play, RotateCcw, X, XCircle } from 'lucide-react';

export function DownloadDetailScreen({
  task,
  onBack,
  onTogglePauseResume,
  onCancelTask,
  onRetryTask,
}) {
  useEffect(() => {
    if (!task) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onBack();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [task, onBack]);

  if (!task) return null;

  const pct = Math.round(Math.max(0, Math.min(100, task.progress || 0)));
  const isControllable = task.status === 'active' || task.status === 'paused' || task.status === 'queued';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="nova-detail-modal-title"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onBack}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-[var(--nova-border-strong)] bg-[var(--nova-modal)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[var(--nova-border-subtle)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="nova-detail-modal-title"
              className="text-base sm:text-lg font-bold text-[var(--nova-text)] truncate"
            >
              {task.fileName}
            </h2>
            <p className="text-xs text-[var(--nova-text-muted)] truncate mt-0.5">
              {task.domain} · {task.formatLabel} · {task.qualityLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            aria-label="Close transfer details"
            className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-[var(--nova-text-subtle)] hover:text-[var(--nova-text)] hover:bg-[var(--nova-hover-tint)] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div className="rounded-xl border border-violet-500/25 bg-[var(--nova-card-hero)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <span className="text-xs sm:text-sm font-medium text-[var(--nova-text-secondary)] capitalize">
                Status: <strong className="text-[var(--nova-text)]">{task.status}</strong>
              </span>
              <span className="text-base font-mono font-semibold tabular-nums text-[var(--nova-accent-text)]">
                {pct}%
              </span>
            </div>

            <div className="w-full h-2 rounded-full bg-[var(--nova-track)] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-violet-600 to-purple-400 transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>

            <div className="grid grid-cols-3 gap-3 pt-2 border-t border-[var(--nova-border-subtle)]">
              <div>
                <p className="text-[11px] text-[var(--nova-text-subtle)]">Speed</p>
                <p className="mt-0.5 text-xs sm:text-sm font-mono tabular-nums text-[var(--nova-text)]">{task.speedLabel}</p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--nova-text-subtle)]">Remaining</p>
                <p className="mt-0.5 text-xs sm:text-sm font-mono tabular-nums text-[var(--nova-text)]">{task.etaLabel}</p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--nova-text-subtle)]">File size</p>
                <p className="mt-0.5 text-xs sm:text-sm font-mono tabular-nums text-[var(--nova-text)]">{task.sizeLabel}</p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--nova-border)] bg-[var(--nova-card)] p-4 space-y-1.5">
            <p className="text-xs sm:text-sm text-[var(--nova-text-secondary)] leading-relaxed">{task.statusMessage}</p>
            {task.integrityLabel && (
              <p className="text-xs text-emerald-500 font-mono">{task.integrityLabel}</p>
            )}
            <p className="text-xs text-[var(--nova-text-subtle)] pt-1">
              Folder: <span className="text-[var(--nova-text-body)]">{task.destinationFolder}</span>
            </p>
            <p className="text-[11px] font-mono text-[var(--nova-text-dim)] break-all">{task.sourceUrl}</p>
          </div>

          {isControllable && (
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => onTogglePauseResume(task.id)}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-sm font-semibold text-white flex items-center justify-center gap-2 transition-colors"
              >
                {task.status === 'active' ? (
                  <>
                    <Pause className="w-4 h-4" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" />
                    <span>Resume</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => onCancelTask(task.id)}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[var(--nova-elevated-alt)] hover:bg-red-500/15 border border-red-500/35 text-sm font-semibold text-red-500 flex items-center justify-center gap-2 transition-colors"
              >
                <XCircle className="w-4 h-4" />
                <span>Cancel</span>
              </button>
            </div>
          )}

          {(task.status === 'failed' || task.status === 'cancelled') && onRetryTask && (
            <button
              type="button"
              onClick={() => onRetryTask(task.id)}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-sm font-semibold text-white flex items-center justify-center gap-2 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Retry Download</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
