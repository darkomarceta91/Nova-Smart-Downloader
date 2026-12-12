import { getRuntimeEnvironment } from '../bridge/capacitorBridge.js';
import { loadSettings } from '../downloader/storageStore.js';

function getConfiguredBaseUrl() {
  const settings = loadSettings();
  const userConfigured = String(settings?.analysisBackendUrl || '').trim();
  if (userConfigured) {
    return userConfigured.replace(/\/+$/, '');
  }

  const envConfigured =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_ANALYSIS_API_BASE_URL
      ? String(import.meta.env.VITE_ANALYSIS_API_BASE_URL).trim()
      : '';
  if (envConfigured) {
    return envConfigured.replace(/\/+$/, '');
  }

  if (typeof window !== 'undefined' && window.location) {
    const { protocol, hostname } = window.location;
    const isCapacitorWebView =
      getRuntimeEnvironment().isNative ||
      protocol === 'capacitor:' ||
      protocol === 'ionic:' ||
      (protocol === 'http:' && hostname === 'localhost' && window.androidBridge);
    if (!isCapacitorWebView && (protocol === 'http:' || protocol === 'https:')) {
      return '';
    }
  }

  return null;
}

export function getAnalysisEndpointUrl() {
  const base = getConfiguredBaseUrl();
  if (base === null) return null;
  return `${base}/api/analyze`;
}

export function getDownloadProxyEndpointUrl(targetUrl, fileName) {
  const base = getConfiguredBaseUrl();
  if (base === null || !targetUrl) return null;
  const params = new URLSearchParams({ url: targetUrl });
  if (fileName) {
    params.set('filename', fileName);
  }
  return `${base}/api/download?${params.toString()}`;
}

export async function inspectUrlViaBackend(urlString, { timeoutMs = 6000 } = {}) {
  const endpoint = getAnalysisEndpointUrl();
  if (!endpoint || typeof fetch !== 'function') {
    return { available: false };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: urlString }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!response.ok) {
      return { available: false };
    }
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { available: false };
    }
    const data = await response.json();
    return { available: true, result: data };
  } catch {
    clearTimeout(timer);
    return { available: false };
  }
}
