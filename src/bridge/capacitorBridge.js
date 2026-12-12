import { Capacitor, registerPlugin } from '@capacitor/core';

const NovaDownloader = registerPlugin('NovaDownloader');
const NovaStorage = registerPlugin('NovaStorage');
const NovaMedia3 = registerPlugin('NovaMedia3');

function getWindowCapacitor() {
  return typeof window !== 'undefined' ? window.Capacitor : null;
}

function isNativeRuntime() {
  return Capacitor.isNativePlatform() || Boolean(getWindowCapacitor()?.isNativePlatform?.());
}

function getNativePluginClient(pluginName, registeredProxy, requiredMethod) {
  if (!isNativeRuntime()) return null;
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable(pluginName)) {
    return registeredProxy;
  }
  const winPlugin = getWindowCapacitor()?.Plugins?.[pluginName];
  if (winPlugin && (!requiredMethod || typeof winPlugin[requiredMethod] === 'function')) {
    return winPlugin;
  }
  return null;
}

export function getRuntimeEnvironment() {
  const cap = getWindowCapacitor();
  const isNative = isNativeRuntime();
  return {
    isNative,
    platform: isNative
      ? (Capacitor.isNativePlatform() ? Capacitor.getPlatform() : cap?.getPlatform?.()) || 'android'
      : 'web',
    plugins: {
      downloader: Boolean(getNativePluginClient('NovaDownloader', NovaDownloader, 'inspectUrl')),
      storage: Boolean(getNativePluginClient('NovaStorage', NovaStorage, 'pickDirectory')),
      media3: Boolean(getNativePluginClient('NovaMedia3', NovaMedia3, 'playMedia')),
      share: Boolean(
        isNative && (Capacitor.isPluginAvailable('NovaShare') || Capacitor.isPluginAvailable('Share') || cap?.Plugins?.NovaShare || cap?.Plugins?.Share)
      ),
      clipboard: Boolean(isNative && (Capacitor.isPluginAvailable('Clipboard') || cap?.Plugins?.Clipboard)),
    },
  };
}

export async function readClipboardText() {
  const { isNative } = getRuntimeEnvironment();
  const cap = getWindowCapacitor();
  if (isNative && cap?.Plugins?.Clipboard?.read) {
    try {
      const result = await cap.Plugins.Clipboard.read();
      return { ok: true, text: result?.value || '' };
    } catch {
      return { ok: false, reason: 'Unable to read native clipboard.' };
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
    try {
      const text = await navigator.clipboard.readText();
      return { ok: true, text };
    } catch {
      return {
        ok: false,
        reason: 'Clipboard access was blocked by the browser. Paste directly into the URL field with Ctrl+V / Cmd+V.',
      };
    }
  }

  return {
    ok: false,
    reason: 'Clipboard API is unavailable in this browser context. Paste directly into the URL field.',
  };
}

export async function consumePendingShareIntent() {
  const { isNative } = getRuntimeEnvironment();
  const cap = getWindowCapacitor();
  if (isNative && cap?.Plugins?.NovaShare?.consumePendingShare) {
    try {
      const result = await cap.Plugins.NovaShare.consumePendingShare();
      if (result?.url) {
        return { ok: true, url: result.url };
      }
    } catch {
      return { ok: false };
    }
  }
  return { ok: false };
}

export async function inspectUrlViaNative(url) {
  const plugin = getNativePluginClient('NovaDownloader', NovaDownloader, 'inspectUrl');
  if (!plugin || typeof plugin.inspectUrl !== 'function') {
    return { available: false };
  }
  try {
    const result = await plugin.inspectUrl({ url });
    return { available: true, result };
  } catch (err) {
    return {
      available: true,
      result: {
        ok: false,
        errorCode: err?.code || 'NATIVE_PLUGIN_ERROR',
        errorMessage: err?.message || 'Native inspection failed.',
      },
    };
  }
}

export async function enqueueNativeBackgroundDownload(task, settings) {
  const plugin = getNativePluginClient('NovaDownloader', NovaDownloader, 'enqueueDownload');
  if (!plugin) {
    return { supported: false };
  }
  try {
    const res = await plugin.enqueueDownload({
      id: task.id,
      url: task.downloadUrl || task.sourceUrl,
      fileName: task.fileName,
      mimeType: task.mimeType,
      treeUri: settings.downloadTreeUri || null,
      folderDisplay: task.destinationFolder,
      wifiOnly: Boolean(settings.wifiOnly),
      notificationsEnabled: Boolean(settings.notificationsEnabled),
      priority: task.priority || 'normal',
    });
    return { supported: true, nativeTaskId: res?.taskId || task.id };
  } catch (err) {
    return { supported: true, error: err?.message || 'Failed to enqueue native download.' };
  }
}

export async function playWithNativeMedia3(item) {
  const plugin = getNativePluginClient('NovaMedia3', NovaMedia3, 'playMedia');
  if (!plugin) {
    return { supported: false };
  }
  try {
    await plugin.playMedia({
      uri: item.contentUri || item.sourceUrl,
      title: item.fileName,
      mimeType: item.mimeType || undefined,
    });
    return { supported: true };
  } catch (err) {
    return { supported: true, error: err?.message || 'Unable to open Media3 player.' };
  }
}

export async function pickDownloadDirectory() {
  const plugin = getNativePluginClient('NovaStorage', NovaStorage, 'pickDirectory');
  if (plugin) {
    try {
      const res = await plugin.pickDirectory();
      if (res?.displayPath) {
        return { ok: true, displayPath: res.displayPath, uri: res.uri || null };
      }
      return { ok: false, reason: 'Folder selection was cancelled.' };
    } catch {
      return { ok: false, reason: 'Native folder picker failed.' };
    }
  }

  if (typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function') {
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      return { ok: true, displayPath: handle.name, uri: null };
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { ok: false, reason: 'Folder selection cancelled.' };
      }
    }
  }

  return {
    ok: false,
    reason: 'OS folder selection requires the Android Capacitor bridge or a Chromium File System Access context.',
  };
}

export async function shareMediaItem(item) {
  const { isNative } = getRuntimeEnvironment();
  if (isNative && window.Capacitor?.Plugins?.Share?.share) {
    try {
      await window.Capacitor.Plugins.Share.share({
        title: item.fileName,
        text: item.sourceUrl || item.fileName,
        url: item.contentUri || item.sourceUrl || undefined,
      });
      return { ok: true, method: 'native' };
    } catch {
      return { ok: false, reason: 'Share cancelled.' };
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: item.fileName,
        text: item.fileName,
        url: item.sourceUrl || undefined,
      });
      return { ok: true, method: 'web_share' };
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { ok: false, reason: 'Share cancelled.' };
      }
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(item.sourceUrl || item.fileName);
      return { ok: true, method: 'clipboard' };
    } catch {
      return { ok: false, reason: 'Sharing is unavailable in this browser.' };
    }
  }

  return { ok: false, reason: 'Sharing is unavailable in this browser.' };
}

export async function requestNotificationPermission() {
  if (typeof Notification === 'undefined') {
    return { granted: false, status: 'unsupported' };
  }
  if (Notification.permission === 'granted') {
    return { granted: true, status: 'granted' };
  }
  try {
    const result = await Notification.requestPermission();
    return { granted: result === 'granted', status: result };
  } catch {
    return { granted: false, status: 'denied' };
  }
}

export async function getStorageEstimate() {
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const { usage, quota } = await navigator.storage.estimate();
      if (typeof usage === 'number' && typeof quota === 'number' && quota > 0) {
        return {
          available: true,
          usageBytes: usage,
          quotaBytes: quota,
          freeBytes: Math.max(0, quota - usage),
        };
      }
    } catch {
      return { available: false };
    }
  }
  return { available: false };
}
