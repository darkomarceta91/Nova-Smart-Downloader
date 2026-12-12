import { formatBytes } from './linkAnalyzer.js';

function resolveRelativeUrl(candidate, baseUrl) {
  try {
    return new URL(candidate, baseUrl).toString();
  } catch {
    return candidate;
  }
}

function parseAttributes(attrString) {
  const attrs = {};
  const regex = /([A-Z0-9-]+)=("([^"]*)"|([^,\s]*))/gi;
  let match;
  while ((match = regex.exec(attrString)) !== null) {
    const key = match[1].toUpperCase();
    const value = match[3] !== undefined ? match[3] : match[4] || '';
    attrs[key] = value;
  }
  return attrs;
}

function normalizeResolutionLabel(width, height) {
  const h = Number(height);
  if (!Number.isFinite(h) || h <= 0) return 'Adaptive Stream';
  if (h >= 2160) return '2160p (4K)';
  if (h >= 1440) return '1440p';
  if (h >= 1080) return '1080p';
  if (h >= 720) return '720p';
  if (h >= 480) return '480p';
  if (h >= 360) return '360p';
  return `${h}p`;
}

function formatBitrate(bps) {
  const num = Number(bps);
  if (!Number.isFinite(num) || num <= 0) return null;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)} Mbps`;
  return `${Math.round(num / 1000)} kbps`;
}

export function parseHlsMasterPlaylist(text, baseUrl) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let hasDrmKey = false;
  const videoTracks = [];
  const audioTracks = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (line.startsWith('#EXT-X-KEY:') || line.startsWith('#EXT-X-SESSION-KEY:')) {
      const attrs = parseAttributes(line.slice(line.indexOf(':') + 1));
      if (attrs.METHOD && attrs.METHOD.toUpperCase() !== 'NONE') {
        hasDrmKey = true;
      }
    }

    if (line.startsWith('#EXT-X-MEDIA:')) {
      const attrs = parseAttributes(line.slice('#EXT-X-MEDIA:'.length));
      if (attrs.TYPE?.toUpperCase() === 'AUDIO' && attrs.URI) {
        const label = attrs.NAME || attrs.LANGUAGE || 'Audio Track';
        audioTracks.push({
          id: `hls-audio-${audioTracks.length}`,
          label: `${label}${attrs.LANGUAGE ? ` (${attrs.LANGUAGE})` : ''}`,
          detail: 'HLS Audio Rendition',
          url: resolveRelativeUrl(attrs.URI, baseUrl),
          mimeType: 'audio/mp4',
          formatLabel: 'HLS Audio',
        });
      }
    }

    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      const attrs = parseAttributes(line.slice('#EXT-X-STREAM-INF:'.length));
      const nextLine = lines[i + 1];
      if (!nextLine || nextLine.startsWith('#')) continue;

      const resParts = (attrs.RESOLUTION || '').split('x');
      const width = resParts[0] ? Number(resParts[0]) : null;
      const height = resParts[1] ? Number(resParts[1]) : null;
      const bandwidth = attrs['AVERAGE-BANDWIDTH'] || attrs.BANDWIDTH;
      const bitrateLabel = formatBitrate(bandwidth);
      const resLabel = height ? normalizeResolutionLabel(width, height) : 'HLS Variant';

      videoTracks.push({
        id: `hls-video-${videoTracks.length}`,
        label: resLabel,
        height: height || 0,
        bandwidth: Number(bandwidth) || 0,
        detail: [bitrateLabel, attrs.CODECS].filter(Boolean).join(' · ') || 'HLS Stream',
        url: resolveRelativeUrl(nextLine, baseUrl),
        mimeType: 'application/vnd.apple.mpegurl',
        formatLabel: 'HLS (M3U8)',
      });
    }
  }

  videoTracks.sort((a, b) => (b.height - a.height) || (b.bandwidth - a.bandwidth));

  return {
    isMasterPlaylist: videoTracks.length > 0 || audioTracks.length > 0,
    hasDrmKey,
    videoTracks,
    audioTracks,
  };
}

export function parseDashManifest(xmlText, baseUrl) {
  if (typeof DOMParser === 'undefined') {
    return { hasDrm: false, videoTracks: [], audioTracks: [] };
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(String(xmlText || ''), 'application/xml');
    if (doc.querySelector('parsererror')) {
      return { hasDrm: false, videoTracks: [], audioTracks: [] };
    }

    const hasDrm = doc.getElementsByTagName('ContentProtection').length > 0;
    const adaptationSets = Array.from(doc.getElementsByTagName('AdaptationSet'));
    const videoTracks = [];
    const audioTracks = [];

    adaptationSets.forEach((set) => {
      const setMime = (set.getAttribute('mimeType') || '').toLowerCase();
      const contentType = (set.getAttribute('contentType') || '').toLowerCase();
      const lang = set.getAttribute('lang') || '';
      const reps = Array.from(set.getElementsByTagName('Representation'));

      reps.forEach((rep) => {
        const mime = (rep.getAttribute('mimeType') || setMime).toLowerCase();
        const width = Number(rep.getAttribute('width') || 0);
        const height = Number(rep.getAttribute('height') || 0);
        const bandwidth = Number(rep.getAttribute('bandwidth') || 0);
        const codecs = rep.getAttribute('codecs') || '';
        const sampleRate = rep.getAttribute('audioSamplingRate') || '';
        const baseUrlEl = rep.getElementsByTagName('BaseURL')[0] || set.getElementsByTagName('BaseURL')[0];
        const repUrl = baseUrlEl?.textContent?.trim()
          ? resolveRelativeUrl(baseUrlEl.textContent.trim(), baseUrl)
          : baseUrl;

        const isVideo = contentType === 'video' || mime.startsWith('video/') || height > 0;
        const isAudio = contentType === 'audio' || mime.startsWith('audio/');

        if (isVideo) {
          const bitrateLabel = formatBitrate(bandwidth);
          videoTracks.push({
            id: `dash-v-${videoTracks.length}`,
            label: normalizeResolutionLabel(width, height),
            height,
            bandwidth,
            detail: [bitrateLabel, codecs, mime].filter(Boolean).join(' · '),
            url: repUrl,
            mimeType: mime || 'video/mp4',
            formatLabel: mime.includes('webm') ? 'WebM (DASH)' : 'MP4 (DASH)',
          });
        } else if (isAudio) {
          const bitrateLabel = formatBitrate(bandwidth);
          const rateLabel = sampleRate ? `${Math.round(Number(sampleRate) / 1000)} kHz` : null;
          audioTracks.push({
            id: `dash-a-${audioTracks.length}`,
            label: `Audio${lang ? ` (${lang.toUpperCase()})` : ''}`,
            bandwidth,
            detail: [bitrateLabel, rateLabel, codecs, mime].filter(Boolean).join(' · '),
            url: repUrl,
            mimeType: mime || 'audio/mp4',
            formatLabel: mime.includes('webm') ? 'WebM Audio' : 'M4A Audio',
          });
        }
      });
    });

    videoTracks.sort((a, b) => (b.height - a.height) || (b.bandwidth - a.bandwidth));
    audioTracks.sort((a, b) => b.bandwidth - a.bandwidth);

    return {
      hasDrm,
      videoTracks,
      audioTracks,
      approxSizeNote: formatBytes(0),
    };
  } catch {
    return { hasDrm: false, videoTracks: [], audioTracks: [] };
  }
}
