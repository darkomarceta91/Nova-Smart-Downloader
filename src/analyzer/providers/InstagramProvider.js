import { inspectPublicHtmlContent } from './DirectMediaProvider.js';
import {
  BaseMediaProvider,
  CAPABILITY_STATUS,
  EXTENSION_CATALOG,
  MIME_CATALOG,
  coerceUrl,
  formatBytes,
  inferExtension,
  inferFilenameFromUrl,
  inspectUrlWithNativeOrBackendOrBrowser,
  sanitizeMediaFileName,
} from './baseProvider.js';

function isInstagramHost(hostname) {
  const host = hostname.toLowerCase();
  return (
    host === 'instagram.com' ||
    host.endsWith('.instagram.com') ||
    host === 'instagr.am' ||
    host.endsWith('.cdninstagram.com')
  );
}

function classifyInstagramUrl(urlObj) {
  const host = urlObj.hostname.toLowerCase();
  const path = urlObj.pathname.toLowerCase();
  const segs = urlObj.pathname.split('/').filter(Boolean);
  if (host.endsWith('cdninstagram.com')) {
    return { kind: 'cdn', label: 'Instagram CDN Media', baseName: 'instagram_cdn_media' };
  }
  if (/^\/reels?\//.test(path)) {
    return { kind: 'reel', label: 'Instagram Reel', baseName: `instagram_reel_${segs[1] || 'reel'}` };
  }
  if (/^\/p\//.test(path)) {
    return { kind: 'post', label: 'Instagram Post', baseName: `instagram_post_${segs[1] || 'post'}` };
  }
  if (/^\/tv\//.test(path)) {
    return { kind: 'tv', label: 'Instagram Video', baseName: `instagram_tv_${segs[1] || 'video'}` };
  }
  if (/^\/share\//.test(path)) {
    return { kind: 'share', label: 'Instagram Share Link', baseName: `instagram_share_${segs[1] || 'share'}` };
  }
  return { kind: 'page', label: 'Instagram Page', baseName: `instagram_${segs[0] || 'media'}` };
}

function isInstagramPageUrl(candidateUrl, pageUrl, sourceUrl) {
  if (!candidateUrl) return true;
  if (candidateUrl === pageUrl || candidateUrl === sourceUrl) return true;
  try {
    const parsed = new URL(candidateUrl);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (
      (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') &&
      !path.endsWith('.mp4') &&
      !path.endsWith('.jpg') &&
      !path.endsWith('.m3u8')
    ) {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

export class InstagramProvider extends BaseMediaProvider {
  constructor() {
    super({
      id: 'instagram-inspector',
      name: 'Instagram Public & CDN Inspector',
    });
  }

  canHandle(url) {
    try {
      const urlObj = coerceUrl(url);
      return isInstagramHost(urlObj.hostname);
    } catch {
      return false;
    }
  }

  async inspect(url) {
    const urlObj = coerceUrl(url);
    const domain = urlObj.hostname.replace(/^www\./i, '');
    const path = urlObj.pathname.toLowerCase();
    const pathFilename = inferFilenameFromUrl(urlObj);
    const ext = inferExtension(pathFilename);
    const isCdnHost = domain.endsWith('cdninstagram.com');
    const urlClass = classifyInstagramUrl(urlObj);

    // Stories, DMs, and account endpoints always require authentication
    if (/^\/(stories|direct|accounts)\b/.test(path)) {
      return this._record({
        status: 'server_error',
        capabilityStatus: CAPABILITY_STATUS.AUTHENTICATION_REQUIRED,
        statusTitle: CAPABILITY_STATUS.AUTHENTICATION_REQUIRED,
        providerId: this.id,
        providerName: this.name,
        sourceUrl: urlObj.toString(),
        finalUrl: urlObj.toString(),
        redirected: false,
        domain,
        fileName: urlClass.baseName,
        extension: ext,
        mimeType: null,
        detectedFileType: 'Authenticated Instagram Endpoint',
        category: 'Videos',
        fileSizeBytes: null,
        fileSizeLabel: 'Unavailable',
        supportsResume: false,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: 'INSTAGRAM_AUTH_REQUIRED',
          reason: 'Instagram stories, direct messages, and account endpoints require authentication.',
        },
        message: 'Instagram stories, direct messages, and account pages require authentication and are not publicly accessible. NOVA does not bypass login or access controls.',
      });
    }

    const probe = await inspectUrlWithNativeOrBackendOrBrowser(urlObj.toString(), {
      preferBackend: !isCdnHost,
    });

    if (!probe.ok) {
      if (probe.errorCode === 'BROWSER_ORIGIN_RESTRICTED') {
        return this._record({
          status: isCdnHost ? 'unverified_cors' : 'provider_required',
          capabilityStatus: CAPABILITY_STATUS.AUTHENTICATION_REQUIRED,
          statusTitle: isCdnHost
            ? 'Instagram CDN Verification Requires Native Bridge'
            : CAPABILITY_STATUS.AUTHENTICATION_REQUIRED,
          providerId: this.id,
          providerName: this.name,
          sourceUrl: urlObj.toString(),
          finalUrl: urlObj.toString(),
          redirected: false,
          domain,
          fileName: urlClass.baseName,
          extension: ext,
          mimeType: isCdnHost ? EXTENSION_CATALOG[ext]?.mime || null : 'text/html',
          detectedFileType: isCdnHost
            ? EXTENSION_CATALOG[ext]
              ? `${EXTENSION_CATALOG[ext].label} (Instagram CDN)`
              : 'Instagram CDN Resource'
            : urlClass.label,
          category: isCdnHost ? EXTENSION_CATALOG[ext]?.category || 'Videos' : 'Videos',
          fileSizeBytes: null,
          fileSizeLabel: 'Unavailable in web browser',
          supportsResume: false,
          formats: [],
          qualities: [],
          canDownloadDirectly: false,
          failureReason: {
            code: 'INSTAGRAM_CORS_OR_AUTH_RESTRICTED',
            reason: isCdnHost
              ? 'Instagram CDN URL requires native OkHttp or backend verification.'
              : 'Instagram restricts unauthenticated browser inspection.',
          },
          message: isCdnHost
            ? 'Instagram CDN links cannot be probed directly from a web browser due to cross-origin restrictions, and CDN signatures may expire or require authentication. Use the Android native OkHttp bridge or NOVA backend to verify accessibility.'
            : 'Instagram restricts unauthenticated cross-origin browser inspection. Configure Meta oEmbed on the NOVA backend or inspect on Android where permitted public metadata is checked without bypassing login.',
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
        fileName: urlClass.baseName,
        extension: ext,
        mimeType: null,
        detectedFileType: 'Unavailable',
        category: 'Videos',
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

    if (probe.requiresAuth || probe.statusCode === 401 || probe.statusCode === 403 || probe.statusCode === 429) {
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
        fileName: urlClass.baseName,
        extension: ext,
        mimeType: probe.mimeType || null,
        detectedFileType: 'Restricted Instagram Resource',
        category: 'Videos',
        fileSizeBytes: null,
        fileSizeLabel: 'Unavailable',
        supportsResume: false,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: `HTTP_${probe.statusCode}`,
          reason:
            probe.statusCode === 429
              ? 'Instagram rate-limited unauthenticated requests (HTTP 429).'
              : 'Instagram resource requires authentication or Meta oEmbed authorization.',
        },
        message:
          probe.statusCode === 429
            ? 'Instagram rate-limited unauthenticated requests (HTTP 429). NOVA does not bypass platform rate limits or anti-bot controls.'
            : 'Instagram requires authentication for this link (or Meta Graph oEmbed token on the backend for public metadata). NOVA does not bypass login walls or private accounts.',
      });
    }

    if (probe.statusCode < 200 || (probe.statusCode >= 300 && probe.statusCode !== 206)) {
      const capStatus =
        probe.statusCode === 404 || probe.statusCode === 410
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
        fileName: urlClass.baseName,
        extension: ext,
        mimeType: probe.mimeType || null,
        detectedFileType: 'Unavailable',
        category: 'Videos',
        fileSizeBytes: null,
        fileSizeLabel: 'Unavailable',
        supportsResume: false,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: `HTTP_${probe.statusCode}`,
          reason: `Instagram returned HTTP ${probe.statusCode}.`,
        },
        message: `Instagram returned HTTP ${probe.statusCode}. The post or media URL may have been removed or expired.`,
      });
    }

    // Genuine direct CDN media URL
    if (probe.isDirectMedia) {
      const resolvedExt = MIME_CATALOG[probe.mimeType]?.ext || ext;
      const catalog = (resolvedExt ? EXTENSION_CATALOG[resolvedExt] : null) || MIME_CATALOG[probe.mimeType];
      const formatToken = (resolvedExt || probe.mimeType || 'MEDIA').toUpperCase();
      const canDownloadDirectly = probe.source !== 'backend' || Boolean(probe.browserCorsAllowed);

      return this._record({
        status: canDownloadDirectly ? 'verified' : 'unverified_cors',
        capabilityStatus: CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
        statusTitle: canDownloadDirectly
          ? CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE
          : 'Direct Download Available (Requires Native Engine in Browser)',
        providerId: this.id,
        providerName: this.name,
        sourceUrl: urlObj.toString(),
        finalUrl: probe.finalUrl,
        redirected: probe.redirected,
        domain,
        fileName: sanitizeMediaFileName(pathFilename, resolvedExt, urlClass.baseName),
        extension: resolvedExt,
        mimeType: probe.mimeType,
        detectedFileType: catalog?.label || probe.mimeType || 'Direct Media',
        category: catalog?.category || 'Videos',
        fileSizeBytes: probe.contentLength,
        fileSizeLabel: probe.contentLength ? formatBytes(probe.contentLength) : 'Unknown (no Content-Length)',
        supportsResume: probe.acceptRanges,
        formats: [{ id: 'direct', label: formatToken, detail: probe.mimeType }],
        qualities: [
          {
            id: 'original',
            label: 'Original Quality',
            detail: probe.contentLength ? formatBytes(probe.contentLength) : 'Direct CDN file',
            downloadUrl: probe.finalUrl,
            mimeType: probe.mimeType,
            formatLabel: formatToken,
            fileSizeBytes: probe.contentLength,
            fileSizeLabel: probe.contentLength ? formatBytes(probe.contentLength) : 'Unknown',
            supportsResume: probe.acceptRanges,
            canDownloadDirectly,
          },
        ],
        canDownloadDirectly,
        failureReason: null,
        message: canDownloadDirectly
          ? 'Verified direct media URL on Instagram CDN. No authentication bypass was needed.'
          : 'Verified direct media URL on Instagram CDN. Use the Android native engine if browser CORS blocks transfer.',
      });
    }

    // Public Instagram HTML / oEmbed metadata check
    if (probe.isHtml) {
      const verifiedMedia = (probe.discoveredMedia || []).filter(
        (item) =>
          item?.verified &&
          item.downloadUrl &&
          !isInstagramPageUrl(item.downloadUrl, probe.finalUrl, urlObj.toString())
      );

      const rawTitle = probe.pageMetadata?.title;
      const publicTitle = rawTitle && !/^instagram$/i.test(rawTitle.trim()) ? rawTitle.trim() : null;

      if (verifiedMedia.length > 0) {
        const primary = verifiedMedia[0];
        const resolvedExt = MIME_CATALOG[primary.mimeType]?.ext || 'mp4';
        const qualities = verifiedMedia.map((item) => ({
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
        }));
        const anyDirect = qualities.some((q) => q.canDownloadDirectly);

        return this._record({
          status: anyDirect ? 'verified' : 'unverified_cors',
          capabilityStatus: CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
          statusTitle: anyDirect
            ? CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE
            : 'Public Instagram Media Verified (Requires Native Engine)',
          providerId: this.id,
          providerName:
            probe.apiSource === 'instagram-oembed-graph-api'
              ? 'Instagram Official oEmbed + Public Inspector'
              : 'Instagram Public Metadata Inspector',
          sourceUrl: urlObj.toString(),
          finalUrl: probe.finalUrl,
          redirected: probe.redirected,
          domain,
          fileName: sanitizeMediaFileName(publicTitle || urlClass.baseName, resolvedExt, urlClass.baseName),
          extension: resolvedExt,
          mimeType: primary.mimeType,
          detectedFileType: `${urlClass.label} (${qualities.length} verified stream)`,
          category: 'Videos',
          fileSizeBytes: primary.fileSizeBytes ?? null,
          fileSizeLabel: primary.fileSizeBytes ? formatBytes(primary.fileSizeBytes) : 'Unknown',
          supportsResume: Boolean(primary.acceptRanges),
          formats: [{ id: primary.formatLabel.toLowerCase(), label: primary.formatLabel, detail: primary.mimeType }],
          qualities,
          metadata: {
            title: publicTitle || null,
            authorName: probe.pageMetadata?.authorName || null,
            thumbnailUrl: probe.pageMetadata?.ogImage || null,
            canonicalUrl: probe.pageMetadata?.ogUrl || probe.finalUrl,
          },
          canDownloadDirectly: anyDirect,
          failureReason: null,
          message: 'Verified a publicly exposed Instagram media stream.',
        });
      }

      const htmlCheck = await inspectPublicHtmlContent(
        probe.finalUrl,
        domain,
        urlClass.baseName,
        probe.htmlSnippet,
        'Instagram Public Metadata Inspector'
      );

      if (htmlCheck?.hasMedia) {
        const res = htmlCheck.result;
        const safeVideoQualities = res.qualities.filter(
          (q) =>
            (q.mimeType || '').startsWith('video/') &&
            q.downloadUrl &&
            !isInstagramPageUrl(q.downloadUrl, probe.finalUrl, urlObj.toString())
        );
        if (safeVideoQualities.length > 0) {
          return this._record({
            ...res,
            qualities: safeVideoQualities,
            fileName: sanitizeMediaFileName(publicTitle || res.fileName, res.extension || 'mp4', urlClass.baseName),
            providerId: this.id,
            providerName:
              probe.apiSource === 'instagram-oembed-graph-api'
                ? 'Instagram Official oEmbed API'
                : 'Instagram Public Metadata Inspector',
            capabilityStatus: CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
            statusTitle: CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
            message: 'Public Instagram page metadata exposed a direct video reference.',
          });
        }
      }

      const resolvedMetaTitle =
        publicTitle ||
        (htmlCheck?.title && !/^instagram$/i.test(htmlCheck.title.trim()) ? htmlCheck.title.trim() : null);

      const hasPublicMeta = Boolean(
        resolvedMetaTitle ||
          probe.pageMetadata?.ogImage ||
          probe.pageMetadata?.authorName ||
          (probe.pageMetadata?.ogType && /video|instapp|article/i.test(probe.pageMetadata.ogType))
      );

      if (hasPublicMeta) {
        const author = probe.pageMetadata?.authorName;
        const dims =
          probe.pageMetadata?.width && probe.pageMetadata?.height
            ? `${probe.pageMetadata.width}×${probe.pageMetadata.height}`
            : null;
        return this._record({
          status: 'provider_required',
          capabilityStatus: CAPABILITY_STATUS.PUBLIC_METADATA_ONLY,
          statusTitle: CAPABILITY_STATUS.PUBLIC_METADATA_ONLY,
          providerId: this.id,
          providerName:
            probe.apiSource === 'instagram-oembed-graph-api'
              ? 'Instagram Official oEmbed API'
              : this.name,
          sourceUrl: urlObj.toString(),
          finalUrl: probe.finalUrl,
          redirected: probe.redirected,
          domain,
          fileName: sanitizeMediaFileName(resolvedMetaTitle || urlClass.baseName, '', urlClass.baseName),
          extension: '',
          mimeType: probe.mimeType || 'text/html',
          detectedFileType: [urlClass.label, author ? `@${author}` : null, dims].filter(Boolean).join(' · '),
          category: 'Videos',
          fileSizeBytes: null,
          fileSizeLabel: 'Stream extraction requires auth / CDN link',
          supportsResume: false,
          formats: [],
          qualities: [],
          metadata: {
            title: resolvedMetaTitle || null,
            authorName: author || null,
            thumbnailUrl: probe.pageMetadata?.ogImage || null,
            description: probe.pageMetadata?.description || null,
            canonicalUrl: probe.pageMetadata?.ogUrl || probe.finalUrl,
          },
          canDownloadDirectly: false,
          failureReason: {
            code: 'METADATA_ONLY',
            reason: 'Instagram returned permitted public metadata only without a direct downloadable media stream.',
          },
          message:
            probe.apiSource === 'instagram-oembed-graph-api'
              ? 'Retrieved official Instagram oEmbed metadata. Meta oEmbed provides post metadata and thumbnail previews only without exposing direct video downloads.'
              : `Retrieved public page metadata ("${(resolvedMetaTitle || urlClass.label).slice(0, 80)}"), without a direct downloadable video stream without authentication.`,
        });
      }

      return this._record({
        status: 'provider_required',
        capabilityStatus: CAPABILITY_STATUS.AUTHENTICATION_REQUIRED,
        statusTitle: CAPABILITY_STATUS.AUTHENTICATION_REQUIRED,
        providerId: this.id,
        providerName: this.name,
        sourceUrl: urlObj.toString(),
        finalUrl: probe.finalUrl,
        redirected: probe.redirected,
        domain,
        fileName: urlClass.baseName,
        extension: '',
        mimeType: probe.mimeType || 'text/html',
        detectedFileType: 'Login-Gated Instagram Page',
        category: 'Videos',
        fileSizeBytes: null,
        fileSizeLabel: 'Unavailable',
        supportsResume: false,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: 'INSTAGRAM_AUTH_REQUIRED',
          reason: 'Instagram served a login-gated shell without public Open Graph media or Meta oEmbed access.',
        },
        message: 'Instagram did not expose public media URLs or metadata without authentication. Configure META_GRAPH_ACCESS_TOKEN on the backend for official Instagram oEmbed metadata, or paste a direct verified CDN media URL.',
      });
    }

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
      fileName: urlClass.baseName,
      extension: ext,
      mimeType: probe.mimeType || null,
      detectedFileType: probe.mimeType || 'Unsupported response',
      category: 'Documents',
      fileSizeBytes: probe.contentLength,
      fileSizeLabel: probe.contentLength ? formatBytes(probe.contentLength) : 'Unknown',
      supportsResume: probe.acceptRanges,
      formats: [],
      qualities: [],
      canDownloadDirectly: false,
      failureReason: {
        code: 'UNSUPPORTED_RESPONSE',
        reason: 'Instagram returned a response that is neither direct media nor public HTML metadata.',
      },
      message: 'Instagram returned a response that is neither a direct media file nor public HTML metadata.',
    });
  }
}
