import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Clipboard,
  Download,
  FolderOpen,
  History,
  Link2,
  Loader2,
  Settings,
  X,
} from 'lucide-react';
import { EmptyState } from '../components/EmptyState.jsx';
import { canStreamTaskInCurrentEnv } from '../downloader/downloadEngine.js';
import { DownloadsScreen } from './DownloadsScreen.jsx';
import { LibraryScreen } from './LibraryScreen.jsx';
import { SettingsScreen } from './SettingsScreen.jsx';

const LOWER_TABS = [
  { id: 'recent', label: 'Recent', Icon: History },
  { id: 'downloads', label: 'Downloads', Icon: Download },
  { id: 'library', label: 'Library', Icon: FolderOpen },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

export function HomeScreen({
  urlInput,
  urlError,
  clipboardNotice,
  isAnalyzing,
  currentAnalysis,
  activeDownloadTask,
  defaultFolder,
  recentDownloads,
  downloads,
  libraryItems,
  settings,
  lowerTab,
  onSelectLowerTab,
  selectedDownloadTab,
  onSelectDownloadTab,
  selectedLibraryCategory,
  onSelectLibraryCategory,
  urlInputRef,
  onFocusUrlInput,
  onUrlChange,
  onPasteClick,
  onAnalyzeSubmit,
  onClearAnalysis,
  onQueueDownload,
  onCancelTask,
  onOpenDownloadDetail,
  onTogglePauseResume,
  onRemoveTask,
  onRetryTask,
  onCyclePriority,
  onClearHistory,
  onOpenLibraryItem,
  onShareLibraryItem,
  onRenameLibraryItem,
  onDeleteLibraryItem,
  onPickFolder,
  onUpdateSettings,
  onToggleNotifications,
}) {
  const [selectedFormatId, setSelectedFormatId] = useState(
    currentAnalysis?.formats?.[0]?.id || 'original'
  );
  const [selectedQualityId, setSelectedQualityId] = useState(
    currentAnalysis?.qualities?.[0]?.id || 'original'
  );

  useEffect(() => {
    if (currentAnalysis) {
      setSelectedFormatId(currentAnalysis.formats?.[0]?.id || 'original');
      setSelectedQualityId(currentAnalysis.qualities?.[0]?.id || 'original');
    }
  }, [currentAnalysis]);

  const handleFormSubmit = (e) => {
    e.preventDefault();
    onAnalyzeSubmit();
  };

  const isDownloadingNow =
    Boolean(activeDownloadTask) &&
    (activeDownloadTask.status === 'active' || activeDownloadTask.status === 'queued');
  const downloadFailed = activeDownloadTask?.status === 'failed';
  const pct = Math.round(Math.max(0, Math.min(100, activeDownloadTask?.progress || 0)));

  const selectedFormat = currentAnalysis?.formats?.find((f) => f.id === selectedFormatId);
  const selectedQuality = currentAnalysis?.qualities?.find((q) => q.id === selectedQualityId);
  const selectedCanDownloadDirectly =
    selectedQuality?.canDownloadDirectly ?? Boolean(currentAnalysis?.canDownloadDirectly);
  const selectedCanStreamNow = canStreamTaskInCurrentEnv({
    canDownloadDirectly: selectedCanDownloadDirectly,
    downloadUrl:
      selectedQuality?.downloadUrl ||
      currentAnalysis?.finalUrl ||
      currentAnalysis?.sourceUrl,
    sourceUrl: currentAnalysis?.sourceUrl,
    fileName: currentAnalysis?.fileName,
  });

  const activeCount = downloads.filter(
    (d) => d.status === 'active' || d.status === 'queued'
  ).length;

  return (
    <div className="space-y-10">
      {/* Centered main Download Media window */}
      <section className="max-w-3xl mx-auto space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[var(--nova-text)]">
            Download Media
          </h1>
          <p className="text-sm sm:text-base text-[var(--nova-text-secondary)] max-w-xl mx-auto">
            Paste a link below, pick format and quality, and save directly to {defaultFolder || 'Downloads/NOVA'}.
          </p>
        </div>

        <div className="rounded-3xl border border-violet-500/30 bg-[var(--nova-card-hero)] p-6 sm:p-8 shadow-2xl shadow-[var(--nova-shadow-cta)]/25 transition-colors duration-200">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base sm:text-lg font-semibold text-[var(--nova-text)]">
              Media Link
            </h2>
            <span className="text-xs text-[var(--nova-text-subtle)]">Direct & Social Links</span>
          </div>

          <form onSubmit={handleFormSubmit} className="mt-4 space-y-4">
            <div>
              <label htmlFor="nova-url-input" className="sr-only">
                Media URL
              </label>
              <div className="relative flex items-center">
                <Link2 className="w-5 h-5 text-violet-500 absolute left-4 pointer-events-none" />
                <input
                  ref={urlInputRef}
                  id="nova-url-input"
                  type="url"
                  inputMode="url"
                  disabled={isDownloadingNow}
                  value={urlInput}
                  onChange={(e) => onUrlChange(e.target.value)}
                  placeholder="https://example.com/media/clip.mp4"
                  className={`w-full min-h-[58px] pl-12 pr-12 py-3.5 rounded-2xl bg-[var(--nova-input)] border text-sm sm:text-base text-[var(--nova-text)] placeholder:text-[var(--nova-placeholder)] focus:outline-none transition-colors disabled:opacity-70 ${
                    urlError
                      ? 'border-red-500/70 focus:border-red-400'
                      : 'border-[var(--nova-border-strong)] focus:border-violet-500'
                  }`}
                />
                {urlInput.length > 0 && !isDownloadingNow && (
                  <button
                    type="button"
                    onClick={() => onUrlChange('')}
                    aria-label="Clear URL"
                    className="absolute right-2.5 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[var(--nova-text-subtle)] hover:text-[var(--nova-text)] hover:bg-[var(--nova-hover-tint)] transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {urlError && (
                <p role="alert" className="mt-2 text-xs text-red-500">
                  {urlError}
                </p>
              )}

              {clipboardNotice && !urlError && (
                <p className="mt-2 text-xs text-[var(--nova-accent-text)]">{clipboardNotice}</p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              <button
                type="button"
                disabled={isAnalyzing || isDownloadingNow}
                onClick={onPasteClick}
                className="min-h-[52px] px-6 py-3 rounded-2xl bg-[var(--nova-elevated-alt)] hover:bg-[var(--nova-elevated-hover)] disabled:opacity-50 border border-[var(--nova-border-strong)] text-sm font-medium text-[var(--nova-text)] flex items-center justify-center gap-2.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              >
                <Clipboard className="w-4 h-4 text-[var(--nova-accent-text)]" />
                <span>Paste</span>
              </button>

              <div className={isAnalyzing ? 'flex-1 nova-orbit-wrap' : 'flex-1 flex'}>
                <button
                  type="submit"
                  disabled={isAnalyzing || isDownloadingNow}
                  className="w-full min-h-[52px] px-7 py-3 rounded-2xl bg-gradient-to-r from-violet-600 to-purple-500 hover:from-violet-500 hover:to-purple-400 disabled:opacity-60 text-sm sm:text-base font-semibold text-white flex items-center justify-center gap-2.5 shadow-lg shadow-[var(--nova-shadow-cta)] transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Loading formats…</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4" />
                      <span>Download</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {isAnalyzing && (
              <div className="space-y-1.5 pt-1" role="status" aria-live="polite">
                <div className="w-full h-1.5 rounded-full bg-[var(--nova-track)] overflow-hidden">
                  <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-violet-500 via-fuchsia-400 to-purple-500 nova-bar-indeterminate" />
                </div>
                <p className="text-xs text-[var(--nova-text-muted)]">
                  Checking available formats and qualities…
                </p>
              </div>
            )}
          </form>

          {/* Inline Format & Quality + Active Download right inside the main window */}
          {currentAnalysis && (
            <div className="mt-6 pt-6 border-t border-[var(--nova-border-subtle)] space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--nova-text)]">Format & Quality</p>
                  <p className="text-xs text-[var(--nova-text-muted)] truncate mt-0.5">
                    {currentAnalysis.fileName}
                  </p>
                </div>
                {!isDownloadingNow && (
                  <button
                    type="button"
                    onClick={onClearAnalysis}
                    aria-label="Close format selection"
                    className="min-w-[36px] min-h-[36px] rounded-xl text-[var(--nova-text-subtle)] hover:text-[var(--nova-text)] hover:bg-[var(--nova-hover-tint)] flex items-center justify-center transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {downloadFailed && (
                <div className="rounded-2xl border border-red-500/35 bg-red-500/10 p-4 flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-red-500">Download Failed</p>
                    <p className="mt-0.5 text-xs sm:text-sm text-[var(--nova-status-text)] leading-relaxed">
                      {activeDownloadTask.statusMessage}
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <p className="text-xs font-medium text-[var(--nova-text-muted)] mb-2">Format</p>
                  <div className="flex flex-wrap gap-2">
                    {currentAnalysis.formats.map((format) => {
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
                    {currentAnalysis.qualities.map((quality) => {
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

              <p className="text-xs text-[var(--nova-text-subtle)]">
                Saves automatically to{' '}
                <span className="text-[var(--nova-text-secondary)] font-medium">
                  {defaultFolder || 'Downloads/NOVA'}
                </span>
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
                      <span>
                        {activeDownloadTask.speedLabel} · {activeDownloadTask.etaLabel}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    onQueueDownload({
                      fileName: currentAnalysis.fileName,
                      destinationFolder: defaultFolder || 'Downloads/NOVA',
                      formatLabel:
                        selectedQuality?.formatLabel ||
                        selectedFormat?.label ||
                        currentAnalysis.extension?.toUpperCase() ||
                        'Original',
                      qualityLabel: selectedQuality?.label || 'Original Quality',
                      downloadUrl:
                        selectedQuality?.downloadUrl ||
                        currentAnalysis.finalUrl ||
                        currentAnalysis.sourceUrl,
                      mimeType: selectedQuality?.mimeType || currentAnalysis.mimeType,
                      fileSizeBytes:
                        selectedQuality?.fileSizeBytes ?? currentAnalysis.fileSizeBytes ?? null,
                      fileSizeLabel:
                        selectedQuality?.fileSizeLabel ||
                        currentAnalysis.fileSizeLabel ||
                        'Unknown',
                      supportsResume:
                        selectedQuality?.supportsResume ?? Boolean(currentAnalysis.supportsResume),
                      canDownloadDirectly: selectedCanDownloadDirectly,
                    })
                  }
                  className="w-full min-h-[52px] px-6 py-3 rounded-2xl bg-gradient-to-r from-violet-600 to-purple-500 hover:from-violet-500 hover:to-purple-400 text-sm sm:text-base font-semibold text-white flex items-center justify-center gap-2.5 shadow-lg shadow-[var(--nova-shadow-cta)] transition-all"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {selectedCanStreamNow
                      ? 'Start Download'
                      : 'Download via Native Engine'}
                  </span>
                </button>
              )}
            </div>
          )}

          <div className="mt-6 pt-5 border-t border-[var(--nova-border-subtle)] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-[var(--nova-text-subtle)]">
            <span>MP4 · WebM · MKV</span>
            <span aria-hidden="true">·</span>
            <span>MP3 · M4A · FLAC · WAV</span>
            <span aria-hidden="true">·</span>
            <span>PNG · JPG · WebP · PDF · ZIP</span>
          </div>
        </div>
      </section>

      {/* Everything additional below on the same single window */}
      <section className="max-w-3xl mx-auto space-y-5">
        <div className="grid grid-cols-4 gap-1.5 p-1.5 rounded-2xl bg-[var(--nova-card)] border border-[var(--nova-border)] transition-colors duration-200">
          {LOWER_TABS.map(({ id, label, Icon }) => {
            const isActive = lowerTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectLowerTab(id)}
                className={`min-h-[44px] px-2 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[var(--nova-accent-soft)] text-[var(--nova-text)] border border-violet-500/40'
                    : 'text-[var(--nova-text-muted)] hover:text-[var(--nova-text)] border border-transparent'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-[var(--nova-accent-text)]' : 'text-[var(--nova-text-dim)]'
                  }`}
                />
                <span className="truncate">{label}</span>
                {id === 'downloads' && activeCount > 0 && (
                  <span className="text-[11px] font-mono tabular-nums text-[var(--nova-accent-text)]">
                    ({activeCount})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {lowerTab === 'recent' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-base font-semibold text-[var(--nova-text)]">Recent Downloads</h2>
              {recentDownloads.length > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectLowerTab('downloads')}
                  className="min-h-[40px] px-2 text-sm font-medium text-[var(--nova-accent-text)] hover:text-[var(--nova-accent-text-strong)] transition-colors whitespace-nowrap shrink-0"
                >
                  View all
                </button>
              )}
            </div>

            {recentDownloads.length === 0 ? (
              <EmptyState
                icon={History}
                title="No downloads yet"
                description="Paste a link above and tap Download to choose your quality and save your first file."
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {recentDownloads.slice(0, 6).map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onOpenDownloadDetail(task.id)}
                    className="rounded-2xl border border-[var(--nova-border)] hover:border-violet-500/35 bg-[var(--nova-card)] p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold text-[var(--nova-text)] truncate">{task.fileName}</p>
                      <span className="text-xs font-medium text-[var(--nova-accent-text)] capitalize whitespace-nowrap shrink-0">
                        {task.status}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 text-xs text-[var(--nova-text-subtle)] truncate">
                      <span className="truncate">{task.domain}</span>
                      <span aria-hidden="true">·</span>
                      <span>{task.formatLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{task.sizeLabel}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {lowerTab === 'downloads' && (
          <DownloadsScreen
            downloads={downloads}
            selectedTab={selectedDownloadTab}
            onSelectTab={onSelectDownloadTab}
            onOpenDetail={onOpenDownloadDetail}
            onTogglePauseResume={onTogglePauseResume}
            onCancelTask={onCancelTask}
            onRemoveTask={onRemoveTask}
            onRetryTask={onRetryTask}
            onCyclePriority={onCyclePriority}
            onClearHistory={onClearHistory}
            onGoHome={onFocusUrlInput}
          />
        )}

        {lowerTab === 'library' && (
          <LibraryScreen
            items={libraryItems}
            selectedCategory={selectedLibraryCategory}
            onSelectCategory={onSelectLibraryCategory}
            onOpenItem={onOpenLibraryItem}
            onShareItem={onShareLibraryItem}
            onRenameItem={onRenameLibraryItem}
            onDeleteItem={onDeleteLibraryItem}
            onGoHome={onFocusUrlInput}
          />
        )}

        {lowerTab === 'settings' && (
          <SettingsScreen
            settings={settings}
            onPickFolder={onPickFolder}
            onUpdateSettings={onUpdateSettings}
            onToggleNotifications={onToggleNotifications}
          />
        )}
      </section>
    </div>
  );
}
