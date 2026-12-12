import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const MAX_REDIRECTS = 5;
const MAX_BODY_BYTES = 256 * 1024;
const MAX_SOCIAL_HTML_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 10000;
const INSPECTOR_UA = 'NOVA-Media-Inspector/1.0 (+https://nova.local)';
const BROWSER_DOCUMENT_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-Dest': 'document',
};

interface RedirectHop {
  url: string;
  statusCode: number;
  location?: string;
}

interface VerifiedMediaCandidate {
  id: string;
  label: string;
  detail: string;
  downloadUrl: string;
  mimeType: string;
  formatLabel: string;
  fileSizeBytes: number | null;
  acceptRanges: boolean;
  browserCorsAllowed: boolean;
  verified: boolean;
  height: number | null;
  durationSeconds: number | null;
  sourceTag: string;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(normalized.slice(7));
  }
  const version = net.isIP(normalized);
  if (version === 4) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // Loopback 127.0.0.0/8
    if (a === 169 && b === 254) return true; // Link-local / metadata 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // Private 172.16.0.0/12
    if (a === 192 && b === 168) return true; // Private 192.168.0.0/16
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }
  if (version === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fe80:')) return true; // Link-local
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // Unique local
    if (normalized.startsWith('ff')) return true; // Multicast
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('UNSUPPORTED_SCHEME');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('BLOCKED_HOST');
  }
  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('BLOCKED_HOST');
    }
    return parsed;
  }
  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error('DNS_NOT_FOUND');
  }
  if (!records.length || records.some((rec) => isPrivateOrReservedIp(rec.address))) {
    throw new Error('BLOCKED_HOST');
  }
  return parsed;
}

async function safeFetchWithRedirects(
  startUrl: string,
  init: RequestInit = {}
): Promise<{ response: Response; finalUrl: string; redirected: boolean; redirectChain: RedirectHop[] }> {
  let currentUrl = startUrl;
  let redirects = 0;
  const redirectChain: RedirectHop[] = [];

  while (true) {
    await assertSafePublicUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(currentUrl, {
        ...init,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': INSPECTOR_UA,
          ...(init.headers || {}),
        },
      });
      clearTimeout(timer);

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        await response.body?.cancel().catch(() => {});
        if (!location) {
          throw new Error('INVALID_REDIRECT');
        }
        const nextUrl = new URL(location, currentUrl).toString();
        redirectChain.push({
          url: currentUrl,
          statusCode: response.status,
          location: nextUrl,
        });
        redirects += 1;
        if (redirects > MAX_REDIRECTS) {
          throw new Error('TOO_MANY_REDIRECTS');
        }
        currentUrl = nextUrl;
        continue;
      }

      redirectChain.push({
        url: currentUrl,
        statusCode: response.status,
      });

      return {
        response,
        finalUrl: currentUrl,
        redirected: currentUrl !== startUrl,
        redirectChain,
      };
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }
}

async function readBoundedText(response: Response, maxBytes = MAX_BODY_BYTES): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let out = '';

  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      out += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return out;
}

function sanitizeDownloadFilename(rawName: string | undefined, fallbackUrl: string, mimeType: string): string {
  let base = String(rawName || '').trim();
  if (!base) {
    try {
      const segs = new URL(fallbackUrl).pathname.split('/').filter(Boolean);
      base = segs[segs.length - 1] || 'nova_download';
      base = decodeURIComponent(base);
    } catch {
      base = 'nova_download';
    }
  }
  const cleaned = base
    .replace(/[\r\n\t"\\/:*?<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140)
    .replace(/^[._]+|[._\s]+$/g, '');

  const finalBase = cleaned || 'nova_download';
  if (/\.[a-z0-9]{2,5}$/i.test(finalBase)) {
    return finalBase;
  }
  const mimeExtMap: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'application/pdf': 'pdf',
    'application/zip': 'zip',
  };
  const ext = mimeExtMap[mimeType];
  return ext ? `${finalBase}.${ext}` : finalBase;
}

function decodeHtmlEntities(input: string | null): string | null {
  if (!input) return null;
  const named: Record<string, string> = {
    amp: '&',
    quot: '"',
    apos: "'",
    lt: '<',
    gt: '>',
    nbsp: ' ',
    middot: '·',
    mdash: '—',
    ndash: '–',
    hellip: '…',
  };
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&([a-z]+);/gi, (full, name) => named[name.toLowerCase()] ?? full)
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMinimalHtmlMetadata(html: string) {
  const findMeta = (prop: string): string | null => {
    const escaped = prop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']*)["']`,
      'i'
    );
    const reverseRegex = new RegExp(
      `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${escaped}["']`,
      'i'
    );
    const raw = regex.exec(html)?.[1] ?? reverseRegex.exec(html)?.[1] ?? null;
    return decodeHtmlEntities(raw);
  };

  const title =
    findMeta('og:title') ||
    decodeHtmlEntities(html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ?? null);

  return {
    title,
    description: findMeta('og:description') || findMeta('description'),
    ogType: findMeta('og:type'),
    ogUrl: findMeta('og:url'),
    ogImage: findMeta('og:image'),
    ogVideo: findMeta('og:video:secure_url') || findMeta('og:video:url') || findMeta('og:video'),
    ogVideoType: findMeta('og:video:type'),
    ogAudio: findMeta('og:audio:secure_url') || findMeta('og:audio'),
  };
}

function isLoginPathUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const path = parsed.pathname.toLowerCase();
    return /^\/(?:accounts\/login|login\.php|login\/?$|checkpoint\/?|challenge\/?)/.test(path);
  } catch {
    return false;
  }
}

function unescapeJsonUrl(raw: string): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/\\\//g, '/')
    .replace(/\\u0025/gi, '%')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u003d/gi, '=')
    .replace(/\\u003f/gi, '?')
    .replace(/&amp;/g, '&')
    .trim();
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function parseFacebookEfgHint(mediaUrl: string): { height: number | null; durationSeconds: number | null; qualityHint: string | null } {
  try {
    const efg = new URL(mediaUrl).searchParams.get('efg');
    if (!efg) return { height: null, durationSeconds: null, qualityHint: null };
    const decoded = Buffer.from(efg, 'base64').toString('utf8');
    const parsed = JSON.parse(decoded) as { vencode_tag?: string; duration_s?: number };
    const tag = String(parsed.vencode_tag || '');
    const resMatch = tag.match(/\.(\d{3,4})\.(?:dash_|sve_)/i) || tag.match(/_(\d{3,4})p/i);
    const height = resMatch?.[1] ? Number(resMatch[1]) : null;
    const durationSeconds =
      typeof parsed.duration_s === 'number' && Number.isFinite(parsed.duration_s) && parsed.duration_s > 0
        ? Math.round(parsed.duration_s)
        : null;
    const qualityHint = height ? `${height}p` : null;
    return {
      height: height && Number.isFinite(height) ? height : null,
      durationSeconds,
      qualityHint,
    };
  } catch {
    return { height: null, durationSeconds: null, qualityHint: null };
  }
}

function parseContentRangeTotal(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const match = headerValue.match(/bytes\s+\d+-\d+\/(\d+)/i);
  if (!match?.[1]) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function isBrowserCorsPermitted(headers: Headers): boolean {
  const acao = headers.get('access-control-allow-origin')?.trim();
  return acao === '*';
}

async function verifyDiscoveredMediaCandidate(
  candidateUrl: string,
  meta: {
    id: string;
    label: string;
    sourceTag: string;
    height?: number | null;
    durationSeconds?: number | null;
  }
): Promise<VerifiedMediaCandidate | null> {
  try {
    let head = await safeFetchWithRedirects(candidateUrl, {
      method: 'HEAD',
      headers: {
        'User-Agent': BROWSER_DOCUMENT_HEADERS['User-Agent'],
        Accept: '*/*',
      },
    });
    if (head.response.status === 405 || head.response.status === 501) {
      await head.response.body?.cancel().catch(() => {});
      head = await safeFetchWithRedirects(head.finalUrl, {
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_DOCUMENT_HEADERS['User-Agent'],
          Range: 'bytes=0-0',
        },
      });
    }

    const { response, finalUrl } = head;
    const status = response.status;
    const mimeType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() || '';
    const contentRangeTotal = parseContentRangeTotal(response.headers.get('content-range'));
    const rawLen = response.headers.get('content-length');
    const parsedLen = rawLen ? Number(rawLen) : null;
    const fileSizeBytes =
      contentRangeTotal ??
      (status !== 206 && parsedLen !== null && Number.isFinite(parsedLen) && parsedLen > 0 ? parsedLen : null);
    const acceptRanges =
      status === 206 || response.headers.get('accept-ranges')?.toLowerCase() === 'bytes';
    const browserCorsAllowed = isBrowserCorsPermitted(response.headers);
    await response.body?.cancel().catch(() => {});

    const isSuccess = (status >= 200 && status < 300) || status === 206;
    const isMediaMime =
      mimeType.startsWith('video/') || mimeType.startsWith('audio/') || mimeType === 'application/octet-stream';
    if (!isSuccess || !isMediaMime) {
      return null;
    }

    const formatLabel = mimeType.includes('webm')
      ? 'WEBM'
      : mimeType.startsWith('audio/')
        ? 'AUDIO'
        : 'MP4';

    const detailParts = [meta.sourceTag];
    if (fileSizeBytes) {
      const mb = fileSizeBytes / (1024 * 1024);
      detailParts.push(mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(fileSizeBytes / 1024)} KB`);
    }
    if (meta.durationSeconds) {
      detailParts.push(`${meta.durationSeconds}s`);
    }

    return {
      id: meta.id,
      label: meta.label,
      detail: detailParts.join(' · '),
      downloadUrl: finalUrl,
      mimeType: mimeType || 'video/mp4',
      formatLabel,
      fileSizeBytes,
      acceptRanges,
      browserCorsAllowed,
      verified: true,
      height: meta.height ?? null,
      durationSeconds: meta.durationSeconds ?? null,
      sourceTag: meta.sourceTag,
    };
  } catch {
    return null;
  }
}

function extractFacebookRawCandidates(html: string, ogVideo: string | null) {
  const rawList: Array<{ key: string; url: string; tier: 'HD' | 'SD' | 'OG' }> = [];
  const patterns: Array<{ key: string; regex: RegExp; tier: 'HD' | 'SD' }> = [
    { key: 'browser_native_hd_url', regex: /"browser_native_hd_url"\s*:\s*"([^"]+)"/g, tier: 'HD' },
    { key: 'playable_url_quality_hd', regex: /"playable_url_quality_hd"\s*:\s*"([^"]+)"/g, tier: 'HD' },
    { key: 'hd_src', regex: /"hd_src(?:_no_ratelimit)?"\s*:\s*"([^"]+)"/g, tier: 'HD' },
    { key: 'browser_native_sd_url', regex: /"browser_native_sd_url"\s*:\s*"([^"]+)"/g, tier: 'SD' },
    { key: 'playable_url', regex: /"playable_url"\s*:\s*"([^"]+)"/g, tier: 'SD' },
    { key: 'sd_src', regex: /"sd_src(?:_no_ratelimit)?"\s*:\s*"([^"]+)"/g, tier: 'SD' },
  ];

  const seenUrls = new Set<string>();
  for (const { key, regex, tier } of patterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(html)) !== null) {
      const resolved = unescapeJsonUrl(match[1]);
      if (resolved && !seenUrls.has(resolved)) {
        seenUrls.add(resolved);
        rawList.push({ key, url: resolved, tier });
      }
      if (rawList.length >= 6) break;
    }
  }

  if (ogVideo) {
    const resolvedOg = unescapeJsonUrl(ogVideo) || ogVideo;
    if (!seenUrls.has(resolvedOg) && !/facebook\.com\/(reel|watch|share|videos)/i.test(resolvedOg)) {
      seenUrls.add(resolvedOg);
      rawList.push({ key: 'og:video', url: resolvedOg, tier: 'OG' });
    }
  }

  return rawList;
}

function parseIso8601Duration(iso: string | undefined): string | null {
  if (!iso) return null;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return null;
  const hrs = Number(match[1] || 0);
  const mins = Number(match[2] || 0);
  const secs = Number(match[3] || 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

function extractYouTubeVideoId(urlObj: URL): string | null {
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

async function analyzeYouTubeServerSide(urlObj: URL) {
  const videoId = extractYouTubeVideoId(urlObj);
  if (!videoId) {
    return {
      ok: true,
      provider: 'youtube',
      capabilityStatus: 'Unsupported Source',
      statusCode: 400,
      finalUrl: urlObj.toString(),
      redirected: false,
      requiresAuth: false,
      metadataOnly: true,
      isDirectMedia: false,
      message: 'This YouTube URL does not reference a valid video ID (playlists, channels, or search pages are not downloadable video items).',
    };
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();

  if (apiKey) {
    const apiUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
    apiUrl.searchParams.set('part', 'snippet,contentDetails,status');
    apiUrl.searchParams.set('id', videoId);
    apiUrl.searchParams.set('key', apiKey);

    const apiRes = await fetch(apiUrl.toString(), { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (apiRes.ok) {
      const payload = await apiRes.json() as {
        items?: Array<{
          snippet?: {
            title?: string;
            channelTitle?: string;
            thumbnails?: { maxres?: { url?: string }; high?: { url?: string }; default?: { url?: string } };
          };
          contentDetails?: { duration?: string; definition?: string; licensedContent?: boolean };
          status?: { privacyStatus?: string; embeddable?: boolean };
        }>;
      };

      const item = payload.items?.[0];
      if (!item) {
        return {
          ok: true,
          provider: 'youtube',
          capabilityStatus: 'Unsupported Source',
          statusCode: 404,
          finalUrl: canonicalUrl,
          redirected: canonicalUrl !== urlObj.toString(),
          requiresAuth: false,
          metadataOnly: true,
          isDirectMedia: false,
          message: 'YouTube Data API v3 reported no public video matching this ID (it may be deleted or private).',
        };
      }

      const privacy = item.status?.privacyStatus || 'public';
      if (privacy === 'private') {
        return {
          ok: true,
          provider: 'youtube',
          capabilityStatus: 'Authentication Required',
          statusCode: 403,
          finalUrl: canonicalUrl,
          redirected: canonicalUrl !== urlObj.toString(),
          requiresAuth: true,
          metadataOnly: true,
          isDirectMedia: false,
          message: 'This YouTube video is private and requires account authorization. NOVA does not bypass access controls.',
        };
      }

      return {
        ok: true,
        provider: 'youtube',
        capabilityStatus: 'Public Metadata Only',
        statusCode: 200,
        finalUrl: canonicalUrl,
        redirected: canonicalUrl !== urlObj.toString(),
        requiresAuth: false,
        metadataOnly: true,
        isDirectMedia: false,
        apiSource: 'youtube-data-api-v3',
        metadata: {
          videoId,
          title: item.snippet?.title || `YouTube Video (${videoId})`,
          authorName: item.snippet?.channelTitle || null,
          thumbnailUrl:
            item.snippet?.thumbnails?.maxres?.url ||
            item.snippet?.thumbnails?.high?.url ||
            item.snippet?.thumbnails?.default?.url ||
            null,
          durationLabel: parseIso8601Duration(item.contentDetails?.duration),
          definition: item.contentDetails?.definition?.toUpperCase() || null,
          embeddable: Boolean(item.status?.embeddable),
        },
        message: 'Retrieved official metadata via YouTube Data API v3. YouTube Data API provides authorized metadata only and does not expose downloadable video streams.',
      };
    }
  }

  // Fallback to official public YouTube oEmbed endpoint
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
  const oembedRes = await fetch(oembedUrl, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });

  if (oembedRes.status === 401 || oembedRes.status === 403) {
    return {
      ok: true,
      provider: 'youtube',
      capabilityStatus: 'Authentication Required',
      statusCode: oembedRes.status,
      finalUrl: canonicalUrl,
      redirected: canonicalUrl !== urlObj.toString(),
      requiresAuth: true,
      metadataOnly: true,
      isDirectMedia: false,
      message: 'YouTube restricted public metadata/embedding access for this video (requires sign-in or owner authorization).',
    };
  }

  if (oembedRes.status === 404 || oembedRes.status === 400) {
    return {
      ok: true,
      provider: 'youtube',
      capabilityStatus: 'Unsupported Source',
      statusCode: oembedRes.status,
      finalUrl: canonicalUrl,
      redirected: canonicalUrl !== urlObj.toString(),
      requiresAuth: false,
      metadataOnly: true,
      isDirectMedia: false,
      message: 'YouTube oEmbed returned HTTP 404/400. The video may be unavailable, private, or the link is invalid.',
    };
  }

  if (!oembedRes.ok) {
    return {
      ok: false,
      errorCode: 'HTTP_ERROR',
      errorMessage: `YouTube metadata endpoint returned HTTP ${oembedRes.status}.`,
    };
  }

  const oembed = await oembedRes.json() as {
    title?: string;
    author_name?: string;
    thumbnail_url?: string;
    width?: number;
    height?: number;
  };

  return {
    ok: true,
    provider: 'youtube',
    capabilityStatus: 'Public Metadata Only',
    statusCode: 200,
    finalUrl: canonicalUrl,
    redirected: canonicalUrl !== urlObj.toString(),
    requiresAuth: false,
    metadataOnly: true,
    isDirectMedia: false,
    apiSource: 'youtube-oembed',
    metadata: {
      videoId,
      title: oembed.title || `YouTube Video (${videoId})`,
      authorName: oembed.author_name || null,
      thumbnailUrl: oembed.thumbnail_url || null,
      width: oembed.width || null,
      height: oembed.height || null,
    },
    message: 'Retrieved permitted metadata via YouTube oEmbed. YouTube does not authorize direct playback stream extraction without explicit platform/owner authorization.',
  };
}

async function performGenericHttpInspection(rawUrl: string) {
  let headRes = await safeFetchWithRedirects(rawUrl, { method: 'HEAD' });
  if (headRes.response.status === 405 || headRes.response.status === 501 || (headRes.response.ok && !headRes.response.headers.get('content-type'))) {
    await headRes.response.body?.cancel().catch(() => {});
    headRes = await safeFetchWithRedirects(headRes.finalUrl, {
      method: 'GET',
      headers: { Range: 'bytes=0-0' },
    });
  }

  const { response, finalUrl, redirected, redirectChain } = headRes;
  const statusCode = response.status;
  const mimeType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() || '';
  const contentRangeTotal = parseContentRangeTotal(response.headers.get('content-range'));
  const rawLen = response.headers.get('content-length');
  const parsedLen = rawLen ? Number(rawLen) : null;
  const contentLength =
    contentRangeTotal ??
    (statusCode !== 206 && parsedLen !== null && Number.isFinite(parsedLen) && parsedLen >= 0 ? parsedLen : null);
  const acceptRanges =
    statusCode === 206 || response.headers.get('accept-ranges')?.toLowerCase() === 'bytes';
  const contentDisposition = response.headers.get('content-disposition');
  const browserCorsAllowed = isBrowserCorsPermitted(response.headers);

  await response.body?.cancel().catch(() => {});

  const isHtml = mimeType.includes('text/html') || mimeType.includes('application/xhtml');
  const cleanUrlPath = finalUrl.toLowerCase().split('?')[0];
  const isManifest =
    mimeType.includes('mpegurl') ||
    mimeType.includes('dash+xml') ||
    cleanUrlPath.endsWith('.m3u8') ||
    cleanUrlPath.endsWith('.mpd');
  const isDirectMedia =
    ((statusCode >= 200 && statusCode < 300) || statusCode === 206) &&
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
  const requiresAuth = statusCode === 401 || statusCode === 403 || redirectedToLogin;

  let htmlSnippet: string | null = null;
  let manifestSnippet: string | null = null;
  let pageMetadata: ReturnType<typeof extractMinimalHtmlMetadata> | null = null;
  let discoveredMedia: VerifiedMediaCandidate[] = [];

  if ((statusCode >= 200 && statusCode < 300) && (isHtml || isManifest)) {
    const bodyFetch = await safeFetchWithRedirects(finalUrl, { method: 'GET' });
    const text = await readBoundedText(bodyFetch.response, isHtml ? MAX_SOCIAL_HTML_BYTES : MAX_BODY_BYTES);
    if (isHtml && text) {
      htmlSnippet = text.slice(0, MAX_BODY_BYTES);
      pageMetadata = extractMinimalHtmlMetadata(text);
      if (pageMetadata.ogVideo) {
        const verified = await verifyDiscoveredMediaCandidate(pageMetadata.ogVideo, {
          id: 'og-video',
          label: 'Open Graph Video',
          sourceTag: 'Open Graph',
        });
        if (verified) discoveredMedia = [verified];
      }
    } else if (isManifest && text) {
      manifestSnippet = text;
    }
  }

  return {
    ok: true,
    statusCode,
    finalUrl,
    redirected,
    redirectChain,
    mimeType,
    contentLength,
    acceptRanges,
    contentDisposition,
    browserCorsAllowed,
    isDirectMedia,
    isHtml,
    isManifest,
    requiresAuth,
    htmlSnippet,
    manifestSnippet,
    pageMetadata,
    discoveredMedia,
  };
}

async function fetchMetaGraphOEmbed(
  targetUrl: string,
  platform: 'facebook' | 'instagram',
  token: string
) {
  let endpoint = 'https://graph.facebook.com/v22.0/oembed_post';
  if (platform === 'instagram') {
    endpoint = 'https://graph.facebook.com/v22.0/instagram_oembed';
  } else {
    try {
      const u = new URL(targetUrl);
      if (
        u.pathname.includes('/video') ||
        u.pathname.includes('/watch') ||
        u.pathname.includes('/reel') ||
        u.hostname.toLowerCase() === 'fb.watch'
      ) {
        endpoint = 'https://graph.facebook.com/v22.0/oembed_video';
      }
    } catch {
      // Keep default post endpoint
    }
  }

  const graphUrl = new URL(endpoint);
  graphUrl.searchParams.set('url', targetUrl);
  graphUrl.searchParams.set('access_token', token);

  const graphRes = await fetch(graphUrl.toString(), { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!graphRes.ok) return null;
  const json = (await graphRes.json()) as {
    title?: string;
    author_name?: string;
    thumbnail_url?: string;
    width?: number;
    height?: number;
    provider_name?: string;
  };
  return {
    title: json.title || (json.author_name ? `${json.author_name} on ${platform}` : null),
    authorName: json.author_name || null,
    ogImage: json.thumbnail_url || null,
    width: json.width || null,
    height: json.height || null,
  };
}

async function performSocialPageInspection(urlObj: URL, platform: 'facebook' | 'instagram') {
  const token = process.env.META_GRAPH_ACCESS_TOKEN?.trim();
  const urlString = urlObj.toString();

  const { response, finalUrl, redirected, redirectChain } = await safeFetchWithRedirects(urlString, {
    method: 'GET',
    headers: BROWSER_DOCUMENT_HEADERS,
  });

  const statusCode = response.status;
  const mimeType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() || '';
  const contentRangeTotal = parseContentRangeTotal(response.headers.get('content-range'));
  const rawLen = response.headers.get('content-length');
  const parsedLen = rawLen ? Number(rawLen) : null;
  const contentLength =
    contentRangeTotal ??
    (statusCode !== 206 && parsedLen !== null && Number.isFinite(parsedLen) && parsedLen >= 0 ? parsedLen : null);
  const acceptRanges =
    statusCode === 206 || response.headers.get('accept-ranges')?.toLowerCase() === 'bytes';
  const contentDisposition = response.headers.get('content-disposition');
  const browserCorsAllowed = isBrowserCorsPermitted(response.headers);

  const isHtml = mimeType.includes('text/html') || mimeType.includes('application/xhtml');
  const redirectedToLogin = isLoginPathUrl(finalUrl);

  let html = '';
  if (isHtml && statusCode >= 200 && statusCode < 400) {
    html = await readBoundedText(response, MAX_SOCIAL_HTML_BYTES);
  } else {
    await response.body?.cancel().catch(() => {});
  }

  const pageMetadata = html ? extractMinimalHtmlMetadata(html) : null;
  const htmlSnippet = html ? html.slice(0, MAX_BODY_BYTES) : null;

  let discoveredMedia: VerifiedMediaCandidate[] = [];
  if (platform === 'facebook' && html) {
    const rawCandidates = extractFacebookRawCandidates(html, pageMetadata?.ogVideo || null);
    if (rawCandidates.length > 0) {
      const checks = await Promise.all(
        rawCandidates.map(async (cand, idx) => {
          const efg = parseFacebookEfgHint(cand.url);
          const label =
            cand.tier === 'HD'
              ? efg.qualityHint
                ? `${efg.qualityHint} (HD)`
                : 'HD Video'
              : cand.tier === 'SD'
                ? efg.qualityHint
                  ? `${efg.qualityHint} (SD)`
                  : 'SD Video'
                : efg.qualityHint || 'Original Video';
          return verifyDiscoveredMediaCandidate(cand.url, {
            id: `fb-${cand.tier.toLowerCase()}-${idx}`,
            label,
            sourceTag: `Facebook ${cand.tier === 'OG' ? 'Open Graph' : cand.tier}`,
            height: efg.height,
            durationSeconds: efg.durationSeconds,
          });
        })
      );
      discoveredMedia = checks.filter((item): item is VerifiedMediaCandidate => Boolean(item));
      discoveredMedia.sort((a, b) => (b.height || 0) - (a.height || 0) || (b.fileSizeBytes || 0) - (a.fileSizeBytes || 0));
    }
  } else if (platform === 'instagram' && pageMetadata?.ogVideo) {
    const verified = await verifyDiscoveredMediaCandidate(pageMetadata.ogVideo, {
      id: 'ig-og-video',
      label: 'Original Quality',
      sourceTag: 'Instagram Open Graph',
    });
    if (verified) discoveredMedia = [verified];
  }

  let apiSource: string | null = null;
  let enrichedMetadata: Record<string, unknown> | null = pageMetadata ? { ...pageMetadata } : null;
  if (token) {
    const oembedMeta = await fetchMetaGraphOEmbed(finalUrl, platform, token).catch(() => null);
    if (oembedMeta) {
      apiSource = `${platform}-oembed-graph-api`;
      enrichedMetadata = {
        ...(enrichedMetadata || {}),
        ...oembedMeta,
        title: enrichedMetadata?.title || oembedMeta.title,
        ogImage: enrichedMetadata?.ogImage || oembedMeta.ogImage,
      };
    }
  }

  const genericTitles = /^(facebook|watch|instagram|log in or sign up|log into facebook)$/i;
  const hasPublicMeta = Boolean(
    (enrichedMetadata?.title && !genericTitles.test(String(enrichedMetadata.title).trim())) ||
      enrichedMetadata?.ogImage ||
      enrichedMetadata?.authorName ||
      (enrichedMetadata?.ogType && /video|article|instapp/i.test(String(enrichedMetadata.ogType)))
  );

  const unavailableNotice =
    platform === 'facebook' &&
    Boolean(
      html &&
        /this content isn(?:'|&#0?39;|&#x27;)t available right now|this page isn(?:'|&#0?39;|&#x27;)t available|the link you followed may have expired/i.test(
          html
        )
    );

  const loginGateWithoutPublicMedia =
    redirectedToLogin ||
    statusCode === 401 ||
    statusCode === 403 ||
    (!hasPublicMeta &&
      discoveredMedia.length === 0 &&
      Boolean(
        html &&
          (platform === 'instagram'
            ? /accounts\/login|Login • Instagram|Create an account|<title>Instagram<\/title>/i.test(html)
            : /\/login\.php|Log in to Facebook|You must log in to continue|id="login_form"/i.test(html))
      ));

  const requiresAuth =
    redirectedToLogin ||
    statusCode === 401 ||
    statusCode === 403 ||
    (!hasPublicMeta && discoveredMedia.length === 0 && (loginGateWithoutPublicMedia || unavailableNotice));

  return {
    ok: true,
    provider: platform,
    apiSource,
    statusCode,
    finalUrl,
    redirected,
    redirectChain,
    mimeType: mimeType || 'text/html',
    contentLength,
    acceptRanges,
    contentDisposition,
    browserCorsAllowed,
    isDirectMedia: false,
    isHtml,
    isManifest: false,
    requiresAuth,
    unavailableNotice,
    htmlSnippet,
    manifestSnippet: null,
    pageMetadata: enrichedMetadata,
    discoveredMedia,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'nova-analysis-api',
      providers: ['youtube', 'instagram', 'facebook', 'direct'],
    });
  });

  app.get('/api/providers/status', (_req, res) => {
    res.json({
      ok: true,
      backendEnabled: true,
      officialApis: {
        youtubeDataApiConfigured: Boolean(process.env.YOUTUBE_API_KEY?.trim()),
        metaGraphOembedConfigured: Boolean(process.env.META_GRAPH_ACCESS_TOKEN?.trim()),
      },
    });
  });

  app.post('/api/analyze', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ ok: false, errorCode: 'INVALID_URL', errorMessage: 'A valid http/https URL is required.' });
      return;
    }

    let urlObj: URL;
    try {
      urlObj = await assertSafePublicUrl(rawUrl);
    } catch (err) {
      const code = err instanceof Error ? err.message : 'INVALID_URL';
      if (code === 'DNS_NOT_FOUND') {
        res.json({
          ok: false,
          errorCode: 'NETWORK_ERROR',
          errorMessage: 'Unable to reach domain (DNS lookup failed). Check the URL and try again.',
        });
        return;
      }
      res.status(400).json({
        ok: false,
        errorCode: code === 'BLOCKED_HOST' ? 'BLOCKED_PRIVATE_HOST' : 'INVALID_URL',
        errorMessage:
          code === 'BLOCKED_HOST'
            ? 'Private, loopback, and local network addresses cannot be inspected via server analysis.'
            : 'Invalid URL. Only public http:// and https:// URLs are supported.',
      });
      return;
    }

    const host = urlObj.hostname.toLowerCase();

    try {
      if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be' || host === 'youtube-nocookie.com') {
        const result = await analyzeYouTubeServerSide(urlObj);
        res.json(result);
        return;
      }

      if (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am' || host.endsWith('.cdninstagram.com')) {
        if (host.endsWith('.cdninstagram.com')) {
          const result = await performGenericHttpInspection(urlObj.toString());
          res.json({ ...result, provider: 'instagram' });
          return;
        }
        const result = await performSocialPageInspection(urlObj, 'instagram');
        res.json(result);
        return;
      }

      if (host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.watch' || host === 'fb.com' || host.endsWith('.fbcdn.net')) {
        if (host.endsWith('.fbcdn.net')) {
          const result = await performGenericHttpInspection(urlObj.toString());
          res.json({ ...result, provider: 'facebook' });
          return;
        }
        const result = await performSocialPageInspection(urlObj, 'facebook');
        res.json(result);
        return;
      }

      const result = await performGenericHttpInspection(urlObj.toString());
      res.json({ ...result, provider: 'direct' });
    } catch (err) {
      const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
      const code = err instanceof Error && err.message === 'TOO_MANY_REDIRECTS' ? 'TOO_MANY_REDIRECTS' : isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR';
      res.json({
        ok: false,
        errorCode: code,
        errorMessage: isTimeout
          ? 'The remote server took too long to respond during analysis.'
          : err instanceof Error && err.message === 'BLOCKED_HOST'
            ? 'Redirect pointed to a restricted or private network address.'
            : 'Unable to reach the remote host to inspect this URL.',
      });
    }
  });

  app.get('/api/download', async (req, res) => {
    const rawUrl = typeof req.query?.url === 'string' ? req.query.url.trim() : '';
    const requestedName = typeof req.query?.filename === 'string' ? req.query.filename : undefined;
    if (!rawUrl) {
      res.status(400).json({ ok: false, errorCode: 'INVALID_URL', errorMessage: 'A valid http/https URL is required.' });
      return;
    }

    try {
      await assertSafePublicUrl(rawUrl);
    } catch (err) {
      const code = err instanceof Error ? err.message : 'INVALID_URL';
      res.status(400).json({
        ok: false,
        errorCode: code === 'BLOCKED_HOST' ? 'BLOCKED_PRIVATE_HOST' : 'INVALID_URL',
        errorMessage:
          code === 'BLOCKED_HOST'
            ? 'Private, loopback, and local network addresses cannot be downloaded.'
            : 'Invalid URL. Only public http:// and https:// URLs are supported.',
      });
      return;
    }

    const upstreamHeaders: Record<string, string> = {
      'User-Agent': BROWSER_DOCUMENT_HEADERS['User-Agent'],
      Accept: '*/*',
    };
    const rangeHeader = req.get('range');
    if (rangeHeader && /^bytes=\d+-\d*$/i.test(rangeHeader.trim())) {
      upstreamHeaders.Range = rangeHeader.trim();
    }

    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    let clientClosed = false;

    const cleanupReader = () => {
      clientClosed = true;
      if (reader) {
        reader.cancel().catch(() => {});
        reader = null;
      }
    };
    req.on('close', cleanupReader);

    try {
      const { response, finalUrl } = await safeFetchWithRedirects(rawUrl, {
        method: 'GET',
        headers: upstreamHeaders,
      });

      const status = response.status;
      const mimeType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() || '';

      if (status === 401 || status === 403) {
        await response.body?.cancel().catch(() => {});
        res.status(status).json({
          ok: false,
          errorCode: 'AUTHENTICATION_REQUIRED',
          errorMessage: `Authentication or access permission is required (HTTP ${status}).`,
        });
        return;
      }

      if (!response.ok && status !== 206) {
        await response.body?.cancel().catch(() => {});
        res.status(status >= 400 ? status : 502).json({
          ok: false,
          errorCode: 'UPSTREAM_ERROR',
          errorMessage: `Upstream server returned HTTP ${status}.`,
        });
        return;
      }

      if (mimeType.includes('text/html') || mimeType.includes('application/xhtml')) {
        await response.body?.cancel().catch(() => {});
        res.status(415).json({
          ok: false,
          errorCode: 'HTML_RESPONSE',
          errorMessage: 'Upstream returned a webpage instead of a downloadable media file.',
        });
        return;
      }

      const safeName = sanitizeDownloadFilename(requestedName, finalUrl, mimeType);
      const asciiFallback = safeName.replace(/[^\x20-\x7e]/g, '_');

      res.status(status);
      res.setHeader('Content-Type', response.headers.get('content-type') || 'application/octet-stream');
      const contentLength = response.headers.get('content-length');
      if (contentLength) {
        res.setHeader('Content-Length', contentLength);
      }
      const contentRange = response.headers.get('content-range');
      if (contentRange && status === 206) {
        res.setHeader('Content-Range', contentRange);
      }
      const acceptRanges = response.headers.get('accept-ranges');
      if (acceptRanges) {
        res.setHeader('Accept-Ranges', acceptRanges);
      }
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
      );
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (!response.body) {
        res.end();
        return;
      }

      const MAX_PROXY_BYTES = 512 * 1024 * 1024;
      let transferred = 0;
      reader = response.body.getReader();

      while (!clientClosed) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        transferred += value.byteLength;
        if (transferred > MAX_PROXY_BYTES) {
          cleanupReader();
          if (!res.writableEnded) res.destroy();
          return;
        }
        const canContinue = res.write(Buffer.from(value));
        if (!canContinue && !clientClosed) {
          await new Promise<void>((resolve) => {
            res.once('drain', resolve);
            res.once('close', resolve);
          });
        }
      }

      reader = null;
      if (!clientClosed && !res.writableEnded) {
        res.end();
      }
    } catch (err) {
      cleanupReader();
      if (!res.headersSent) {
        const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
        res.status(isTimeout ? 504 : 502).json({
          ok: false,
          errorCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
          errorMessage: isTimeout
            ? 'The upstream media server took too long to respond.'
            : 'Unable to stream media file from upstream server.',
        });
      } else if (!res.writableEnded) {
        res.destroy();
      }
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use(async (req, res, next) => {
      if (req.method !== 'GET' || req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const fs = await import('node:fs/promises');
        let template = await fs.readFile(path.resolve(__dirname, 'index.html'), 'utf-8');
        template = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NOVA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
