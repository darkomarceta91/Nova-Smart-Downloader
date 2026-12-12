const KEYS = {
  downloads: 'nova.downloads.v1',
  library: 'nova.library.v1',
  settings: 'nova.settings.v1',
};

export const DEFAULT_SETTINGS = {
  downloadFolder: 'Downloads/NOVA',
  downloadTreeUri: null,
  surfaceMode: 'pure-black',
  notificationsEnabled: true,
  wifiOnly: false,
  autoClipboardOnOpen: false,
  maxSimultaneousDownloads: 1,
  defaultQualityPreference: 'Original Quality',
  askDestinationBeforeDownload: false,
  analysisBackendUrl: '',
};

function safeReadJson(key, fallback) {
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key, value) {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota or storage restriction errors
  }
}

export function loadDownloads() {
  const items = safeReadJson(KEYS.downloads, []);
  return Array.isArray(items) ? items : [];
}

export function saveDownloads(items) {
  safeWriteJson(KEYS.downloads, items);
}

export function loadLibraryItems() {
  const items = safeReadJson(KEYS.library, []);
  return Array.isArray(items) ? items : [];
}

export function saveLibraryItems(items) {
  safeWriteJson(KEYS.library, items);
}

export function loadSettings() {
  const saved = safeReadJson(KEYS.settings, {});
  return {
    ...DEFAULT_SETTINGS,
    ...(saved && typeof saved === 'object' ? saved : {}),
    maxSimultaneousDownloads: 1,
    askDestinationBeforeDownload: false,
  };
}

export function saveSettings(settings) {
  safeWriteJson(KEYS.settings, settings);
}
