function resolveUrl(raw, baseUrl) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return null;
  try {
    const parsed = new URL(trimmed, baseUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function collectJsonLdNodes(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((child) => collectJsonLdNodes(child, out));
    return;
  }
  out.push(node);
  if (node['@graph']) collectJsonLdNodes(node['@graph'], out);
  if (node.video) collectJsonLdNodes(node.video, out);
  if (node.audio) collectJsonLdNodes(node.audio, out);
  if (node.associatedMedia) collectJsonLdNodes(node.associatedMedia, out);
  if (node.encoding) collectJsonLdNodes(node.encoding, out);
}

export function extractPublicWebpageMedia(htmlText, pageUrl) {
  if (typeof DOMParser === 'undefined') {
    return { title: null, candidates: [] };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(String(htmlText || ''), 'text/html');

  const metaContent = (selector) => doc.querySelector(selector)?.getAttribute('content')?.trim() || null;

  const pageTitle =
    metaContent('meta[property="og:title"]') ||
    doc.querySelector('title')?.textContent?.trim() ||
    null;

  const seen = new Map();
  const addCandidate = (url, meta) => {
    const resolved = resolveUrl(url, pageUrl);
    if (!resolved) return;
    if (!seen.has(resolved)) {
      seen.set(resolved, {
        url: resolved,
        sourceTag: meta.sourceTag,
        mimeType: meta.mimeType || null,
        width: meta.width || null,
        height: meta.height || null,
        bitrate: meta.bitrate || null,
        title: meta.title || null,
      });
    }
  };

  // 1. Open Graph video / audio tags
  const ogWidth = Number(metaContent('meta[property="og:video:width"]') || 0) || null;
  const ogHeight = Number(metaContent('meta[property="og:video:height"]') || 0) || null;
  const ogType = metaContent('meta[property="og:video:type"]');

  [
    metaContent('meta[property="og:video:secure_url"]'),
    metaContent('meta[property="og:video:url"]'),
    metaContent('meta[property="og:video"]'),
  ].forEach((url) => {
    if (url) {
      addCandidate(url, {
        sourceTag: 'Open Graph Video',
        mimeType: ogType,
        width: ogWidth,
        height: ogHeight,
        title: pageTitle,
      });
    }
  });

  [
    metaContent('meta[property="og:audio:secure_url"]'),
    metaContent('meta[property="og:audio:url"]'),
    metaContent('meta[property="og:audio"]'),
  ].forEach((url) => {
    if (url) {
      addCandidate(url, {
        sourceTag: 'Open Graph Audio',
        mimeType: metaContent('meta[property="og:audio:type"]'),
        title: pageTitle,
      });
    }
  });

  // 2. JSON-LD structured media metadata
  const ldScripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'));
  ldScripts.forEach((script) => {
    try {
      const parsed = JSON.parse(script.textContent || '');
      const nodes = [];
      collectJsonLdNodes(parsed, nodes);
      nodes.forEach((item) => {
        const typeVal = String(item['@type'] || '');
        const isMediaType = /VideoObject|AudioObject|MediaObject/i.test(typeVal);
        if (item.contentUrl && (isMediaType || typeof item.contentUrl === 'string')) {
          addCandidate(item.contentUrl, {
            sourceTag: `JSON-LD (${typeVal || 'Media'})`,
            mimeType: item.encodingFormat || null,
            width: Number(item.width) || null,
            height: Number(item.height) || null,
            bitrate: item.bitrate || null,
            title: item.name || pageTitle,
          });
        }
      });
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  // 3. Public HTML <video>, <audio>, and <source> elements
  doc.querySelectorAll('video[src], video source[src]').forEach((el) => {
    addCandidate(el.getAttribute('src'), {
      sourceTag: 'HTML Video Element',
      mimeType: el.getAttribute('type') || null,
      title: pageTitle,
    });
  });

  doc.querySelectorAll('audio[src], audio source[src]').forEach((el) => {
    addCandidate(el.getAttribute('src'), {
      sourceTag: 'HTML Audio Element',
      mimeType: el.getAttribute('type') || null,
      title: pageTitle,
    });
  });

  return {
    title: pageTitle,
    candidates: Array.from(seen.values()),
  };
}
