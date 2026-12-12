import { extractPublicWebpageMedia } from '../htmlMetadataExtractor.js';
import { parseDashManifest, parseHlsMasterPlaylist } from '../manifestParser.js';
import { inspectUrlViaBackend } from '../backendConfig.js';
import {
  BaseMediaProvider,
  CAPABILITY_STATUS,
  EXTENSION_CATALOG,
  MIME_CATALOG,
  coerceUrl,
  fetchBoundedTextBrowser,
  formatBytes,
  inferExtension,
  inferFilenameFromUrl,
  inspectUrlWithNativeOrBackendOrBrowser,
  parseContentDispositionFilename,
} from './baseProvider.js';

export async function inspectManifestContent(urlString, kind, baseMetadata, preloadedText = null) {
  const text = preloadedText || (await fetchBoundedTextBrowser(urlString, 512 * 1024));
  if (!text) return null;

  if (kind === 'hls') {
    const parsed = parseHlsMasterPlaylist(text, urlString);
    if (parsed.hasDrmKey) {
      return {
        ...baseMetadata,
        status: 'server_error',
        capabilityStatus: CAPABILITY_STATUS.UNSUPPORTED_SOURCE,
        statusTitle: CAPABILITY_STATUS.UNSUPPORTED_SOURCE,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: 'DRM_PROTECTED',
          reason: 'This HLS stream uses DRM or encrypted key protection.',
        },
        message: 'This HLS stream uses DRM or encrypted key protection. NOVA does not bypass DRM or encryption.',
      };
    }

    const formats = [];
    if (parsed.videoTracks.length > 0) {
      formats.push({ id: 'hls-video', label: 'HLS Video', detail: `${parsed.videoTracks.length} stream variants` });
    }
    if (parsed.audioTracks.length > 0) {
      formats.push({ id: 'hls-audio', label: 'HLS Audio', detail: `${parsed.audioTracks.length} audio tracks` });
    }

    const qualities = [
      ...parsed.videoTracks.map((t) => ({
        id: t.id,
        label: t.label,
        detail: t.detail,
        downloadUrl: t.url,
        mimeType: t.mimeType,
        formatLabel: t.formatLabel,
      })),
      ...parsed.audioTracks.map((a) => ({
        id: a.id,
        label: a.label,
        detail: a.detail,
        downloadUrl: a.url,
        mimeType: a.mimeType,
        formatLabel: a.formatLabel,
      })),
    ];

    if (qualities.length === 0) {
      return {
        ...baseMetadata,
        status: 'verified',
        capabilityStatus: CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
        statusTitle: 'HLS Playlist Detected (Requires Native Media3)',
        formats: [{ id: 'hls-media', label: 'M3U8', detail: 'Single HLS media playlist' }],
        qualities: [{ id: 'original', label: 'Original Playlist', detail: 'Requires Media3 native downloader for segment muxing' }],
        canDownloadDirectly: false,
        failureReason: null,
        message: 'HLS media playlist detected. Native Android Media3 DownloadManager is required to download and mux segmented HLS streams.',
      };
    }

    return {
      ...baseMetadata,
      status: 'verified',
      capabilityStatus: CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
      statusTitle: 'HLS Master Playlist Verified (Requires Native Media3)',
      formats,
      qualities,
      canDownloadDirectly: false,
      failureReason: null,
      message: `Verified HLS master playlist with ${parsed.videoTracks.length} video quality options and ${parsed.audioTracks.length} audio tracks. Segment download requires the Android Media3 plugin.`,
    };
  }

  if (kind === 'dash') {
    const parsed = parseDashManifest(text, urlString);
    if (parsed.hasDrm) {
      return {
        ...baseMetadata,
        status: 'server_error',
        capabilityStatus: CAPABILITY_STATUS.UNSUPPORTED_SOURCE,
        statusTitle: CAPABILITY_STATUS.UNSUPPORTED_SOURCE,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: 'DRM_PROTECTED',
          reason: 'This MPEG-DASH manifest advertises DRM ContentProtection.',
        },
        message: 'This MPEG-DASH manifest advertises DRM ContentProtection. NOVA does not bypass DRM.',
      };
    }

    const formats = [];
    if (parsed.videoTracks.length > 0) {
      formats.push({ id: 'dash-video', label: 'DASH Video', detail: `${parsed.videoTracks.length} representations` });
    }
    if (parsed.audioTracks.length > 0) {
      formats.push({ id: 'dash-audio', label: 'DASH Audio', detail: `${parsed.audioTracks.length} audio tracks` });
    }

    const qualities = [
      ...parsed.videoTracks.map((t) => ({
        id: t.id,
        label: t.label,
        detail: t.detail,
        downloadUrl: t.url,
        mimeType: t.mimeType,
        formatLabel: t.formatLabel,
      })),
      ...parsed.audioTracks.map((a) => ({
        id: a.id,
        label: a.label,
        detail: a.detail,
        downloadUrl: a.url,
        mimeType: a.mimeType,
        formatLabel: a.formatLabel,
      })),
    ];

    return {
      ...baseMetadata,
      status: 'verified',
      capabilityStatus: CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
      statusTitle: 'MPEG-DASH Manifest Verified (Requires Native Media3)',
      formats,
      qualities,
      canDownloadDirectly: false,
      failureReason: null,
      message: `Verified MPEG-DASH manifest with ${parsed.videoTracks.length} video representations and ${parsed.audioTracks.length} audio tracks. Adaptive download requires the Android Media3 plugin.`,
    };
  }

  return null;
}

export async function inspectPublicHtmlContent(
  pageUrl,
  domain,
  baseName,
  preloadedHtml = null,
  sourceLabel = 'Webpage Metadata Inspector'
) {
  let html = preloadedHtml || (await fetchBoundedTextBrowser(pageUrl, 512 * 1024));
  let backendPageMetadata = null;

  if (!html) {
    const backendCheck = await inspectUrlViaBackend(pageUrl);
    if (backendCheck.available && backendCheck.result?.ok) {
      html = backendCheck.result.htmlSnippet || null;
      backendPageMetadata = backendCheck.result.pageMetadata || null;
    }
  }

  if (!html && !backendPageMetadata) return null;

  const { title, candidates } = html
    ? extractPublicWebpageMedia(html, pageUrl)
    : { title: backendPageMetadata?.title || null, candidates: [] };

  // Fallback for non-DOM environments (or if server extracted ogVideo/ogAudio directly)
  if (candidates.length === 0 && backendPageMetadata?.ogVideo) {
    candidates.push({
      url: backendPageMetadata.ogVideo,
      sourceTag: 'Open Graph Video',
      mimeType: backendPageMetadata.ogVideoType || null,
      width: null,
      height: null,
      title: backendPageMetadata.title || title,
    });
  }

  if (candidates.length === 0) {
    return {
      hasMedia: false,
      title: title || backendPageMetadata?.title || null,
      pageMetadata: backendPageMetadata,
    };
  }

  const qualities = candidates.map((cand, idx) => {
    const candExt = inferExtension(inferFilenameFromUrl(new URL(cand.url)));
    const resLabel = cand.height ? `${cand.height}p` : candExt ? candExt.toUpperCase() : 'Media Reference';
    const detailParts = [cand.sourceTag, cand.mimeType].filter(Boolean);
    return {
      id: `html-cand-${idx}`,
      label: resLabel,
      detail: detailParts.join(' · '),
      downloadUrl: cand.url,
      mimeType: cand.mimeType || EXTENSION_CATALOG[candExt]?.mime || 'video/mp4',
      formatLabel: (candExt || 'media').toUpperCase(),
    };
  });

  const first = candidates[0];
  const firstExt = inferExtension(inferFilenameFromUrl(new URL(first.url)));
  const isDirectVideo = firstExt !== 'm3u8' && firstExt !== 'mpd';

  return {
    hasMedia: true,
    result: {
      status: 'verified',
      capabilityStatus: CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
      statusTitle: CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
      providerId: 'direct-http-media',
      providerName: sourceLabel,
      sourceUrl: pageUrl,
      finalUrl: first.url,
      redirected: first.url !== pageUrl,
      domain,
      fileName:
        (title || baseName || 'webpage_media').replace(/[\\/:*?"<>|]/g, '_') +
        (firstExt ? `.${firstExt}` : ''),
      extension: firstExt,
      mimeType: first.mimeType || EXTENSION_CATALOG[firstExt]?.mime || 'video/mp4',
      detectedFileType: `Public Webpage Media (${candidates.length} exposed source${candidates.length > 1 ? 's' : ''})`,
      category: EXTENSION_CATALOG[firstExt]?.category || 'Videos',
      fileSizeBytes: null,
      fileSizeLabel: 'Size varies by selected source',
      supportsResume: false,
      formats: [
        {
          id: 'webpage-media',
          label: firstExt ? firstExt.toUpperCase() : 'MEDIA',
          detail: `${candidates.length} publicly exposed reference(s)`,
        },
      ],
      qualities,
      canDownloadDirectly: isDirectVideo,
      failureReason: null,
      message: `Extracted ${candidates.length} publicly exposed media reference(s) from webpage metadata (Open Graph / JSON-LD / HTML tags).`,
    },
  };
}

export class DirectMediaProvider extends BaseMediaProvider {
  constructor() {
    super({
      id: 'direct-http-media',
      name: 'Direct Media URL Inspector',
    });
  }

  canHandle(url) {
    try {
      coerceUrl(url);
      return true;
    } catch {
      return false;
    }
  }

  async inspect(url) {
    const urlObj = coerceUrl(url);
    const domain = urlObj.hostname.replace(/^www\./i, '');
    const pathFilename = inferFilenameFromUrl(urlObj);
    const ext = inferExtension(pathFilename);
    const catalogMatch = ext ? EXTENSION_CATALOG[ext] || null : null;

    const probe = await inspectUrlWithNativeOrBackendOrBrowser(urlObj.toString());

    if (!probe.ok) {
      if (probe.errorCode === 'BROWSER_ORIGIN_RESTRICTED') {
        const looksLikeDirectFile = Boolean(catalogMatch && ext !== 'm3u8' && ext !== 'mpd');
        return this._record({
          status: 'unverified_cors',
          capabilityStatus: looksLikeDirectFile
            ? CAPABILITY_STATUS.NETWORK_ERROR
            : CAPABILITY_STATUS.UNSUPPORTED_SOURCE,
          statusTitle: looksLikeDirectFile
            ? 'Direct Header Inspection Blocked by Browser Policy'
            : 'Webpage Inspection Requires Backend or Native Bridge',
          providerId: this.id,
          providerName: this.name,
          sourceUrl: urlObj.toString(),
          finalUrl: urlObj.toString(),
          redirected: false,
          domain,
          fileName: pathFilename,
          extension: ext,
          mimeType: catalogMatch?.mime || null,
          detectedFileType: catalogMatch
            ? `${catalogMatch.label} (inferred from URL path)`
            : 'Unverified webpage or endpoint',
          category: catalogMatch?.category || 'Documents',
          fileSizeBytes: null,
          fileSizeLabel: 'Unavailable in web browser',
          supportsResume: false,
          formats: catalogMatch
            ? [
                {
                  id: ext,
                  label: ext.toUpperCase(),
                  detail: 'Inferred from URL extension (unverified)',
                },
              ]
            : [],
          qualities: catalogMatch
            ? [
                {
                  id: 'original',
                  label: 'Original Quality (Unverified)',
                  detail: 'Exact headers & file size require Android OkHttp or server inspection',
                },
              ]
            : [],
          canDownloadDirectly: false,
          failureReason: {
            code: 'BROWSER_ORIGIN_RESTRICTED',
            reason: `The ${domain} origin does not permit cross-origin browser header inspection.`,
          },
          message: looksLikeDirectFile
            ? `This ${domain} server does not expose cross-origin headers to web browsers. You can still queue it for the Android native OkHttp downloader, or configure the NOVA backend analysis API.`
            : `This ${domain} website does not allow cross-origin browser requests in web preview. Use the NOVA server backend or the Android native OkHttp bridge to inspect headers and public metadata.`,
        });
      }

      return this._record({
        status: 'server_error',
        capabilityStatus: CAPABILITY_STATUS.NETWORK_ERROR,
        statusTitle: CAPABILITY_STATUS.NETWORK_ERROR,
        providerId: this.id,
        providerName: this.name,
        sourceUrl: urlObj.toString(),
        finalUrl: urlObj.toString(),
        redirected: false,
        domain,
        fileName: pathFilename,
        extension: ext,
        mimeType: null,
        detectedFileType: catalogMatch ? `${catalogMatch.label} (unverified)` : 'Unavailable',
        category: catalogMatch?.category || 'Documents',
        fileSizeBytes: null,
        fileSizeLabel: 'Unavailable',
        supportsResume: false,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: probe.errorCode || 'NETWORK_ERROR',
          reason: probe.errorMessage,
        },
        message: probe.errorMessage,
      });
    }

    if (probe.requiresAuth || probe.statusCode === 401 || probe.statusCode === 403) {
      return this._record({
        status: 'server_error',
        capabilityStatus: CAPABILITY_STATUS.AUTHENTICATION_REQUIRED,
        statusTitle: CAPABILITY_STATUS.AUTHENTICATION_REQUIRED,
        providerId: this.id,
        providerName: this.name,
        sourceUrl: urlObj.toString(),
        finalUrl: probe.finalUrl,
        redirected: probe.redirected,
        domain,
        fileName: pathFilename,
        extension: ext,
        mimeType: null,
        detectedFileType: catalogMatch ? `${catalogMatch.label} (access restricted)` : 'Restricted',
        category: catalogMatch?.category || 'Documents',
        fileSizeBytes: null,
        fileSizeLabel: 'Unavailable',
        supportsResume: false,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: `HTTP_${probe.statusCode}`,
          reason: `Authentication or access permission is required (HTTP ${probe.statusCode}).`,
        },
        message: `Authentication or access permission is required (HTTP ${probe.statusCode}). NOVA respects access controls and does not bypass restricted resources.`,
      });
    }

    if (probe.statusCode < 200 || (probe.statusCode >= 300 && probe.statusCode !== 206)) {
      const isNotFound = probe.statusCode === 404 || probe.statusCode === 410;
      const capStatus = isNotFound
        ? CAPABILITY_STATUS.UNSUPPORTED_SOURCE
        : CAPABILITY_STATUS.NETWORK_ERROR;
      return this._record({
        status: 'server_error',
        capabilityStatus: capStatus,
        statusTitle: `${capStatus} (HTTP ${probe.statusCode})`,
        providerId: this.id,
        providerName: this.name,
        sourceUrl: urlObj.toString(),
        finalUrl: probe.finalUrl,
        redirected: probe.redirected,
        domain,
        fileName: pathFilename,
        extension: ext,
        mimeType: null,
        detectedFileType: catalogMatch ? `${catalogMatch.label} (unverified)` : 'Unavailable',
        category: catalogMatch?.category || 'Documents',
        fileSizeBytes: null,
        fileSizeLabel: 'Unavailable',
        supportsResume: false,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: `HTTP_${probe.statusCode}`,
          reason: `Server returned HTTP ${probe.statusCode}.`,
        },
        message: `Server returned HTTP ${probe.statusCode}. The resource may be unavailable or removed.`,
      });
    }

    const dispositionName = parseContentDispositionFilename(probe.contentDisposition);
    const finalUrlName = (() => {
      try {
        return inferFilenameFromUrl(new URL(probe.finalUrl));
      } catch {
        return pathFilename;
      }
    })();
    const resolvedName = dispositionName || finalUrlName || pathFilename;
    const resolvedExt = inferExtension(resolvedName) || MIME_CATALOG[probe.mimeType]?.ext || ext;
    const resolvedCatalog =
      (resolvedExt ? EXTENSION_CATALOG[resolvedExt] : null) || MIME_CATALOG[probe.mimeType] || null;

    if (probe.isHtml) {
      if (probe.discoveredMedia?.length > 0) {
        const primary = probe.discoveredMedia[0];
        const primaryExt = MIME_CATALOG[primary.mimeType]?.ext || 'mp4';
        const canDownloadDirectly = probe.source === 'native' || Boolean(primary.browserCorsAllowed);
        return this._record({
          status: canDownloadDirectly ? 'verified' : 'unverified_cors',
          capabilityStatus: CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
          statusTitle: canDownloadDirectly
            ? CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE
            : 'Public Webpage Media Verified (Requires Native Engine)',
          providerId: this.id,
          providerName: 'Webpage Public Media Inspector',
          sourceUrl: urlObj.toString(),
          finalUrl: primary.downloadUrl,
          redirected: primary.downloadUrl !== urlObj.toString(),
          domain,
          fileName:
            (probe.pageMetadata?.title || resolvedName || 'webpage_media').replace(/[\\/:*?"<>|]/g, '_') +
            (primaryExt ? `.${primaryExt}` : ''),
          extension: primaryExt,
          mimeType: primary.mimeType,
          detectedFileType: `Public Webpage Media (${probe.discoveredMedia.length} verified source)`,
          category: EXTENSION_CATALOG[primaryExt]?.category || 'Videos',
          fileSizeBytes: primary.fileSizeBytes ?? null,
          fileSizeLabel: primary.fileSizeBytes ? formatBytes(primary.fileSizeBytes) : 'Unknown',
          supportsResume: Boolean(primary.acceptRanges),
          formats: [{ id: primary.formatLabel.toLowerCase(), label: primary.formatLabel, detail: primary.mimeType }],
          qualities: probe.discoveredMedia.map((item) => ({
            id: item.id,
            label: item.label,
            detail: item.detail,
            downloadUrl: item.downloadUrl,
            mimeType: item.mimeType,
            formatLabel: item.formatLabel,
            fileSizeBytes: item.fileSizeBytes ?? null,
            fileSizeLabel: item.fileSizeBytes ? formatBytes(item.fileSizeBytes) : 'Unknown',
            supportsResume: Boolean(item.acceptRanges),
            canDownloadDirectly: probe.source === 'native' || Boolean(item.browserCorsAllowed),
          })),
          metadata: probe.pageMetadata || null,
          canDownloadDirectly,
          failureReason: null,
          message: 'Verified publicly exposed media stream from webpage metadata.',
        });
      }

      const htmlCheck = await inspectPublicHtmlContent(
        probe.finalUrl,
        domain,
        resolvedName,
        probe.htmlSnippet
      );
      if (htmlCheck?.hasMedia) {
        return this._record(htmlCheck.result);
      }

      const publicTitle = htmlCheck?.title || probe.pageMetadata?.title;
      return this._record({
        status: 'provider_required',
        capabilityStatus: CAPABILITY_STATUS.PUBLIC_METADATA_ONLY,
        statusTitle: CAPABILITY_STATUS.PUBLIC_METADATA_ONLY,
        providerId: this.id,
        providerName: this.name,
        sourceUrl: urlObj.toString(),
        finalUrl: probe.finalUrl,
        redirected: probe.redirected,
        domain,
        fileName: publicTitle || resolvedName,
        extension: resolvedExt,
        mimeType: probe.mimeType,
        detectedFileType: 'Webpage (HTML)',
        category: 'Documents',
        fileSizeBytes: probe.contentLength,
        fileSizeLabel: probe.contentLength ? formatBytes(probe.contentLength) : 'Unknown',
        supportsResume: probe.acceptRanges,
        formats: [],
        qualities: [],
        metadata: probe.pageMetadata
          ? {
              title: publicTitle || null,
              thumbnailUrl: probe.pageMetadata.ogImage || null,
              description: probe.pageMetadata.description || null,
            }
          : null,
        canDownloadDirectly: false,
        failureReason: {
          code: 'HTML_WITHOUT_DIRECT_MEDIA',
          reason: `The HTML webpage on ${domain} exposes public metadata only and no direct downloadable media streams.`,
        },
        message: `This URL points to an HTML webpage on ${domain} and exposes no direct media files or public Open Graph/JSON-LD streams.`,
      });
    }

    const isHls =
      resolvedExt === 'm3u8' ||
      probe.mimeType.includes('mpegurl') ||
      probe.mimeType === 'audio/mpegurl';
    const isDash = resolvedExt === 'mpd' || probe.mimeType.includes('dash+xml');

    if (isHls || isDash) {
      const manifestBase = {
        providerId: 'adaptive-manifest-inspector',
        providerName: 'Adaptive Manifest Parser',
        sourceUrl: urlObj.toString(),
        finalUrl: probe.finalUrl,
        redirected: probe.redirected,
        domain,
        fileName: resolvedName,
        extension: isHls ? 'm3u8' : 'mpd',
        mimeType: probe.mimeType || (isHls ? 'application/vnd.apple.mpegurl' : 'application/dash+xml'),
        detectedFileType: isHls ? 'HLS Streaming Manifest' : 'MPEG-DASH Manifest',
        category: 'Videos',
        fileSizeBytes: null,
        fileSizeLabel: 'Adaptive stream (size varies by bitrate)',
        supportsResume: false,
      };
      const manifestResult = await inspectManifestContent(
        probe.finalUrl,
        isHls ? 'hls' : 'dash',
        manifestBase,
        probe.manifestSnippet
      );
      if (manifestResult) return this._record(manifestResult);
    }

    const isKnownDirectMime =
      probe.isDirectMedia ||
      Boolean(resolvedCatalog && probe.mimeType && !probe.mimeType.includes('text/'));

    if (!isKnownDirectMime && probe.mimeType) {
      return this._record({
        status: 'provider_required',
        capabilityStatus: CAPABILITY_STATUS.UNSUPPORTED_SOURCE,
        statusTitle: CAPABILITY_STATUS.UNSUPPORTED_SOURCE,
        providerId: this.id,
        providerName: this.name,
        sourceUrl: urlObj.toString(),
        finalUrl: probe.finalUrl,
        redirected: probe.redirected,
        domain,
        fileName: resolvedName,
        extension: resolvedExt,
        mimeType: probe.mimeType,
        detectedFileType: `Unsupported MIME (${probe.mimeType})`,
        category: 'Documents',
        fileSizeBytes: probe.contentLength,
        fileSizeLabel: probe.contentLength ? formatBytes(probe.contentLength) : 'Unknown',
        supportsResume: probe.acceptRanges,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: 'UNSUPPORTED_MIME',
          reason: `Server responded with ${probe.mimeType}, which is not a supported direct media format.`,
        },
        message: `Server returned MIME type "${probe.mimeType}", which is not a supported direct media or archive format.`,
      });
    }

    const formatLabel =
      resolvedCatalog?.label || (probe.mimeType ? probe.mimeType.toUpperCase() : 'Direct Binary Resource');
    const formatToken = resolvedExt ? resolvedExt.toUpperCase() : probe.mimeType || 'Original';
    const finalNameWithExt =
      resolvedExt && !resolvedName.toLowerCase().endsWith(`.${resolvedExt}`)
        ? `${resolvedName}.${resolvedExt}`
        : resolvedName;

    // If metadata was verified via server backend while browser CORS blocked direct client fetch,
    // keep the capabilities honest unless backend observed Access-Control-Allow-Origin: *
    const canDownloadDirectly = probe.source !== 'backend' || Boolean(probe.browserCorsAllowed);
    const verifiedViaServerOnly = !canDownloadDirectly;

    return this._record({
      status: verifiedViaServerOnly ? 'unverified_cors' : 'verified',
      capabilityStatus: CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
      statusTitle:
        probe.source === 'native'
          ? 'Direct Download Available (Android OkHttp)'
          : verifiedViaServerOnly
            ? 'Direct Download Available (Requires Native Engine in Browser)'
            : CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
      providerId: this.id,
      providerName:
        probe.source === 'native'
          ? 'Native OkHttp Inspector'
          : verifiedViaServerOnly
            ? 'NOVA Backend Header Inspector'
            : this.name,
      sourceUrl: urlObj.toString(),
      finalUrl: probe.finalUrl,
      redirected: probe.redirected,
      domain,
      fileName: finalNameWithExt,
      extension: resolvedExt,
      mimeType: probe.mimeType || resolvedCatalog?.mime || 'application/octet-stream',
      detectedFileType: formatLabel,
      category: resolvedCatalog?.category || 'Documents',
      fileSizeBytes: probe.contentLength,
      fileSizeLabel: probe.contentLength ? formatBytes(probe.contentLength) : 'Unknown (no Content-Length)',
      supportsResume: probe.acceptRanges,
      formats: [
        {
          id: 'original',
          label: formatToken,
          detail: probe.mimeType || 'Server response',
        },
      ],
      qualities: [
        {
          id: 'original',
          label: 'Original Quality',
          detail: probe.contentLength ? formatBytes(probe.contentLength) : 'Direct server stream',
          downloadUrl: probe.finalUrl,
          mimeType: probe.mimeType || resolvedCatalog?.mime || 'application/octet-stream',
          formatLabel: formatToken,
          fileSizeBytes: probe.contentLength,
          fileSizeLabel: probe.contentLength ? formatBytes(probe.contentLength) : 'Unknown',
          supportsResume: probe.acceptRanges,
          canDownloadDirectly,
        },
      ],
      canDownloadDirectly,
      failureReason: null,
      message: verifiedViaServerOnly
        ? 'Verified direct media headers on the server, but the remote origin restricts cross-origin browser downloads. Use the Android native downloader to transfer this file.'
        : probe.redirected
          ? 'Verified direct downloadable resource (redirect resolved).'
          : 'Verified direct downloadable resource.',
    });
  }
}
