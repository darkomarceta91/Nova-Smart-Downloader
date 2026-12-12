import { useEffect, useState } from 'react';
import { Bell, FolderOpen, HardDrive, Palette, Sliders } from 'lucide-react';
import { formatBytes } from '../analyzer/linkAnalyzer.js';
import { getStorageEstimate } from '../bridge/capacitorBridge.js';

const QUALITY_OPTIONS = ['Original Quality', '2160p (4K)', '1080p', '720p', 'Audio Only'];

export function SettingsScreen({
  settings,
  onPickFolder,
  onUpdateSettings,
  onToggleNotifications,
}) {
  const [storageInfo, setStorageInfo] = useState(null);

  useEffect(() => {
    let active = true;
    getStorageEstimate().then((estimate) => {
      if (active) setStorageInfo(estimate);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-5 w-full">
      <div>
        <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--nova-text)]">Settings</h2>
        <p className="mt-0.5 text-xs sm:text-sm text-[var(--nova-text-muted)]">
          Configure download storage, appearance, and notifications
        </p>
      </div>

      {/* Download Location */}
      <section className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-card)] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 transition-colors duration-200">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[var(--nova-accent-badge)] border border-violet-500/25 flex items-center justify-center shrink-0">
            <FolderOpen className="w-5 h-5 text-[var(--nova-accent-text)]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[var(--nova-text)]">Download Location</h2>
            <p className="text-sm text-[var(--nova-text-muted)] truncate">{settings.downloadFolder}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onPickFolder}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--nova-elevated-alt)] hover:bg-[var(--nova-elevated-hover)] border border-[var(--nova-border-strong)] text-sm font-medium text-[var(--nova-accent-text)] transition-colors whitespace-nowrap shrink-0"
        >
          Change Folder
        </button>
      </section>

      {/* Theme */}
      <section className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-card)] p-5 sm:p-6 space-y-4 transition-colors duration-200">
        <div className="flex items-center gap-2.5">
          <Palette className="w-4 h-4 text-[var(--nova-accent-text)]" />
          <h2 className="text-base font-semibold text-[var(--nova-text)]">Theme Surface</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { id: 'pure-black', label: 'Pure Black', desc: 'Dark obsidian (#050508)' },
            { id: 'deep-charcoal', label: 'Deep Charcoal', desc: 'Soft slate dark (#09090E)' },
            { id: 'light', label: 'Light Mode', desc: 'Crisp daylight (#F5F5FA)' },
          ].map((option) => {
            const selected = settings.surfaceMode === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onUpdateSettings({ surfaceMode: option.id })}
                className={`min-h-[56px] p-4 rounded-xl border text-left transition-colors ${
                  selected
                    ? 'border-violet-500 bg-[var(--nova-accent-soft)] text-[var(--nova-text)]'
                    : 'border-[var(--nova-border)] bg-[var(--nova-elevated)] text-[var(--nova-text-secondary)] hover:text-[var(--nova-text)]'
                }`}
              >
                <div className="text-sm font-semibold">{option.label}</div>
                <div className="text-xs text-[var(--nova-text-subtle)] mt-0.5">{option.desc}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Notifications & Clipboard */}
      <section className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-card)] p-5 sm:p-6 space-y-5 transition-colors duration-200">
        <div className="flex items-center gap-2.5">
          <Bell className="w-4 h-4 text-[var(--nova-accent-text)]" />
          <h2 className="text-base font-semibold text-[var(--nova-text)]">Notifications & Clipboard</h2>
        </div>

        <ToggleRow
          title="Download notifications"
          description="Alert on transfer progress, completion, or failure"
          checked={settings.notificationsEnabled}
          onChange={onToggleNotifications}
        />

        <ToggleRow
          title="Check clipboard on app open"
          description="Detect copied URLs only when you open NOVA (never continuously in background)"
          checked={settings.autoClipboardOnOpen}
          onChange={(checked) => onUpdateSettings({ autoClipboardOnOpen: checked })}
        />
      </section>

      {/* Download Preferences */}
      <section className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-card)] p-5 sm:p-6 space-y-5 transition-colors duration-200">
        <div className="flex items-center gap-2.5">
          <Sliders className="w-4 h-4 text-[var(--nova-accent-text)]" />
          <h2 className="text-base font-semibold text-[var(--nova-text)]">Download Preferences</h2>
        </div>

        <ToggleRow
          title="Wi-Fi only downloads"
          description="Defer transfers on metered mobile networks"
          checked={settings.wifiOnly}
          onChange={(checked) => onUpdateSettings({ wifiOnly: checked })}
        />

        <div className="pt-2 border-t border-[var(--nova-border-subtle)]">
          <p className="text-sm font-medium text-[var(--nova-text)] mb-2.5">Default quality preference</p>
          <div className="flex flex-wrap gap-2">
            {QUALITY_OPTIONS.map((option) => {
              const selected = settings.defaultQualityPreference === option;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => onUpdateSettings({ defaultQualityPreference: option })}
                  className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    selected
                      ? 'border-violet-500 bg-[var(--nova-accent-soft)] text-[var(--nova-text)]'
                      : 'border-[var(--nova-border)] bg-[var(--nova-elevated)] text-[var(--nova-text-muted)] hover:text-[var(--nova-text)]'
                  }`}
                >
                  {option}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Storage Overview */}
      <section className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-card)] p-5 sm:p-6 flex items-center gap-3.5 transition-colors duration-200">
        <div className="w-10 h-10 rounded-xl bg-[var(--nova-accent-badge)] border border-violet-500/25 flex items-center justify-center shrink-0">
          <HardDrive className="w-5 h-5 text-[var(--nova-accent-text)]" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-[var(--nova-text)]">Local Storage</h2>
          <p className="text-sm text-[var(--nova-text-muted)] font-mono tabular-nums">
            {storageInfo?.available
              ? `${formatBytes(storageInfo.freeBytes)} available of ${formatBytes(storageInfo.quotaBytes)} browser quota`
              : 'Device filesystem quota will be exposed via the Android Capacitor storage plugin.'}
          </p>
        </div>
      </section>
    </div>
  );
}

function ToggleRow({ title, description, checked, onChange }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-sm font-medium text-[var(--nova-text)]">{title}</p>
        <p className="text-xs text-[var(--nova-text-muted)]">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative w-12 h-7 rounded-full transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
          checked ? 'bg-violet-600' : 'bg-[var(--nova-switch-off)]'
        }`}
      >
        <span
          className={`block w-5 h-5 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}
