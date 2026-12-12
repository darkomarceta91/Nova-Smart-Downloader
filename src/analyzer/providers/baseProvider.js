import { inspectUrlViaNative } from '../../bridge/capacitorBridge.js';
import { inspectUrlViaBackend } from '../backendConfig.js';

export const CAPABILITY_STATUS = {
  DIRECT_DOWNLOAD_AVAILABLE: 'Direct Download Available',
  PUBLIC_METADATA_ONLY: 'Public Metadata Only',
  AUTHENTICATION_REQUIRED: 'Authentication Required',
  UNSUPPORTED_SOURCE: 'Unsupported Source',
  NETWORK_ERROR: 'Network Error',
};

export const EXTENSION_CATALOG = {
  mp4: { category: 'Videos', label: 'MP4 Video', mime: 'video/mp4' },
  webm: { category: 'Videos', label: 'WebM Video', mime: 'video/webm' },
  mkv: { category: 'Videos', label: 'MKV Video', mime: 'video/x-matroska' },
  mp3: { category: 'Audio', label: 'MP3 Audio', mime: 'audio/mpeg' },
  m4a: { category: 'Audio', label: 'M4A Audio', mime: 'audio/mp4' },
  wav: { category: 'Audio', label: 'WAV Audio', mime: 'audio/wav' },
  flac: { category: 'Audio', label: 'FLAC Audio', mime: 'audio/flac' },
  jpg: { category: 'Images', label: 'JPEG Image', mime: 'image/jpeg' },
  jpeg: { category: 'Images', label: 'JPEG Image', mime: 'image/jpeg' },
  png: { category: 'Images', label: 'PNG Image', mime: 'image/png' },
  webp: { category: 'Images', label: 'WebP Image', mime: 'image/webp' },
  pdf: { category: 'Documents', label: 'PDF Document', mime: 'application/pdf' },
  zip: { category: 'Documents', label: 'ZIP Archive', mime: 'application/zip' },
  m3u8: { category: 'Videos', label: 'HLS Manifest (M3U8)', mime: 'application/vnd.apple.mpegurl' },
  mpd: { category: 'Videos', label: 'MPEG-DASH Manifest (MPD)', mime: 'application/dash+xml' },
};

export const MIME_CATALOG = {
  'video/mp4': { category: 'Videos', label: 'MP4 Video', ext: 'mp4' },
  'video/webm': { category: 'Videos', label: 'WebM Video', ext: 'webm' },
  'video/x-matroska': { category: 'Videos', label: 'MKV Video', ext: 'mkv' },
  'audio/mpeg': { category: 'Audio', label: 'MP3 Audio', ext: 'mp3' },
  'audio/mp4': { category: 'Audio', label: 'M4A Audio', ext: 'm4a' },
  'audio/aac': { category: 'Audio', label: 'AAC Audio', ext: 'm4a' },
  'audio/wav': { category: 'Audio', label: 'WAV Audio', ext: 'wav' },
  'audio/x-wav': { category: 'Audio', label: 'WAV Audio', ext: 'wav' },
  'audio/flac': { category: 'Audio', label: 'FLAC Audio', ext: 'flac' },
  'image/jpeg': { category: 'Images', label: 'JPEG Image', ext: 'jpg' },
  'image/png': { category: 'Images', label: 'PNG Image', ext: 'png' },
  'image/webp': { category: 'Images', label: 'WebP Image', ext: 'webp' },
  'application/pdf': { category: 'Documents', label: 'PDF Document', ext: 'pdf' },
  'application/zip': { category: 'Documents', label: 'ZIP Archive', ext: 'zip' },
  'application/x-zip-compressed': { category: 'Documents', label: 'ZIP Archive', ext: 'zip' },
  'application/vnd.apple.mpegurl': { category: 'Videos', label: 'HLS Playlist (M3U8)', ext: 'm3u8' },
  'application/x-mpegurl': { category: 'Videos', label: 'HLS Playlist (M3U8)', ext: 'm3u8' },
  'application/dash+xml': { category: 'Videos', label: 'MPEG-DASH Manifest', ext: 'mpd' },
};

export function formatBytes(bytes) {
  if (typeof bytes !== 'number' || Number.isNaN(bytes) || bytes <= 0) {
    return 'Unknown';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  return `${value >= 10 || unitIdx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIdx]}`;
}

export function coerceUrl(urlOrString) {
  if (urlOrString instanceof URL) return urlOrString;
  const trimmed = String(urlOrString || '').trim();
  if (!trimmed) {
    throw new Error('URL is required.');
  }
  const hasExplicitScheme =
    /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ||
    /^(javascript|data|mailto|tel|blob|about|file):/i.test(trimmed);
  const parsed = new URL(hasExplicitScheme ? trimmed : `https://${trimmed}`);
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  return parsed;
}

export function inferFilenameFromUrl(urlObj) {
  const segments = urlObj.pathname.split('/').filter(Boolean);
  const last = segments[segments.length - 1];
  if (!last) return 'media_resource';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

export function inferExtension(filename) {
  const idx = filename.lastIndexOf('.');
  if (idx <= 0 || idx === filename.length - 1) return '';
  const ext = filename.slice(idx + 1).toLowerCase();
  return ext.length <= 5 ? ext : '';
}

export function parseContentDispositionFilename(headerValue) {
  if (!headerValue) return null;
  const utf8Match = headerValue.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].replace(/["']/g, ''));
    } catch {
      return utf8Match[1];
    }
  }
  const asciiMatch = headerValue.match(/filename="?([^";]+)"?/i);
  return asciiMatch?.[1] || null;
}

export function parseContentRangeTotal(headerValue) {
  if (!headerValue) return null;
  const match = headerValue.match(/bytes\s+\d+-\d+\/(\d+)/i);
  if (!match?.[1]) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export async function probeResourceHeadersBrowser(urlString, signal) {
  const headResponse = await fetch(urlString, {
    method: 'HEAD',
    mode: 'cors',
    redirect: 'follow',
    signal,
  });

  if (headResponse.status === 405 || headResponse.status === 501) {
    return fetch(urlString, {
      method: 'GET',
      mode: 'cors',
      redirect: 'follow',
      headers: { Range: 'bytes=0-0' },
      signal,
    });
  }

  return headResponse;
}

export async function fetchBoundedTextBrowser(urlString, maxBytes = 512 * 1024) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(urlString, {
      method: 'GET',
      mode: 'cors',
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!response.ok) return null;
    if (!response.body || typeof response.body.getReader !== 'function') {
      const text = await response.text();
      return text.slice(0, maxBytes);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let total = 0;
    let out = '';
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      out += decoder.decode(value, { stream: true });
    }
    if (total >= maxBytes) {
      controller.abort();
    }
    return out;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function sanitizeMediaFileName(rawTitle, extension = '', fallback = 'nova_media') {
  const cleaned = String(rawTitle || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 96)
    .replace(/[.\s_]+$/g, '');

  const base = cleaned || fallback;
  const ext = String(extension || '').replace(/^\./, '').toLowerCase();
  if (!ext) return base;
  return base.toLowerCase().endsWith(`.${ext}`) ? base : `${base}.${ext}`;
}

function isLoginPathUrl(rawUrl) {
  try {
    const pathname = new URL(rawUrl).pathname.toLowerCase();
    return /^\/(?:accounts\/login|login\.php|login\/?$|checkpoint\/?|challenge\/?)/.test(pathname);
  } catch {
    return false;
  }
}

function normalizeStructuredProbe(source, raw, fallbackUrl) {
  if (!raw || raw.ok === false) {
    return {
      source,
      ok: false,
      errorCode: raw?.errorCode || `${source.toUpperCase()}_ERROR`,
      errorMessage: raw?.errorMessage || `Inspection failed via ${source}.`,
    };
  }

  return {
    source,
    ok: true,
    statusCode: raw.statusCode,
    finalUrl: raw.finalUrl || fallbackUrl,
    redirected: Boolean(raw.redirected),
    redirectChain: Array.isArray(raw.redirectChain) ? raw.redirectChain : [],
    mimeType: raw.mimeType ? String(raw.mimeType).toLowerCase() : '',
    contentLength:
      typeof raw.contentLength === 'number' && raw.contentLength >= 0 ? raw.contentLength : null,
    acceptRanges: Boolean(raw.acceptRanges),
    contentDisposition: raw.contentDisposition || null,
    browserCorsAllowed: Boolean(raw.browserCorsAllowed),
    isDirectMedia: Boolean(raw.isDirectMedia),
    isHtml: Boolean(raw.isHtml),
    isManifest: Boolean(raw.isManifest),
    requiresAuth: Boolean(raw.requiresAuth),
    unavailableNotice: Boolean(raw.unavailableNotice),
    htmlSnippet: raw.htmlSnippet || null,
    manifestSnippet: raw.manifestSnippet || null,
    pageMetadata: raw.pageMetadata || null,
    discoveredMedia: Array.isArray(raw.discoveredMedia) ? raw.discoveredMedia : [],
    metadata: raw.metadata || null,
    apiSource: raw.apiSource || null,
    capabilityStatus: raw.capabilityStatus || null,
    message: raw.message || null,
  };
}

export async function inspectViaBrowserFallback(urlString) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await probeResourceHeadersBrowser(urlString, controller.signal);
    clearTimeout(timer);

    const finalUrl = response.url || urlString;
    const redirected = Boolean(response.redirected && finalUrl !== urlString);
    const mimeType =
      response.headers.get('content-type')?.split(';')[0]?.trim()?.toLowerCase() || '';
    const contentRangeTotal = parseContentRangeTotal(response.headers.get('content-range'));
    const contentLengthHeader = response.headers.get('content-length');
    const parsedLen = contentLengthHeader ? Number(contentLengthHeader) : null;
    const contentLength =
      contentRangeTotal ??
      (response.status !== 206 && Number.isFinite(parsedLen) && parsedLen >= 0 ? parsedLen : null);
    const acceptRanges =
      response.status === 206 ||
      response.headers.get('accept-ranges')?.toLowerCase() === 'bytes';
    const contentDisposition = response.headers.get('content-disposition');
    const isHtml = mimeType.includes('text/html') || mimeType.includes('application/xhtml');
    const isManifest =
      mimeType.includes('mpegurl') ||
      mimeType.includes('dash+xml') ||
      finalUrl.toLowerCase().split('?')[0].endsWith('.m3u8') ||
      finalUrl.toLowerCase().split('?')[0].endsWith('.mpd');
    const isDirectMedia =
      (response.ok || response.status === 206) &&
      !isHtml &&
      !isManifest &&
      (mimeType.startsWith('video/') ||
        mimeType.startsWith('audio/') ||
        mimeType.startsWith('image/') ||
        mimeType === 'application/pdf' ||
        mimeType === 'application/zip' ||
        mimeType === 'application/x-zip-compressed' ||
        mimeType === 'application/octet-stream');

    const redirectedToLogin = isLoginPathUrl(finalUrl);

    return {
      source: 'browser',
      ok: true,
      statusCode: response.status,
      finalUrl,
      redirected,
      redirectChain: [],
      mimeType,
      contentLength,
      acceptRanges,
      contentDisposition,
      browserCorsAllowed: response.ok || response.status === 206,
      isDirectMedia,
      isHtml,
      isManifest,
      requiresAuth: response.status === 401 || response.status === 403 || redirectedToLogin,
      unavailableNotice: false,
      htmlSnippet: null,
      manifestSnippet: null,
      pageMetadata: null,
      discoveredMedia: [],
    };
  } catch (err) {
    clearTimeout(timer);
    const isTimeout = err?.name === 'AbortError';
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    return {
      source: 'browser',
      ok: false,
      errorCode: isOffline
        ? 'NETWORK_UNAVAILABLE'
        : isTimeout
          ? 'TIMEOUT'
          : 'BROWSER_ORIGIN_RESTRICTED',
      errorMessage: isOffline
        ? 'No internet connection is available. Check your network and try again.'
        : isTimeout
          ? 'The request timed out while inspecting this URL.'
          : 'This origin does not allow cross-origin browser header inspection.',
    };
  }
}

export async function inspectUrlWithNativeOrBackendOrBrowser(
  urlString,
  { preferBackend = false } = {}
) {
  // 1. Native Android OkHttp Bridge takes precedence on Capacitor Android
  const nativeProbe = await inspectUrlViaNative(urlString);
  if (nativeProbe.available) {
    return normalizeStructuredProbe('native', nativeProbe.result, urlString);
  }

  // 2. If a platform provider prefers server-side official API / header analysis, try configured backend first
  if (preferBackend) {
    const backendProbe = await inspectUrlViaBackend(urlString);
    if (backendProbe.available) {
      return normalizeStructuredProbe('backend', backendProbe.result, urlString);
    }
  }

  // 3. Browser direct HTTP inspection
  const browserProbe = await inspectViaBrowserFallback(urlString);
  if (browserProbe.ok) {
    return browserProbe;
  }

  // 4. Optional backend inspection if browser direct probe was blocked by cross-origin header policy
  if (!preferBackend && browserProbe.errorCode === 'BROWSER_ORIGIN_RESTRICTED') {
    const backendProbe = await inspectUrlViaBackend(urlString);
    if (backendProbe.available) {
      return normalizeStructuredProbe('backend', backendProbe.result, urlString);
    }
  }

  return browserProbe;
}

export class BaseMediaProvider {
  constructor({ id, name }) {
    this.id = id;
    this.name = name;
    this.lastAnalysis = null;
  }

  canHandle(_url) {
    return false;
  }

  async inspect(_url) {
    throw new Error(`${this.name} must implement inspect(url).`);
  }

  _record(analysis) {
    this.lastAnalysis = analysis;
    return analysis;
  }

  getAvailableFormats() {
    if (!this.lastAnalysis) return [];
    return this.lastAnalysis.qualities?.length
      ? [...this.lastAnalysis.qualities]
      : [...(this.lastAnalysis.formats || [])];
  }

  getDownloadCapability() {
    if (!this.lastAnalysis) {
      return {
        status: CAPABILITY_STATUS.UNSUPPORTED_SOURCE,
        canDownloadDirectly: false,
        supportsResume: false,
      };
    }
    return {
      status: this.lastAnalysis.capabilityStatus,
      canDownloadDirectly: Boolean(this.lastAnalysis.canDownloadDirectly),
      supportsResume: Boolean(this.lastAnalysis.supportsResume),
      requiresNativeBridge: this.lastAnalysis.status === 'unverified_cors',
    };
  }

  getFailureReason() {
    if (!this.lastAnalysis) return null;
    if (this.lastAnalysis.capabilityStatus === CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE) {
      return null;
    }
    return this.lastAnalysis.failureReason || {
      code: this.lastAnalysis.capabilityStatus,
      reason: this.lastAnalysis.message,
    };
  }
}
