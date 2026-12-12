import { inspectUrlViaBackend } from '../backendConfig.js';
import {
  BaseMediaProvider,
  CAPABILITY_STATUS,
  coerceUrl,
} from './baseProvider.js';

function isYouTubeHost(hostname) {
  const host = hostname.toLowerCase();
  return (
    host === 'youtube.com' ||
    host.endsWith('.youtube.com') ||
    host === 'youtu.be' ||
    host === 'youtube-nocookie.com'
  );
}

export function extractYouTubeVideoId(urlObj) {
  const host = urlObj.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'youtu.be') {
    const id = urlObj.pathname.split('/').filter(Boolean)[0];
    return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  }
  const vParam = urlObj.searchParams.get('v');
  if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
    return vParam;
  }
  const segments = urlObj.pathname.split('/').filter(Boolean);
  if (segments.length >= 2 && ['shorts', 'live', 'embed', 'v'].includes(segments[0])) {
    const candidate = segments[1];
    return /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : null;
  }
  return null;
}

async function fetchPublicYouTubeOEmbed(canonicalUrl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    const res = await fetch(oembedUrl, { method: 'GET', mode: 'cors', signal: controller.signal });
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      return {
        ok: true,
        capabilityStatus: CAPABILITY_STATUS.AUTHENTICATION_REQUIRED,
        statusCode: res.status,
      };
    }
    if (res.status === 404 || res.status === 400) {
      return {
        ok: true,
        capabilityStatus: CAPABILITY_STATUS.UNSUPPORTED_SOURCE,
        statusCode: res.status,
      };
    }
    if (!res.ok) {
      return { ok: false, errorCode: `HTTP_${res.status}`, errorMessage: `YouTube oEmbed returned HTTP ${res.status}.` };
    }
    const data = await res.json();
    return {
      ok: true,
      capabilityStatus: CAPABILITY_STATUS.PUBLIC_METADATA_ONLY,
      statusCode: 200,
      apiSource: 'youtube-oembed',
      metadata: {
        title: data.title || null,
        authorName: data.author_name || null,
        thumbnailUrl: data.thumbnail_url || null,
        width: data.width || null,
        height: data.height || null,
      },
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      errorCode: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR',
      errorMessage:
        err?.name === 'AbortError'
          ? 'Timed out while requesting public YouTube oEmbed metadata.'
          : 'Unable to reach YouTube oEmbed endpoint from this environment.',
    };
  }
}

export class YouTubeProvider extends BaseMediaProvider {
  constructor() {
    super({
      id: 'youtube-official-api',
      name: 'YouTube Official Metadata Inspector',
    });
  }

  canHandle(url) {
    try {
      const urlObj = coerceUrl(url);
      return isYouTubeHost(urlObj.hostname);
    } catch {
      return false;
    }
  }

  async inspect(url) {
    const urlObj = coerceUrl(url);
    const domain = urlObj.hostname.replace(/^www\./i, '');
    const videoId = extractYouTubeVideoId(urlObj);

    if (!videoId) {
      return this._record({
        status: 'provider_required',
        capabilityStatus: CAPABILITY_STATUS.UNSUPPORTED_SOURCE,
        statusTitle: CAPABILITY_STATUS.UNSUPPORTED_SOURCE,
        providerId: this.id,
        providerName: this.name,
        sourceUrl: urlObj.toString(),
        finalUrl: urlObj.toString(),
        redirected: false,
        domain,
        fileName: 'youtube_non_video_url',
        extension: '',
        mimeType: 'text/html',
        detectedFileType: 'YouTube Non-Video Page',
        category: 'Videos',
        fileSizeBytes: null,
        fileSizeLabel: 'Unavailable',
        supportsResume: false,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: 'INVALID_OR_NON_VIDEO_URL',
          reason: 'URL does not reference an individual YouTube watch, Shorts, Live, or share video ID.',
        },
        message: 'Only individual YouTube video links (/watch?v=..., /shorts/..., youtu.be/...) can be inspected for official metadata.',
      });
    }

    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;

    // 1. Prefer server-side backend (uses YOUTUBE_API_KEY via YouTube Data API v3 when configured, or oEmbed)
    const backendProbe = await inspectUrlViaBackend(canonicalUrl);
    let apiResult = null;
    if (backendProbe.available && backendProbe.result && backendProbe.result.ok !== false) {
      apiResult = backendProbe.result;
    } else {
      // 2. Permitted unauthenticated fallback to YouTube official oEmbed endpoint
      apiResult = await fetchPublicYouTubeOEmbed(canonicalUrl);
    }

    if (!apiResult || apiResult.ok === false) {
      return this._record({
        status: 'server_error',
        capabilityStatus: CAPABILITY_STATUS.NETWORK_ERROR,
        statusTitle: CAPABILITY_STATUS.NETWORK_ERROR,
        providerId: this.id,
        providerName: this.name,
        sourceUrl: urlObj.toString(),
        finalUrl: canonicalUrl,
        redirected: canonicalUrl !== urlObj.toString(),
        domain,
        fileName: `youtube_${videoId}`,
        extension: '',
        mimeType: null,
        detectedFileType: 'YouTube Video (Unavailable)',
        category: 'Videos',
        fileSizeBytes: null,
        fileSizeLabel: 'Unavailable',
        supportsResume: false,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: apiResult?.errorCode || 'NETWORK_ERROR',
          reason: apiResult?.errorMessage || 'Failed to inspect YouTube video metadata.',
        },
        message: apiResult?.errorMessage || 'Network error while querying YouTube metadata.',
      });
    }

    if (apiResult.capabilityStatus === CAPABILITY_STATUS.AUTHENTICATION_REQUIRED) {
      return this._record({
        status: 'server_error',
        capabilityStatus: CAPABILITY_STATUS.AUTHENTICATION_REQUIRED,
        statusTitle: CAPABILITY_STATUS.AUTHENTICATION_REQUIRED,
        providerId: this.id,
        providerName: this.name,
        sourceUrl: urlObj.toString(),
        finalUrl: canonicalUrl,
        redirected: canonicalUrl !== urlObj.toString(),
        domain,
        fileName: `youtube_${videoId}`,
        extension: '',
        mimeType: 'text/html',
        detectedFileType: 'Private or Restricted YouTube Video',
        category: 'Videos',
        fileSizeBytes: null,
        fileSizeLabel: 'Unavailable',
        supportsResume: false,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: 'YOUTUBE_AUTH_REQUIRED',
          reason: apiResult.message || 'This YouTube video requires sign-in or owner permission.',
        },
        message: apiResult.message || 'This YouTube video is private or restricted and requires authorization.',
      });
    }

    if (apiResult.capabilityStatus === CAPABILITY_STATUS.UNSUPPORTED_SOURCE) {
      return this._record({
        status: 'provider_required',
        capabilityStatus: CAPABILITY_STATUS.UNSUPPORTED_SOURCE,
        statusTitle: CAPABILITY_STATUS.UNSUPPORTED_SOURCE,
        providerId: this.id,
        providerName: this.name,
        sourceUrl: urlObj.toString(),
        finalUrl: canonicalUrl,
        redirected: canonicalUrl !== urlObj.toString(),
        domain,
        fileName: `youtube_${videoId}`,
        extension: '',
        mimeType: 'text/html',
        detectedFileType: 'Unavailable YouTube Video',
        category: 'Videos',
        fileSizeBytes: null,
        fileSizeLabel: 'Unavailable',
        supportsResume: false,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: 'YOUTUBE_NOT_FOUND',
          reason: apiResult.message || 'YouTube reported this video ID as unavailable.',
        },
        message: apiResult.message || 'No public video was found for this YouTube ID.',
      });
    }

    const meta = {
      ...(apiResult.metadata || {}),
      canonicalUrl,
    };
    const detailBits = [
      meta.authorName ? `Channel: ${meta.authorName}` : null,
      meta.durationLabel ? `Duration: ${meta.durationLabel}` : null,
      meta.definition ? `Definition: ${meta.definition}` : null,
    ].filter(Boolean);

    return this._record({
      status: 'provider_required',
      capabilityStatus: CAPABILITY_STATUS.PUBLIC_METADATA_ONLY,
      statusTitle: CAPABILITY_STATUS.PUBLIC_METADATA_ONLY,
      providerId: this.id,
      providerName:
        apiResult.apiSource === 'youtube-data-api-v3'
          ? 'YouTube Data API v3'
          : 'YouTube Official oEmbed API',
      sourceUrl: urlObj.toString(),
      finalUrl: canonicalUrl,
      redirected: canonicalUrl !== urlObj.toString(),
      domain,
      fileName: meta.title || `YouTube Video (${videoId})`,
      extension: '',
      mimeType: 'text/html',
      detectedFileType: detailBits.length
        ? `YouTube Video (${detailBits.join(' · ')})`
        : 'YouTube Video Metadata',
      category: 'Videos',
      fileSizeBytes: null,
      fileSizeLabel: 'Stream extraction not permitted',
      supportsResume: false,
      formats: [],
      qualities: [],
      metadata: meta,
      canDownloadDirectly: false,
      failureReason: {
        code: 'DOWNLOAD_NOT_AUTHORIZED',
        reason: 'YouTube API/oEmbed permits metadata inspection only and does not authorize direct video stream downloads.',
      },
      message:
        apiResult.message ||
        'Permitted YouTube metadata was retrieved. NOVA strictly distinguishes metadata access from download authorization and does not extract protected playback streams.',
    });
  }
}
