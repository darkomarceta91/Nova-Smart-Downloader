import { DirectMediaProvider } from './providers/DirectMediaProvider.js';
import { FacebookProvider } from './providers/FacebookProvider.js';
import { InstagramProvider } from './providers/InstagramProvider.js';
import { YouTubeProvider } from './providers/YouTubeProvider.js';
import { CAPABILITY_STATUS, formatBytes } from './providers/baseProvider.js';

export {
  CAPABILITY_STATUS,
  DirectMediaProvider,
  FacebookProvider,
  InstagramProvider,
  YouTubeProvider,
  formatBytes,
};

const ANALYSIS_CACHE_TTL_MS = 5 * 60 * 1000;
const analysisCache = new Map();
const inFlightAnalyses = new Map();
const providers = [];

export function registerAnalyzerProvider(provider) {
  if (
    !provider ||
    typeof provider.id !== 'string' ||
    typeof provider.canHandle !== 'function' ||
    typeof provider.inspect !== 'function'
  ) {
    throw new Error('Analyzer provider must define id, canHandle(url), and inspect(url).');
  }
  const index = providers.findIndex((p) => p.id === provider.id);
  if (index >= 0) {
    providers[index] = provider;
  } else {
    providers.push(provider);
  }
}

export function getRegisteredProviders() {
  return [...providers];
}

export function clearAnalysisCache() {
  analysisCache.clear();
}

export function parseHttpUrl(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Paste or enter a media URL to analyze.' };
  }

  const hasExplicitScheme =
    /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ||
    /^(javascript|data|mailto|tel|blob|about|file):/i.test(trimmed);
  const normalized = hasExplicitScheme ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(normalized);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
      return { valid: false, error: 'Only http:// and https:// URLs are supported.' };
    }
    return { valid: true, url: parsed };
  } catch {
    return { valid: false, error: 'Invalid URL format. Check the link and try again.' };
  }
}

// Register providers in fallback -> specialized priority order (matched in reverse)
registerAnalyzerProvider(new DirectMediaProvider());
registerAnalyzerProvider(new FacebookProvider());
registerAnalyzerProvider(new InstagramProvider());
registerAnalyzerProvider(new YouTubeProvider());

export async function analyzeMediaUrl(rawInput, { bypassCache = false } = {}) {
  const parsed = parseHttpUrl(rawInput);
  if (!parsed.valid) {
    return { ok: false, error: parsed.error };
  }

  const cacheKey = parsed.url.toString();

  if (!bypassCache) {
    const cached = analysisCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < ANALYSIS_CACHE_TTL_MS) {
      return { ok: true, analysis: cached.analysis, fromCache: true };
    }
  }

  if (inFlightAnalyses.has(cacheKey)) {
    return inFlightAnalyses.get(cacheKey);
  }

  const matchingProvider = [...providers].reverse().find((provider) => provider.canHandle(parsed.url));
  if (!matchingProvider) {
    return {
      ok: false,
      error: 'No registered analyzer provider supports this URL.',
    };
  }

  const promise = (async () => {
    try {
      const analysis = await matchingProvider.inspect(parsed.url);
      if (analysis.status !== 'server_error') {
        analysisCache.set(cacheKey, { timestamp: Date.now(), analysis });
      }
      return { ok: true, analysis, fromCache: false };
    } finally {
      inFlightAnalyses.delete(cacheKey);
    }
  })();

  inFlightAnalyses.set(cacheKey, promise);
  return promise;
}
