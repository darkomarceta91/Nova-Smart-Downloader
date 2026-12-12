import { getDownloadProxyEndpointUrl } from '../analyzer/backendConfig.js';
import { formatBytes } from '../analyzer/linkAnalyzer.js';

const activeSessions = new Map();
const MAX_TRANSIENT_RETRIES = 3;
const RETRY_BASE_DELAY_MS = 1000;
const OPFS_TEMP_DIR = 'nova_partial_downloads';

function formatEta(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return 'Calculating…';
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.ceil(seconds % 60);
  if (mins < 60) return `${mins}m ${secs}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

export function findDuplicateDownload(downloads, sourceUrl, downloadUrl) {
  const target = downloadUrl || sourceUrl;
  return downloads.find(
    (d) =>
      ((d.downloadUrl && d.downloadUrl === target) || (!d.downloadUrl && d.sourceUrl === sourceUrl)) &&
      (d.status === 'active' || d.status === 'queued' || d.status === 'paused' || d.status === 'completed')
  );
}

export function resolveFilenameConflict(desiredName, downloads, libraryItems) {
  const clean = String(desiredName || 'nova_download').trim() || 'nova_download';
  const taken = new Set([
    ...downloads.map((d) => (d.fileName || '').toLowerCase()),
    ...libraryItems.map((l) => (l.fileName || '').toLowerCase()),
  ]);

  if (!taken.has(clean.toLowerCase())) {
    return clean;
  }

  const dotIdx = clean.lastIndexOf('.');
  const base = dotIdx > 0 ? clean.slice(0, dotIdx) : clean;
  const ext = dotIdx > 0 ? clean.slice(dotIdx) : '';

  let counter = 1;
  while (counter < 1000) {
    const candidate = `${base} (${counter})${ext}`;
    if (!taken.has(candidate.toLowerCase())) {
      return candidate;
    }
    counter += 1;
  }
  return `${base}_${Date.now()}${ext}`;
}

export function getPriorityRank(priority) {
  if (priority === 'high') return 0;
  if (priority === 'low') return 2;
  return 1;
}

export function triggerBrowserFileSave(blobOrFile, fileName) {
  if (typeof document === 'undefined') return null;
  const objectUrl = URL.createObjectURL(blobOrFile);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName || 'nova_download';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  return objectUrl;
}

async function openOpfsWritable(taskId, append) {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
    return null;
  }
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(OPFS_TEMP_DIR, { create: true });
    const fileHandle = await dir.getFileHandle(`${taskId}.part`, { create: true });
    if (typeof fileHandle.createWritable !== 'function') {
      return null;
    }
    const writable = await fileHandle.createWritable({ keepExistingData: append });
    if (append) {
      const file = await fileHandle.getFile();
      await writable.seek(file.size);
    }
    return { dir, fileHandle, writable };
  } catch {
    return null;
  }
}

async function cleanupOpfsPartial(taskId) {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
    return;
  }
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(OPFS_TEMP_DIR, { create: false });
    await dir.removeEntry(`${taskId}.part`);
  } catch {
    // Ignore missing entry
  }
}

async function computeIntegrityInfo(blobOrFile, expectedBytes) {
  const actualBytes = blobOrFile.size;
  if (actualBytes <= 0) {
    return {
      ok: false,
      reason: 'Server returned an empty (0-byte) file.',
    };
  }
  if (typeof expectedBytes === 'number' && expectedBytes > 0 && actualBytes !== expectedBytes) {
    return {
      ok: false,
      reason: `Integrity mismatch: received ${formatBytes(actualBytes)} of expected ${formatBytes(expectedBytes)}.`,
    };
  }

  let sha256Short = null;
  if (
    typeof crypto !== 'undefined' &&
    crypto.subtle?.digest &&
    actualBytes > 0 &&
    actualBytes <= 64 * 1024 * 1024
  ) {
    try {
      const buffer = await blobOrFile.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const hex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
      sha256Short = hex.slice(0, 12);
    } catch {
      sha256Short = null;
    }
  }

  return {
    ok: true,
    actualBytes,
    sha256Short,
    label: sha256Short
      ? `Verified (${formatBytes(actualBytes)} · SHA-256 ${sha256Short}…)`
      : `Size verified (${formatBytes(actualBytes)})`,
  };
}

function isTransientHttpStatus(status) {
  return status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export function canStreamTaskInCurrentEnv(task) {
  if (!task) return false;
  return Boolean(
    task.canDownloadDirectly ||
      getDownloadProxyEndpointUrl(task.downloadUrl || task.sourceUrl, task.fileName)
  );
}

export async function startHttpStreamDownload(task, callbacks) {
  const { onProgress, onRetrying, onComplete, onPaused, onCancelled, onError } = callbacks;

  const existing = activeSessions.get(task.id);
  const chunks = existing?.chunks ? [...existing.chunks] : [];
  let receivedBytes = existing?.receivedBytes || 0;
  let totalBytes = existing?.totalBytes || task.totalBytes || null;
  let retryAttempt = 0;
  const directUrl = task.downloadUrl || task.sourceUrl;
  const proxyUrl = getDownloadProxyEndpointUrl(directUrl, task.fileName);
  let useBackendProxy = !task.canDownloadDirectly;

  while (true) {
    const controller = new AbortController();
    const session = {
      controller,
      chunks,
      receivedBytes,
      totalBytes,
      pauseRequested: false,
      cancelRequested: false,
    };
    activeSessions.set(task.id, session);

    let opfs = null;

    try {
      const headers = {};
      if (receivedBytes > 0 && task.supportsResume) {
        headers.Range = `bytes=${receivedBytes}-`;
      } else if (receivedBytes > 0 && !task.supportsResume) {
        chunks.length = 0;
        receivedBytes = 0;
        session.receivedBytes = 0;
        await cleanupOpfsPartial(task.id);
      }

      if (useBackendProxy && !proxyUrl) {
        activeSessions.delete(task.id);
        await cleanupOpfsPartial(task.id);
        onError('This origin restricts browser downloads and no backend stream proxy is available.');
        return;
      }

      const fetchUrl = useBackendProxy && proxyUrl ? proxyUrl : directUrl;

      const response = await fetch(fetchUrl, {
        method: 'GET',
        mode: 'cors',
        headers,
        signal: controller.signal,
      });

      if (!response.ok && response.status !== 206) {
        if (isTransientHttpStatus(response.status) && retryAttempt < MAX_TRANSIENT_RETRIES) {
          retryAttempt += 1;
          const delayMs = RETRY_BASE_DELAY_MS * Math.pow(2, retryAttempt - 1);
          onRetrying?.(retryAttempt, MAX_TRANSIENT_RETRIES, delayMs);
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        let serverReason = null;
        try {
          if (response.headers.get('content-type')?.includes('application/json')) {
            const errJson = await response.json();
            serverReason = errJson?.errorMessage || null;
          }
        } catch {
          serverReason = null;
        }
        activeSessions.delete(task.id);
        await cleanupOpfsPartial(task.id);
        onError(serverReason || `HTTP ${response.status}: Unable to download file from server.`);
        return;
      }

      const responseContentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() || '';
      const expectsBinaryMedia =
        task.mimeType && !task.mimeType.includes('text/html') && !task.mimeType.includes('application/xhtml');
      if (
        expectsBinaryMedia &&
        (responseContentType.includes('text/html') || responseContentType.includes('application/xhtml'))
      ) {
        await response.body?.cancel().catch(() => {});
        activeSessions.delete(task.id);
        await cleanupOpfsPartial(task.id);
        onError('Server returned an HTML webpage instead of the expected media file.');
        return;
      }

      if (response.status === 200 && receivedBytes > 0) {
        chunks.length = 0;
        receivedBytes = 0;
        session.receivedBytes = 0;
        await cleanupOpfsPartial(task.id);
      }

      const headerLen = Number(response.headers.get('content-length'));
      if (Number.isFinite(headerLen) && headerLen > 0) {
        totalBytes = response.status === 206 ? receivedBytes + headerLen : headerLen;
        session.totalBytes = totalBytes;
      }

      opfs = await openOpfsWritable(task.id, response.status === 206 && receivedBytes > 0);
      const useOpfs = Boolean(opfs?.writable);

      if (!response.body || typeof response.body.getReader !== 'function') {
        const blob = await response.blob();
        const integrity = await computeIntegrityInfo(blob, totalBytes);
        if (!integrity.ok) {
          activeSessions.delete(task.id);
          await cleanupOpfsPartial(task.id);
          onError(integrity.reason);
          return;
        }
        const objectUrl = triggerBrowserFileSave(blob, task.fileName);
        if (!objectUrl) {
          activeSessions.delete(task.id);
          await cleanupOpfsPartial(task.id);
          onError('Unable to save file in this environment.');
          return;
        }
        activeSessions.delete(task.id);
        onComplete({
          downloadedBytes: blob.size,
          sizeLabel: formatBytes(blob.size),
          objectUrl,
          mimeType: blob.type || task.mimeType,
          integrityLabel: integrity.label,
        });
        return;
      }

      const reader = response.body.getReader();
      let windowStart = performance.now();
      let windowBytes = 0;
      let lastEmit = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          if (useOpfs) {
            await opfs.writable.write(value);
          } else {
            chunks.push(value);
          }
          receivedBytes += value.byteLength;
          session.receivedBytes = receivedBytes;
          windowBytes += value.byteLength;

          const now = performance.now();
          const elapsedSec = (now - windowStart) / 1000;
          if (now - lastEmit >= 160) {
            const speedBps = elapsedSec > 0.05 ? windowBytes / elapsedSec : 0;
            const progress = totalBytes ? Math.min(99, (receivedBytes / totalBytes) * 100) : 0;
            const remainingBytes = totalBytes ? Math.max(0, totalBytes - receivedBytes) : null;
            const etaLabel =
              remainingBytes !== null && speedBps > 0
                ? formatEta(remainingBytes / speedBps)
                : totalBytes
                  ? 'Calculating…'
                  : 'Streaming…';

            onProgress({
              progress,
              downloadedBytes: receivedBytes,
              totalBytes,
              sizeLabel: totalBytes
                ? `${formatBytes(receivedBytes)} / ${formatBytes(totalBytes)}`
                : formatBytes(receivedBytes),
              speedLabel: speedBps > 0 ? `${formatBytes(speedBps)}/s` : '0 B/s',
              etaLabel,
            });

            lastEmit = now;
            if (elapsedSec >= 2) {
              windowStart = now;
              windowBytes = 0;
            }
          }
        }
      }

      const mimeType =
        response.headers.get('content-type')?.split(';')[0]?.trim() ||
        task.mimeType ||
        'application/octet-stream';

      let outputFileOrBlob;
      if (useOpfs) {
        await opfs.writable.close();
        outputFileOrBlob = await opfs.fileHandle.getFile();
      } else {
        outputFileOrBlob = new Blob(chunks, { type: mimeType });
      }

      const integrity = await computeIntegrityInfo(outputFileOrBlob, totalBytes);
      if (!integrity.ok) {
        if (retryAttempt < MAX_TRANSIENT_RETRIES) {
          retryAttempt += 1;
          chunks.length = 0;
          receivedBytes = 0;
          await cleanupOpfsPartial(task.id);
          const delayMs = RETRY_BASE_DELAY_MS * Math.pow(2, retryAttempt - 1);
          onRetrying?.(retryAttempt, MAX_TRANSIENT_RETRIES, delayMs);
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        activeSessions.delete(task.id);
        await cleanupOpfsPartial(task.id);
        onError(integrity.reason);
        return;
      }

      const objectUrl = triggerBrowserFileSave(outputFileOrBlob, task.fileName);
      if (!objectUrl) {
        activeSessions.delete(task.id);
        await cleanupOpfsPartial(task.id);
        onError('Unable to save file in this environment.');
        return;
      }
      activeSessions.delete(task.id);
      await cleanupOpfsPartial(task.id);
      onComplete({
        downloadedBytes: outputFileOrBlob.size,
        sizeLabel: formatBytes(outputFileOrBlob.size),
        objectUrl,
        mimeType,
        integrityLabel: integrity.label,
      });
      return;
    } catch (err) {
      if (opfs?.writable) {
        try {
          await opfs.writable.close();
        } catch {
          // Ignore close error on abort
        }
      }

      if (err?.name === 'AbortError') {
        if (session.cancelRequested) {
          activeSessions.delete(task.id);
          await cleanupOpfsPartial(task.id);
          onCancelled();
          return;
        }
        if (session.pauseRequested) {
          if (!task.supportsResume) {
            activeSessions.delete(task.id);
            await cleanupOpfsPartial(task.id);
          }
          onPaused({
            canResumeFromOffset: Boolean(task.supportsResume && session.receivedBytes > 0),
            receivedBytes: session.receivedBytes,
          });
          return;
        }
      }

      if (
        !useBackendProxy &&
        proxyUrl &&
        !session.cancelRequested &&
        !session.pauseRequested &&
        err instanceof TypeError
      ) {
        useBackendProxy = true;
        continue;
      }

      if (retryAttempt < MAX_TRANSIENT_RETRIES) {
        retryAttempt += 1;
        const delayMs = RETRY_BASE_DELAY_MS * Math.pow(2, retryAttempt - 1);
        onRetrying?.(retryAttempt, MAX_TRANSIENT_RETRIES, delayMs);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }

      activeSessions.delete(task.id);
      await cleanupOpfsPartial(task.id);
      onError('Download interrupted after retries due to a network or browser security restriction.');
      return;
    }
  }
}

export function pauseHttpStreamDownload(taskId) {
  const session = activeSessions.get(taskId);
  if (!session) return false;
  session.pauseRequested = true;
  session.controller.abort();
  return true;
}

export function cancelHttpStreamDownload(taskId) {
  const session = activeSessions.get(taskId);
  if (!session) {
    cleanupOpfsPartial(taskId);
    return false;
  }
  session.cancelRequested = true;
  session.controller.abort();
  return true;
}
