import { ArrowUpDown, CheckCircle2, Download, History, Pause, Play, RotateCcw, Trash2, X, XCircle } from 'lucide-react';
import { EmptyState } from '../components/EmptyState.jsx';

const FILTER_TABS = [
  { id: 'active', label: 'Active' },
  { id: 'completed', label: 'Completed' },
  { id: 'failed', label: 'Failed' },
  { id: 'history', label: 'History' },
];

export function DownloadsScreen({
  downloads,
  selectedTab,
  onSelectTab,
  onOpenDetail,
  onTogglePauseResume,
  onCancelTask,
  onRemoveTask,
  onRetryTask,
  onCyclePriority,
  onClearHistory,
  onGoHome,
}) {
  const filtered = downloads.filter((task) => {
    if (selectedTab === 'active') {
      return task.status === 'active' || task.status === 'paused' || task.status === 'queued';
    }
    if (selectedTab === 'completed') return task.status === 'completed';
    if (selectedTab === 'failed') return task.status === 'failed' || task.status === 'cancelled';
    return true;
  });

  const hasClearableHistory = downloads.some(
    (t) => t.status === 'completed' || t.status === 'failed' || t.status === 'cancelled'
  );

  const emptyConfig = {
    active: {
      icon: Download,
      title: 'No active downloads',
      description: 'Active and paused downloads will show live progress, speed, and remaining time here.',
    },
    completed: {
      icon: CheckCircle2,
      title: 'No completed downloads',
      description: 'Finished files saved to your device will appear here and in your Library.',
    },
    failed: {
      icon: XCircle,
      title: 'No failed or cancelled downloads',
      description: 'Interrupted or cancelled transfers will appear here with retry controls.',
    },
    history: {
      icon: History,
      title: 'Download history is empty',
      description: 'Paste a media link on Home to begin building your download history.',
    },
  }[selectedTab] || {
    icon: Download,
    title: 'No active downloads',
    description: 'Active and paused downloads will show live progress, speed, and remaining time here.',
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--nova-text)]">Downloads</h2>
          <p className="mt-0.5 text-xs sm:text-sm text-[var(--nova-text-muted)]">
            Track active transfers and download history
          </p>
        </div>

        {hasClearableHistory && (
          <button
            type="button"
            onClick={onClearHistory}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-[var(--nova-border-strong)] bg-[var(--nova-card)] hover:bg-[var(--nova-elevated-hover)] text-sm font-medium text-[var(--nova-accent-text)] flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-4 h-4" />
            <span>Clear History</span>
          </button>
        )}
      </div>

      {/* Segmented filter tabs */}
      <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[var(--nova-card)] border border-[var(--nova-border)] overflow-x-auto transition-colors duration-200">
        {FILTER_TABS.map((tab) => {
          const isActive = tab.id === selectedTab;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`min-h-[40px] px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-[var(--nova-accent-soft)] text-[var(--nova-text)] border border-violet-500/40'
                  : 'text-[var(--nova-text-muted)] hover:text-[var(--nova-text)] border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={emptyConfig.icon}
          title={emptyConfig.title}
          description={emptyConfig.description}
          actionLabel="Download a URL"
          onAction={onGoHome}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((task) => {
            const pct = Math.round(Math.max(0, Math.min(100, task.progress || 0)));
            const isControllable =
              task.status === 'active' || task.status === 'paused' || task.status === 'queued';

            return (
              <div
                key={task.id}
                className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-card)] p-5 space-y-3.5 transition-colors duration-200"
              >
                <div className="flex items-start justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(task.id)}
                    className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-lg"
                  >
                    <p className="text-base font-semibold text-[var(--nova-text)] truncate">{task.fileName}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--nova-text-subtle)]">
                      <span>{task.domain}</span>
                      <span aria-hidden="true">·</span>
                      <span>{task.formatLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{task.qualityLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize text-[var(--nova-accent-text)] font-medium">{task.status}</span>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {isControllable ? (
                      <>
                        {task.status === 'queued' && onCyclePriority && (
                          <button
                            type="button"
                            onClick={() => onCyclePriority(task.id)}
                            aria-label={`Priority: ${task.priority || 'normal'}`}
                            title={`Priority: ${task.priority || 'normal'}`}
                            className="min-w-[44px] min-h-[44px] px-2 rounded-xl hover:bg-[var(--nova-hover-tint)] flex items-center justify-center gap-1 text-xs font-medium text-[var(--nova-text-secondary)] hover:text-[var(--nova-text)] transition-colors capitalize"
                          >
                            <ArrowUpDown className="w-3.5 h-3.5 text-[var(--nova-accent-text)]" />
                            <span>{task.priority || 'normal'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onTogglePauseResume(task.id)}
                          aria-label={task.status === 'active' ? 'Pause download' : 'Resume download'}
                          className="min-w-[44px] min-h-[44px] rounded-xl hover:bg-[var(--nova-hover-tint)] flex items-center justify-center text-[var(--nova-accent-text)] transition-colors"
                        >
                          {task.status === 'active' ? (
                            <Pause className="w-4 h-4" />
                          ) : (
                            <Play className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onCancelTask(task.id)}
                          aria-label="Cancel download"
                          className="min-w-[44px] min-h-[44px] rounded-xl hover:bg-red-500/15 flex items-center justify-center text-red-500 transition-colors"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </>
                    ) : (
                      <>
                        {(task.status === 'failed' || task.status === 'cancelled') && onRetryTask && (
                          <button
                            type="button"
                            onClick={() => onRetryTask(task.id)}
                            aria-label="Retry download"
                            className="min-w-[44px] min-h-[44px] rounded-xl hover:bg-[var(--nova-hover-tint)] flex items-center justify-center text-[var(--nova-accent-text)] transition-colors"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onRemoveTask(task.id)}
                          aria-label="Remove from list"
                          className="min-w-[44px] min-h-[44px] rounded-xl hover:bg-[var(--nova-hover-tint)] flex items-center justify-center text-[var(--nova-text-subtle)] hover:text-[var(--nova-text)] transition-colors"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="w-full h-1.5 rounded-full bg-[var(--nova-track)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-violet-600 to-purple-400 transition-all duration-200"
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--nova-text-subtle)]">
                  <span className="font-mono tabular-nums">
                    {pct}% · {task.speedLabel} · {task.etaLabel}
                  </span>
                  <span className="truncate max-w-md text-[var(--nova-text-muted)]">{task.statusMessage}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
