import { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, Download, Globe, Loader2, ShieldAlert, X } from 'lucide-react';
import { EmptyState } from '../components/EmptyState.jsx';

export function AnalysisScreen({
  analysis,
  defaultFolder,
  activeDownloadTask,
  onBack,
  onQueueDownload,
  onCancelTask,
}) {
  const [selectedFormatId, setSelectedFormatId] = useState(analysis?.formats?.[0]?.id || 'original');
  const [selectedQualityId, setSelectedQualityId] = useState(analysis?.qualities?.[0]?.id || 'original');

  useEffect(() => {
    if (analysis) {
      setSelectedFormatId(analysis.formats?.[0]?.id || 'original');
      setSelectedQualityId(analysis.qualities?.[0]?.id || 'original');
    }
  }, [analysis]);

  if (!analysis) {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] inline-flex items-center gap-2 text-sm font-medium text-[var(--nova-text-secondary)] hover:text-[var(--nova-text)] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Home</span>
        </button>

        <EmptyState
          icon={Globe}
          title="No link selected"
          description="Return to Home and paste a media link to pick format and quality."
          actionLabel="Go to Home"
          onAction={onBack}
        />
      </div>
    );
  }

  const isVerified = analysis.status === 'verified';
  const selectedFormat = analysis.formats.find((f) => f.id === selectedFormatId);
  const selectedQuality = analysis.qualities.find((q) => q.id === selectedQualityId);
  const selectedCanDownloadDirectly =
    selectedQuality?.canDownloadDirectly ?? Boolean(analysis.canDownloadDirectly);
  const canStartDownload = analysis.status !== 'provider_required' && analysis.status !== 'server_error';

  const isDownloadingNow =
    Boolean(activeDownloadTask) &&
    (activeDownloadTask.status === 'active' || activeDownloadTask.status === 'queued');
  const downloadFailed = activeDownloadTask?.status === 'failed';
  const pct = Math.round(Math.max(0, Math.min(100, activeDownloadTask?.progress || 0)));

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to Home"
          className="min-w-[44px] min-h-[44px] rounded-xl border border-[var(--nova-border)] bg-[var(--nova-card)] hover:bg-[var(--nova-elevated)] flex items-center justify-center text-[var(--nova-text-body)] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--nova-text)]">Format & Quality</h1>
          <p className="text-xs sm:text-sm text-[var(--nova-text-muted)] truncate">
            {analysis.fileName}
          </p>
        </div>
      </div>

      {(!isVerified || downloadFailed) && (
        <div
          className={`rounded-2xl border p-4 flex items-start gap-3 ${
            downloadFailed || analysis.status === 'server_error'
              ? 'border-red-500/35 bg-red-500/10'
              : 'border-amber-500/35 bg-amber-500/10'
          }`}
        >
          {downloadFailed || analysis.status === 'server_error' ? (
            <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--nova-text)]">
              {downloadFailed
                ? 'Download Failed'
                : analysis.statusTitle || 'Download Unavailable'}
            </p>
            <p className="mt-1 text-xs sm:text-sm text-[var(--nova-status-text)] leading-relaxed">
              {downloadFailed ? activeDownloadTask.statusMessage : analysis.message}
            </p>
          </div>
        </div>
      )}

      <section className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-card)] p-6 space-y-5 transition-colors duration-200">
        {analysis.formats.length > 0 ? (
          <div className="space-y-5">
            <div>
              <p className="text-xs font-medium text-[var(--nova-text-muted)] mb-2">Format</p>
              <div className="flex flex-wrap gap-2">
                {analysis.formats.map((format) => {
                  const active = format.id === selectedFormatId;
                  return (
                    <button
                      key={format.id}
                      type="button"
                      disabled={isDownloadingNow}
                      onClick={() => setSelectedFormatId(format.id)}
                      className={`min-h-[44px] px-4 py-2 rounded-xl border text-left transition-colors disabled:opacity-60 ${
                        active
                          ? 'border-violet-500 bg-[var(--nova-accent-soft)] text-[var(--nova-text)]'
                          : 'border-[var(--nova-border)] bg-[var(--nova-elevated)] text-[var(--nova-text-secondary)] hover:text-[var(--nova-text)]'
                      }`}
                    >
                      <div className="text-sm font-semibold">{format.label}</div>
                      <div className="text-[11px] text-[var(--nova-text-subtle)]">{format.detail}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[var(--nova-text-muted)] mb-2">Quality</p>
              <div className="flex flex-wrap gap-2">
                {analysis.qualities.map((quality) => {
                  const active = quality.id === selectedQualityId;
                  return (
                    <button
                      key={quality.id}
                      type="button"
                      disabled={isDownloadingNow}
                      onClick={() => setSelectedQualityId(quality.id)}
                      className={`min-h-[44px] px-4 py-2 rounded-xl border text-left transition-colors disabled:opacity-60 ${
                        active
                          ? 'border-violet-500 bg-[var(--nova-accent-soft)] text-[var(--nova-text)]'
                          : 'border-[var(--nova-border)] bg-[var(--nova-elevated)] text-[var(--nova-text-secondary)] hover:text-[var(--nova-text)]'
                      }`}
                    >
                      <div className="text-sm font-semibold">{quality.label}</div>
                      <div className="text-[11px] text-[var(--nova-text-subtle)]">{quality.detail}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-[var(--nova-border-subtle)] bg-[var(--nova-subtle-surface)] p-4 text-sm text-[var(--nova-text-muted)]">
            No verified downloadable formats were exposed for this link.
          </div>
        )}

        <p className="text-xs text-[var(--nova-text-subtle)] pt-1">
          Saves automatically to <span className="text-[var(--nova-text-secondary)] font-medium">{defaultFolder}</span>
        </p>

        {isDownloadingNow ? (
          <div className="space-y-3" role="status" aria-live="polite">
            <div className="flex items-center gap-2.5">
              <div className="flex-1 nova-orbit-wrap">
                <button
                  type="button"
                  disabled
                  className="w-full min-h-[50px] px-6 py-3 rounded-xl bg-gradient-to-r from-violet-600 to-purple-500 text-sm font-semibold text-white flex items-center justify-center gap-2.5"
                >
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{pct > 0 ? `Downloading ${pct}%…` : 'Downloading…'}</span>
                </button>
              </div>
              {onCancelTask && (
                <button
                  type="button"
                  onClick={() => onCancelTask(activeDownloadTask.id)}
                  aria-label="Cancel download"
                  className="min-w-[50px] min-h-[50px] rounded-xl border border-red-500/35 bg-[var(--nova-elevated-alt)] hover:bg-red-500/15 text-red-500 flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="w-full h-1.5 rounded-full bg-[var(--nova-track)] overflow-hidden">
                {pct > 0 ? (
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-violet-500 to-purple-400 transition-all duration-200"
                    style={{ width: `${pct}%` }}
                  />
                ) : (
                  <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-violet-500 via-fuchsia-400 to-purple-500 nova-bar-indeterminate" />
                )}
              </div>
              <div className="flex items-center justify-between text-xs text-[var(--nova-text-muted)] font-mono tabular-nums">
                <span>{activeDownloadTask.sizeLabel}</span>
                <span>{activeDownloadTask.speedLabel} · {activeDownloadTask.etaLabel}</span>
              </div>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={!canStartDownload}
            onClick={() =>
              onQueueDownload({
                fileName: analysis.fileName,
                destinationFolder: defaultFolder || 'Downloads/NOVA',
                formatLabel:
                  selectedQuality?.formatLabel ||
                  selectedFormat?.label ||
                  analysis.extension?.toUpperCase() ||
                  'Original',
                qualityLabel: selectedQuality?.label || 'Original Quality',
                downloadUrl: selectedQuality?.downloadUrl || analysis.finalUrl || analysis.sourceUrl,
                mimeType: selectedQuality?.mimeType || analysis.mimeType,
                fileSizeBytes: selectedQuality?.fileSizeBytes ?? analysis.fileSizeBytes ?? null,
                fileSizeLabel: selectedQuality?.fileSizeLabel || analysis.fileSizeLabel || 'Unknown',
                supportsResume: selectedQuality?.supportsResume ?? Boolean(analysis.supportsResume),
                canDownloadDirectly: selectedCanDownloadDirectly,
              })
            }
            className="w-full min-h-[50px] px-6 py-3 rounded-xl bg-gradient-to-r from-violet-600 to-purple-500 hover:from-violet-500 hover:to-purple-400 disabled:opacity-40 disabled:cursor-not-allowed text-sm font-semibold text-white flex items-center justify-center gap-2.5 transition-all"
          >
            <Download className="w-4 h-4" />
            <span>
              {selectedCanDownloadDirectly
                ? 'Download'
                : analysis.status === 'unverified_cors'
                  ? 'Download via Native Engine'
                  : 'Not Directly Downloadable'}
            </span>
          </button>
        )}
      </section>
    </div>
  );
}
