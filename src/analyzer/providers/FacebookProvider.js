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

function isFacebookHost(hostname) {
  const host = hostname.toLowerCase();
  return (
    host === 'facebook.com' ||
    host.endsWith('.facebook.com') ||
    host === 'fb.watch' ||
    host === 'fb.com' ||
    host.endsWith('.fbcdn.net')
  );
}

function classifyFacebookUrl(urlObj) {
  const host = urlObj.hostname.toLowerCase();
  const path = urlObj.pathname.toLowerCase();
  if (host.endsWith('fbcdn.net')) {
    return { kind: 'cdn', label: 'Facebook CDN Media', baseName: 'facebook_cdn_media' };
  }
  if (/^\/share\/r\//.test(path)) {
    const id = path.split('/').filter(Boolean)[2] || 'reel';
    return { kind: 'share_reel', label: 'Facebook Share Reel', baseName: `facebook_reel_${id}` };
  }
  if (/^\/share\/v\//.test(path)) {
    const id = path.split('/').filter(Boolean)[2] || 'video';
    return { kind: 'share_video', label: 'Facebook Share Video', baseName: `facebook_video_${id}` };
  }
  if (/^\/share\/p\//.test(path)) {
    const id = path.split('/').filter(Boolean)[2] || 'post';
    return { kind: 'share_post', label: 'Facebook Share Post', baseName: `facebook_post_${id}` };
  }
  if (/^\/share\//.test(path)) {
    const id = path.split('/').filter(Boolean)[1] || 'share';
    return { kind: 'share', label: 'Facebook Share Link', baseName: `facebook_share_${id}` };
  }
  if (/^\/reels?\//.test(path)) {
    const id = path.split('/').filter(Boolean)[1] || 'reel';
    return { kind: 'reel', label: 'Facebook Reel', baseName: `facebook_reel_${id}` };
  }
  if (host === 'fb.watch' || /^\/watch\b/.test(path)) {
    const v = urlObj.searchParams.get('v') || path.split('/').filter(Boolean)[0] || 'watch';
    return { kind: 'watch', label: 'Facebook Watch Video', baseName: `facebook_watch_${v}` };
  }
  if (/\/videos?\b|\/video\.php\b/.test(path)) {
    const segs = urlObj.pathname.split('/').filter(Boolean);
    const numeric = segs.find((s) => /^\d{6,}$/.test(s)) || urlObj.searchParams.get('v') || 'video';
    return { kind: 'video', label: 'Facebook Video', baseName: `facebook_video_${numeric}` };
  }
  return { kind: 'page', label: 'Facebook Post / Page', baseName: 'facebook_media' };
}

function isFacebookPageUrl(candidateUrl, pageUrl, sourceUrl) {
  if (!candidateUrl) return true;
  if (candidateUrl === pageUrl || candidateUrl === sourceUrl) return true;
  try {
    const parsed = new URL(candidateUrl);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (
      (host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.watch') &&
      !path.endsWith('.mp4') &&
      !path.endsWith('.m3u8') &&
      !path.endsWith('.mpd')
    ) {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

export class FacebookProvider extends BaseMediaProvider {
  constructor() {
    super({
      id: 'facebook-inspector',
      name: 'Facebook Public & CDN Inspector',
    });
  }

  canHandle(url) {
    try {
      const urlObj = coerceUrl(url);
      return isFacebookHost(urlObj.hostname);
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
    const isCdnHost = domain.endsWith('fbcdn.net');
    const urlClass = classifyFacebookUrl(urlObj);

    if (/^\/(messages|login|checkpoint|settings|privacy)\b/.test(path)) {
      const isAuthPath = /^\/(messages|login|checkpoint)\b/.test(path);
      const capStatus = isAuthPath
        ? CAPABILITY_STATUS.AUTHENTICATION_REQUIRED
        : CAPABILITY_STATUS.UNSUPPORTED_SOURCE;
      return this._record({
        status: isAuthPath ? 'server_error' : 'provider_required',
        capabilityStatus: capStatus,
        statusTitle: capStatus,
        providerId: this.id,
        providerName: this.name,
        sourceUrl: urlObj.toString(),
        finalUrl: urlObj.toString(),
        redirected: false,
        domain,
        fileName: pathFilename,
        extension: ext,
        mimeType: null,
        detectedFileType: isAuthPath ? 'Authenticated Facebook Endpoint' : 'Non-Media Facebook Page',
        category: 'Videos',
        fileSizeBytes: null,
        fileSizeLabel: 'Unavailable',
        supportsResume: false,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: isAuthPath ? 'FACEBOOK_AUTH_REQUIRED' : 'FACEBOOK_UNSUPPORTED_ENDPOINT',
          reason: isAuthPath
            ? 'Facebook messages, login, and checkpoint URLs require authentication.'
            : 'This Facebook settings/policy page is not a media resource.',
        },
        message: isAuthPath
          ? 'This Facebook endpoint requires authentication. NOVA does not bypass login or account access controls.'
          : 'This Facebook URL points to a non-media page rather than a public video or post.',
      });
    }

    const probe = await inspectUrlWithNativeOrBackendOrBrowser(urlObj.toString(), {
      preferBackend: !isCdnHost,
    });

    if (!probe.ok) {
      if (probe.errorCode === 'BROWSER_ORIGIN_RESTRICTED') {
        return this._record({
          status: isCdnHost ? 'unverified_cors' : 'provider_required',
          capabilityStatus: isCdnHost
            ? CAPABILITY_STATUS.NETWORK_ERROR
            : CAPABILITY_STATUS.PUBLIC_METADATA_ONLY,
          statusTitle: isCdnHost
            ? 'Facebook CDN Verification Requires Native Bridge'
            : 'Facebook Inspection Requires Backend or Native Bridge',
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
              ? `${EXTENSION_CATALOG[ext].label} (Facebook CDN)`
              : 'Facebook CDN Resource'
            : urlClass.label,
          category: 'Videos',
          fileSizeBytes: null,
          fileSizeLabel: 'Unavailable in web browser',
          supportsResume: false,
          formats: [],
          qualities: [],
          canDownloadDirectly: false,
          failureReason: {
            code: 'FACEBOOK_CORS_RESTRICTED',
            reason: isCdnHost
              ? 'Facebook CDN headers cannot be inspected directly in browser due to CORS.'
              : 'Facebook restricts cross-origin browser requests without the NOVA backend or native bridge.',
          },
          message: isCdnHost
            ? 'Facebook CDN links cannot be verified directly from a browser due to cross-origin headers. Use the Android native OkHttp bridge or NOVA server backend.'
            : 'Facebook blocks cross-origin browser inspection. Ensure the NOVA analysis backend is reachable or inspect on Android where permitted public metadata is checked.',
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
      const isUnavailable = Boolean(probe.unavailableNotice && probe.statusCode === 200);
      return this._record({
        status: 'server_error',
        capabilityStatus: CAPABILITY_STATUS.AUTHENTICATION_REQUIRED,
        statusTitle: isUnavailable
          ? 'Facebook Content Private or Unavailable'
          : CAPABILITY_STATUS.AUTHENTICATION_REQUIRED,
        providerId: this.id,
        providerName: this.name,
        sourceUrl: urlObj.toString(),
        finalUrl: probe.finalUrl,
        redirected: probe.redirected,
        domain,
        fileName: urlClass.baseName,
        extension: ext,
        mimeType: probe.mimeType || null,
        detectedFileType: isUnavailable ? 'Private or Unavailable Facebook Post' : 'Restricted Facebook Resource',
        category: 'Videos',
        fileSizeBytes: null,
        fileSizeLabel: 'Unavailable',
        supportsResume: false,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: isUnavailable ? 'FACEBOOK_PRIVATE_OR_EXPIRED' : `HTTP_${probe.statusCode}`,
          reason: isUnavailable
            ? 'Facebook reported this post is private, restricted to logged-in friends, or expired.'
            : 'Facebook redirected to a login gate, denied unauthenticated access, or rate-limited inspection.',
        },
        message:
          probe.statusCode === 429
            ? 'Facebook rate-limited unauthenticated inspection (HTTP 429). NOVA does not bypass platform rate limits.'
            : isUnavailable
              ? 'Facebook reports this content is private, removed, or restricted to an authenticated audience. NOVA does not bypass privacy controls.'
              : 'This Facebook content requires authentication (redirected to login or denied public access). NOVA does not bypass login screens or private group/page controls.',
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
          reason: `Facebook returned HTTP ${probe.statusCode}.`,
        },
        message: `Facebook returned HTTP ${probe.statusCode}. The video or link may be unavailable or expired.`,
      });
    }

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
          ? 'Verified direct media URL on Facebook CDN.'
          : 'Verified direct media URL on Facebook CDN. Use the Android native engine if browser CORS blocks transfer.',
      });
    }

    if (probe.isHtml) {
      const rawTitle = probe.pageMetadata?.title;
      const publicTitle =
        rawTitle && !/^(facebook|watch|log in or sign up|log into facebook)$/i.test(rawTitle.trim())
          ? rawTitle.trim()
          : null;

      // 1. Verified downloadable streams discovered from public SSR response (never the HTML page URL)
      const verifiedMedia = (probe.discoveredMedia || []).filter(
        (item) =>
          item?.verified &&
          item.downloadUrl &&
          !isFacebookPageUrl(item.downloadUrl, probe.finalUrl, urlObj.toString())
      );

      if (verifiedMedia.length > 0) {
        const primary = verifiedMedia[0];
        const resolvedExt = MIME_CATALOG[primary.mimeType]?.ext || 'mp4';
        const formatMap = new Map();
        const qualities = verifiedMedia.map((item) => {
          if (!formatMap.has(item.formatLabel)) {
            formatMap.set(item.formatLabel, {
              id: item.formatLabel.toLowerCase(),
              label: item.formatLabel,
              detail: item.mimeType,
            });
          }
          const itemCanDownload = probe.source === 'native' || Boolean(item.browserCorsAllowed);
          return {
            id: item.id,
            label: item.label,
            detail: item.detail,
            downloadUrl: item.downloadUrl,
            mimeType: item.mimeType,
            formatLabel: item.formatLabel,
            fileSizeBytes: item.fileSizeBytes ?? null,
            fileSizeLabel: item.fileSizeBytes ? formatBytes(item.fileSizeBytes) : 'Unknown',
            supportsResume: Boolean(item.acceptRanges),
            canDownloadDirectly: itemCanDownload,
          };
        });

        const anyBrowserDownloadable = qualities.some((q) => q.canDownloadDirectly);
        const resolvedTitle = publicTitle || urlClass.baseName;
        const safeFileName = sanitizeMediaFileName(resolvedTitle, resolvedExt, urlClass.baseName);

        return this._record({
          status: anyBrowserDownloadable ? 'verified' : 'unverified_cors',
          capabilityStatus: CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
          statusTitle: anyBrowserDownloadable
            ? CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE
            : 'Public Facebook Video Verified (Requires Native Engine)',
          providerId: this.id,
          providerName:
            probe.apiSource === 'facebook-oembed-graph-api'
              ? 'Facebook Official oEmbed + Public Inspector'
              : 'Facebook Public Media Inspector',
          sourceUrl: urlObj.toString(),
          finalUrl: probe.finalUrl,
          redirected: probe.redirected,
          domain,
          fileName: safeFileName,
          extension: resolvedExt,
          mimeType: primary.mimeType,
          detectedFileType: `${urlClass.label} (${qualities.length} verified stream${qualities.length > 1 ? 's' : ''})`,
          category: 'Videos',
          fileSizeBytes: primary.fileSizeBytes ?? null,
          fileSizeLabel: primary.fileSizeBytes ? formatBytes(primary.fileSizeBytes) : 'Unknown',
          supportsResume: Boolean(primary.acceptRanges),
          formats: Array.from(formatMap.values()),
          qualities,
          metadata: {
            title: publicTitle || null,
            authorName: probe.pageMetadata?.authorName || null,
            thumbnailUrl: probe.pageMetadata?.ogImage || null,
            description: probe.pageMetadata?.description || null,
            durationLabel: primary.durationSeconds ? `${primary.durationSeconds}s` : null,
            canonicalUrl: probe.pageMetadata?.ogUrl || probe.finalUrl,
          },
          canDownloadDirectly: anyBrowserDownloadable,
          failureReason: null,
          message: `Resolved public ${urlClass.label} and verified ${qualities.length} downloadable MP4 stream(s) on Facebook CDN without bypassing authentication.`,
        });
      }

      // 2. Fallback client-side HTML extraction (e.g. if inspected via Android OkHttp without backend)
      const htmlCheck = await inspectPublicHtmlContent(
        probe.finalUrl,
        domain,
        urlClass.baseName,
        probe.htmlSnippet,
        'Facebook Public Metadata Inspector'
      );

      if (htmlCheck?.hasMedia) {
        const res = htmlCheck.result;
        const safeQualities = res.qualities.filter(
          (q) =>
            (q.mimeType || '').startsWith('video/') &&
            q.downloadUrl &&
            !isFacebookPageUrl(q.downloadUrl, probe.finalUrl, urlObj.toString())
        );
        if (safeQualities.length > 0) {
          return this._record({
            ...res,
            qualities: safeQualities,
            fileName: sanitizeMediaFileName(publicTitle || res.fileName, res.extension || 'mp4', urlClass.baseName),
            providerId: this.id,
            providerName:
              probe.apiSource === 'facebook-oembed-graph-api'
                ? 'Facebook Official oEmbed API'
                : 'Facebook Public Metadata Inspector',
            capabilityStatus: CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
            statusTitle: CAPABILITY_STATUS.DIRECT_DOWNLOAD_AVAILABLE,
            message: 'Public Facebook page metadata exposed a verified video stream reference.',
          });
        }
      }

      const resolvedMetaTitle =
        publicTitle ||
        (htmlCheck?.title &&
        !/^(facebook|watch|log in or sign up|log into facebook)$/i.test(htmlCheck.title.trim())
          ? htmlCheck.title.trim()
          : null);

      const hasPublicOgMediaContext = Boolean(
        resolvedMetaTitle ||
          probe.pageMetadata?.ogImage ||
          probe.pageMetadata?.authorName ||
          (probe.pageMetadata?.ogType && /video|article/i.test(probe.pageMetadata.ogType))
      );

      // 3. Public HTML page that exposes metadata/preview only (NEVER misclassify as Authentication Required)
      if (hasPublicOgMediaContext) {
        return this._record({
          status: 'provider_required',
          capabilityStatus: CAPABILITY_STATUS.PUBLIC_METADATA_ONLY,
          statusTitle: CAPABILITY_STATUS.PUBLIC_METADATA_ONLY,
          providerId: this.id,
          providerName:
            probe.apiSource === 'facebook-oembed-graph-api'
              ? 'Facebook Official oEmbed API'
              : this.name,
          sourceUrl: urlObj.toString(),
          finalUrl: probe.finalUrl,
          redirected: probe.redirected,
          domain,
          fileName: sanitizeMediaFileName(resolvedMetaTitle || urlClass.baseName, '', urlClass.baseName),
          extension: '',
          mimeType: probe.mimeType || 'text/html',
          detectedFileType: `${urlClass.label} Metadata (no direct video stream exposed)`,
          category: 'Videos',
          fileSizeBytes: null,
          fileSizeLabel: 'Unavailable',
          supportsResume: false,
          formats: [],
          qualities: [],
          metadata: {
            title: resolvedMetaTitle || null,
            authorName: probe.pageMetadata?.authorName || null,
            thumbnailUrl: probe.pageMetadata?.ogImage || null,
            description: probe.pageMetadata?.description || null,
            canonicalUrl: probe.pageMetadata?.ogUrl || probe.finalUrl,
          },
          canDownloadDirectly: false,
          failureReason: {
            code: 'METADATA_ONLY',
            reason: 'Facebook exposed public page metadata only, without a direct downloadable video stream.',
          },
          message: resolvedMetaTitle
            ? `Retrieved public metadata ("${resolvedMetaTitle.slice(0, 80)}"), but no direct downloadable video stream was exposed in this response.`
            : 'Facebook exposed public page preview metadata only without a direct downloadable video stream.',
        });
      }

      const loginRequiredHtml = Boolean(
        probe.htmlSnippet &&
        /\/login\.php|Log in to Facebook|You must log in to continue|id="login_form"/i.test(probe.htmlSnippet)
      );

      if (loginRequiredHtml || probe.unavailableNotice) {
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
          detectedFileType: 'Login-Gated or Private Facebook Page',
          category: 'Videos',
          fileSizeBytes: null,
          fileSizeLabel: 'Unavailable',
          supportsResume: false,
          formats: [],
          qualities: [],
          canDownloadDirectly: false,
          failureReason: {
            code: 'FACEBOOK_AUTH_REQUIRED',
            reason: 'Facebook redirected to or displayed a login wall without public metadata.',
          },
          message: 'Facebook requires authentication to access this post or video. NOVA does not bypass login walls or privacy restrictions.',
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
        extension: '',
        mimeType: probe.mimeType || 'text/html',
        detectedFileType: urlClass.label,
        category: 'Videos',
        fileSizeBytes: null,
        fileSizeLabel: 'Unavailable',
        supportsResume: false,
        formats: [],
        qualities: [],
        canDownloadDirectly: false,
        failureReason: {
          code: 'FACEBOOK_NO_PUBLIC_MEDIA',
          reason: 'Facebook did not expose public video streams or Open Graph metadata.',
        },
        message: 'Facebook did not expose downloadable media URLs or public Open Graph metadata for this link.',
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
        reason: 'Facebook returned a response that is neither direct media nor public HTML metadata.',
      },
      message: 'Facebook returned a response that is neither a direct media file nor public HTML metadata.',
    });
  }
}
