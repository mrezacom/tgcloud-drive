import bigInt from 'big-integer';
import { Api, errors } from 'telegram';
import { useDriveStore } from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { useTransferStore } from '../../store/useTransferStore';
import type { FileNode, FileVersion } from '../../types/drive';
import type { TransferTask } from '../../types/transfer';
import { db } from '../db/indexedDb';
import {
  ensureStreamServiceWorker,
  isStreamServiceWorkerReady,
  parseHttpRangeHeader,
  setStreamRequestHandler,
  type StreamChunkSource,
} from '../sw/streamBridge';
import { getTelegramClient, resolvePeerEntity } from './client';
import {
  E2EE_HEADER_SIZE,
  decryptChunkFrame,
  deriveAesGcmKey,
  getEncryptedFrameByteBounds,
  parseE2eeHeader,
} from './crypto';

const MTPROTO_CHUNK_SIZE = 512 * 1024; // 512 KiB aligned for upload.GetFile
const MTPROTO_ALIGN = 4096;

interface ResolvedMediaDescriptor {
  location: Api.TypeInputFileLocation;
  dcId: number;
  telegramSize: number;
  fetchedAt: number;
}

const mediaDescriptorCache = new Map<string, ResolvedMediaDescriptor>();

interface DownloadController {
  paused: boolean;
  cancelled: boolean;
  resumeWaiters: Array<() => void>;
}

const downloadControllers = new Map<string, DownloadController>();
const activeSwDownloadTasks = new Map<string, FileNode>();

export function pauseDownload(taskId: string): void {
  const ctrl = downloadControllers.get(taskId);
  if (!ctrl || ctrl.cancelled) return;
  ctrl.paused = true;
  useTransferStore.getState().updateTask(taskId, {
    status: 'paused',
    speedBytesPerSec: 0,
    etaSeconds: null,
  });
}

export function resumeDownload(taskId: string): void {
  const ctrl = downloadControllers.get(taskId);
  if (!ctrl || ctrl.cancelled) return;
  ctrl.paused = false;
  useTransferStore.getState().updateTask(taskId, { status: 'active' });
  const waiters = ctrl.resumeWaiters.splice(0);
  for (const resolve of waiters) resolve();
}

export function cancelDownload(taskId: string): void {
  const ctrl = downloadControllers.get(taskId);
  if (!ctrl) return;
  ctrl.cancelled = true;
  ctrl.paused = false;
  const waiters = ctrl.resumeWaiters.splice(0);
  for (const resolve of waiters) resolve();
  useTransferStore.getState().updateTask(taskId, {
    status: 'cancelled',
    speedBytesPerSec: 0,
    etaSeconds: null,
  });
}

async function waitIfDownloadPaused(ctrl: DownloadController): Promise<void> {
  while (ctrl.paused && !ctrl.cancelled) {
    await new Promise<void>((resolve) => {
      ctrl.resumeWaiters.push(resolve);
    });
  }
  if (ctrl.cancelled) {
    throw new Error('TRANSFER_CANCELLED');
  }
}

export async function resolveTelegramMediaDescriptor(
  fileNode: FileNode,
  forceRefresh = false
): Promise<ResolvedMediaDescriptor> {
  const cacheKey = `${fileNode.chatId}:${fileNode.messageId}`;
  const existing = mediaDescriptorCache.get(cacheKey);
  if (!forceRefresh && existing && Date.now() - existing.fetchedAt < 10 * 60 * 1000) {
    return existing;
  }

  const client = getTelegramClient();
  if (!client) {
    throw new Error('Telegram client is not connected.');
  }

  const peer = await resolvePeerEntity(fileNode.chatId);
  const messages = await client.getMessages(peer, { ids: [fileNode.messageId] });
  const msg = messages[0];

  if (!(msg instanceof Api.Message) || !msg.media) {
    throw new Error(`Telegram message #${fileNode.messageId} not found in vault.`);
  }

  if (msg.media instanceof Api.MessageMediaDocument) {
    const doc = msg.media.document;
    if (!(doc instanceof Api.Document)) {
      throw new Error('Message does not contain a valid Telegram document.');
    }
    const descriptor: ResolvedMediaDescriptor = {
      location: new Api.InputDocumentFileLocation({
        id: doc.id,
        accessHash: doc.accessHash,
        fileReference: doc.fileReference,
        thumbSize: '',
      }),
      dcId: doc.dcId,
      telegramSize: doc.size.toJSNumber(),
      fetchedAt: Date.now(),
    };
    mediaDescriptorCache.set(cacheKey, descriptor);
    return descriptor;
  }

  if (msg.media instanceof Api.MessageMediaPhoto) {
    const photo = msg.media.photo;
    if (!(photo instanceof Api.Photo)) {
      throw new Error('Message does not contain a valid Telegram photo.');
    }
    let bestType = '';
    let bestSize = 0;
    for (const s of photo.sizes) {
      if ('size' in s && typeof s.size === 'number' && s.size >= bestSize) {
        bestSize = s.size;
        bestType = s.type;
      }
    }
    const descriptor: ResolvedMediaDescriptor = {
      location: new Api.InputPhotoFileLocation({
        id: photo.id,
        accessHash: photo.accessHash,
        fileReference: photo.fileReference,
        thumbSize: bestType,
      }),
      dcId: photo.dcId,
      telegramSize: bestSize || fileNode.size,
      fetchedAt: Date.now(),
    };
    mediaDescriptorCache.set(cacheKey, descriptor);
    return descriptor;
  }

  throw new Error('Unsupported Telegram media message type.');
}

async function fetchAlignedTelegramBytes(
  fileNode: FileNode,
  alignedOffset: number,
  limit: number,
  signal?: AbortSignal
): Promise<Uint8Array> {
  const client = getTelegramClient();
  if (!client) throw new Error('Telegram client is not connected.');

  let descriptor = await resolveTelegramMediaDescriptor(fileNode);
  let dcId = descriptor.dcId;
  let refreshedOnce = false;
  let attempts = 0;

  while (true) {
    if (signal?.aborted) {
      throw new Error('TRANSFER_CANCELLED');
    }

    try {
      const sender = await client.getSender(dcId);
      const res = await client.invokeWithSender(
        new Api.upload.GetFile({
          location: descriptor.location,
          offset: bigInt(alignedOffset),
          limit,
          precise: true,
        }),
        sender
      );

      if (res instanceof Api.upload.FileCdnRedirect) {
        throw new Error('Telegram CDN redirects are not supported.');
      }

      return new Uint8Array(res.bytes);
    } catch (err) {
      if (signal?.aborted) throw new Error('TRANSFER_CANCELLED');

      const errMsg =
        (err as { errorMessage?: string; message?: string })?.errorMessage ??
        (err as Error)?.message ??
        '';

      if (err instanceof errors.FileMigrateError) {
        dcId = err.newDc;
        continue;
      }

      if (
        !refreshedOnce &&
        (errMsg.includes('FILE_REFERENCE') || errMsg.includes('FILEREF'))
      ) {
        refreshedOnce = true;
        descriptor = await resolveTelegramMediaDescriptor(fileNode, true);
        dcId = descriptor.dcId;
        continue;
      }

      if (err instanceof errors.FloodWaitError) {
        await new Promise((r) => setTimeout(r, err.seconds * 1000));
        continue;
      }

      attempts++;
      if (attempts >= 5) throw err;
      await new Promise((r) => setTimeout(r, attempts * 500));
    }
  }
}

export async function fetchTelegramByteRange(
  fileNode: FileNode,
  startByte: number,
  endInclusive: number,
  signal?: AbortSignal
): Promise<Uint8Array> {
  const totalRequested = Math.max(0, endInclusive - startByte + 1);
  if (totalRequested === 0) return new Uint8Array(0);

  const alignedStart = Math.floor(startByte / MTPROTO_ALIGN) * MTPROTO_ALIGN;
  const leadingSkip = startByte - alignedStart;
  const pieces: Uint8Array[] = [];
  let collected = 0;
  let cursor = alignedStart;

  while (collected < leadingSkip + totalRequested) {
    const remainingNeeded = leadingSkip + totalRequested - collected;
    const reqLimit =
      remainingNeeded <= 64 * 1024
        ? 64 * 1024
        : remainingNeeded <= 256 * 1024
        ? 256 * 1024
        : MTPROTO_CHUNK_SIZE;

    const chunk = await fetchAlignedTelegramBytes(fileNode, cursor, reqLimit, signal);
    if (chunk.byteLength === 0) break;

    pieces.push(chunk);
    collected += chunk.byteLength;
    cursor += chunk.byteLength;

    if (chunk.byteLength < reqLimit) break;
  }

  const combined = new Uint8Array(collected);
  let pos = 0;
  for (const p of pieces) {
    combined.set(p, pos);
    pos += p.byteLength;
  }

  return combined.slice(leadingSkip, Math.min(combined.byteLength, leadingSkip + totalRequested));
}

async function resolveE2eeKeyForFile(
  fileNode: FileNode,
  signal?: AbortSignal
): Promise<{ key: CryptoKey; chunkSize: number }> {
  const passphrase = useSettingsStore.getState().e2eePassphrase;
  if (!passphrase) {
    throw new Error('Enter your E2EE passphrase in Settings to decrypt this file.');
  }

  const headerBytes = await fetchTelegramByteRange(
    fileNode,
    0,
    E2EE_HEADER_SIZE - 1,
    signal
  );
  const parsed = parseE2eeHeader(headerBytes);
  const key = await deriveAesGcmKey(passphrase, parsed.salt);
  return { key, chunkSize: parsed.chunkSize };
}

class DownloadSpeedTracker {
  private samples: Array<{ t: number; bytes: number }> = [];

  add(bytes: number): number {
    const now = performance.now();
    this.samples.push({ t: now, bytes });
    const cutoff = now - 3000;
    while (this.samples.length > 0 && this.samples[0]!.t < cutoff) {
      this.samples.shift();
    }
    if (this.samples.length === 0) return 0;
    const span = Math.max(0.25, (now - this.samples[0]!.t) / 1000);
    return this.samples.reduce((sum, s) => sum + s.bytes, 0) / span;
  }
}

async function runSequentialChunkDownload(
  fileNode: FileNode,
  taskId: string,
  ctrl: DownloadController,
  onChunk: (bytes: Uint8Array) => Promise<void>
): Promise<void> {
  const speedTracker = new DownloadSpeedTracker();
  const settings = useSettingsStore.getState();

  if (fileNode.isEncrypted) {
    const { key, chunkSize } = await resolveE2eeKeyForFile(fileNode);
    const totalPlainChunks = Math.max(1, Math.ceil(fileNode.size / chunkSize));
    const workers = Math.min(settings.downloadWorkers, totalPlainChunks);

    let nextFetchIdx = 0;
    let nextWriteIdx = 0;
    let downloadedPlain = 0;
    const reorderBuffer = new Map<number, Uint8Array>();

    const fetchAndDecryptIdx = async (idx: number): Promise<Uint8Array> => {
      await waitIfDownloadPaused(ctrl);
      const bounds = getEncryptedFrameByteBounds(idx, fileNode.size, chunkSize);
      const frame = await fetchTelegramByteRange(fileNode, bounds.start, bounds.endInclusive);
      return decryptChunkFrame(key, idx, bounds.isFinal, frame);
    };

    const flushReady = async () => {
      while (reorderBuffer.has(nextWriteIdx)) {
        const chunk = reorderBuffer.get(nextWriteIdx)!;
        reorderBuffer.delete(nextWriteIdx);
        nextWriteIdx++;
        if (chunk.byteLength > 0) {
          await onChunk(chunk);
          downloadedPlain += chunk.byteLength;
          const speed = speedTracker.add(chunk.byteLength);
          const progress = fileNode.size > 0 ? Math.min(100, (downloadedPlain / fileNode.size) * 100) : 100;
          const eta = speed > 0 ? Math.max(0, fileNode.size - downloadedPlain) / speed : null;
          useTransferStore.getState().updateTask(taskId, {
            transferredBytes: downloadedPlain,
            progress,
            speedBytesPerSec: speed,
            etaSeconds: eta,
          });
        }
      }
    };

    let writeLock: Promise<void> = Promise.resolve();
    const runWorker = async () => {
      while (true) {
        await waitIfDownloadPaused(ctrl);
        if (nextFetchIdx >= totalPlainChunks) return;
        const idx = nextFetchIdx++;
        const plainChunk = await fetchAndDecryptIdx(idx);
        reorderBuffer.set(idx, plainChunk);
        writeLock = writeLock.then(() => flushReady());
        await writeLock;
      }
    };

    await Promise.all(Array.from({ length: workers }, () => runWorker()));
    await flushReady();
    return;
  }

  // Non-encrypted download with 1-4 parallel 512 KB chunk workers
  const descriptor = await resolveTelegramMediaDescriptor(fileNode);
  const actualTotalSize = fileNode.size || descriptor.telegramSize;
  const totalChunks = Math.max(1, Math.ceil(actualTotalSize / MTPROTO_CHUNK_SIZE));
  const workers = Math.min(settings.downloadWorkers, totalChunks);

  let nextFetchIdx = 0;
  let nextWriteIdx = 0;
  let downloadedBytes = 0;
  const reorderBuffer = new Map<number, Uint8Array>();

  const flushReady = async () => {
    while (reorderBuffer.has(nextWriteIdx)) {
      const chunk = reorderBuffer.get(nextWriteIdx)!;
      reorderBuffer.delete(nextWriteIdx);
      nextWriteIdx++;
      if (chunk.byteLength > 0) {
        await onChunk(chunk);
        downloadedBytes += chunk.byteLength;
        const speed = speedTracker.add(chunk.byteLength);
        const progress = actualTotalSize > 0 ? Math.min(100, (downloadedBytes / actualTotalSize) * 100) : 100;
        const eta = speed > 0 ? Math.max(0, actualTotalSize - downloadedBytes) / speed : null;
        useTransferStore.getState().updateTask(taskId, {
          transferredBytes: downloadedBytes,
          progress,
          speedBytesPerSec: speed,
          etaSeconds: eta,
        });
      }
    }
  };

  let writeLock: Promise<void> = Promise.resolve();
  const runWorker = async () => {
    while (true) {
      await waitIfDownloadPaused(ctrl);
      if (nextFetchIdx >= totalChunks) return;
      const idx = nextFetchIdx++;
      const offset = idx * MTPROTO_CHUNK_SIZE;
      const chunk = await fetchAlignedTelegramBytes(fileNode, offset, MTPROTO_CHUNK_SIZE);
      reorderBuffer.set(idx, chunk);
      writeLock = writeLock.then(() => flushReady());
      await writeLock;
    }
  };

  await Promise.all(Array.from({ length: workers }, () => runWorker()));
  await flushReady();
}

export async function enqueueVersionDownload(
  fileNode: FileNode,
  version: FileVersion
): Promise<void> {
  const versionAsNode: FileNode = {
    ...fileNode,
    name: `${fileNode.name} (v_${new Date(version.createdAt).toISOString().slice(0, 10)})`,
    messageId: version.messageId,
    chatId: version.chatId,
    size: version.size,
    sha256: version.sha256,
  };
  await enqueueFileDownload(versionAsNode);
}

export async function enqueueFileDownload(fileNode: FileNode): Promise<void> {
  const transferStore = useTransferStore.getState();

  if (fileNode.isEncrypted && !useSettingsStore.getState().e2eePassphrase) {
    const errTaskId = crypto.randomUUID();
    transferStore.addTask({
      id: errTaskId,
      fileName: fileNode.name,
      mimeType: fileNode.mimeType,
      size: fileNode.size,
      transferredBytes: 0,
      speedBytesPerSec: 0,
      etaSeconds: null,
      progress: 0,
      direction: 'download',
      status: 'error',
      folderId: fileNode.folderId,
      targetFileId: fileNode.id,
      isEncrypted: true,
      error: 'E2EE passphrase is not unlocked. Open Settings → Security to enter your passphrase.',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    return;
  }

  const taskId = crypto.randomUUID();
  const ctrl: DownloadController = {
    paused: false,
    cancelled: false,
    resumeWaiters: [],
  };
  downloadControllers.set(taskId, ctrl);

  const task: TransferTask = {
    id: taskId,
    fileName: fileNode.name,
    mimeType: fileNode.mimeType,
    size: fileNode.size,
    transferredBytes: 0,
    speedBytesPerSec: 0,
    etaSeconds: null,
    progress: 0,
    direction: 'download',
    status: 'active',
    folderId: fileNode.folderId,
    targetFileId: fileNode.id,
    isEncrypted: fileNode.isEncrypted,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  // Strategy 1: File System Access API (Chrome/Edge — direct disk streaming up to 4 GB)
  const showPicker = (
    window as unknown as {
      showSaveFilePicker?: (opts: { suggestedName: string }) => Promise<FileSystemFileHandle>;
    }
  ).showSaveFilePicker;

  if (typeof showPicker === 'function' && window.isSecureContext) {
    let writable: FileSystemWritableFileStream | null = null;
    try {
      const handle = await showPicker({ suggestedName: fileNode.name });
      transferStore.addTask(task);
      writable = await handle.createWritable();

      await runSequentialChunkDownload(fileNode, taskId, ctrl, async (chunk) => {
        const cleanCopy = new Uint8Array(chunk);
        await writable!.write(cleanCopy);
      });

      await writable.close();
      transferStore.updateTask(taskId, {
        status: 'completed',
        progress: 100,
        transferredBytes: fileNode.size,
        speedBytesPerSec: 0,
        etaSeconds: 0,
      });
    } catch (err) {
      if (writable) {
        try {
          await writable.abort();
        } catch {
          // ignore
        }
      }
      if ((err as DOMException)?.name === 'AbortError') {
        // User dismissed Save As dialog before starting
        downloadControllers.delete(taskId);
        return;
      }
      if (ctrl.cancelled || (err instanceof Error && err.message === 'TRANSFER_CANCELLED')) {
        downloadControllers.delete(taskId);
        return;
      }
      transferStore.addTask(task);
      transferStore.updateTask(taskId, {
        status: 'error',
        speedBytesPerSec: 0,
        etaSeconds: null,
        error: err instanceof Error ? err.message : 'Download failed',
      });
    } finally {
      downloadControllers.delete(taskId);
    }
    return;
  }

  // Strategy 2: Service Worker ReadableStream download (Firefox / Safari)
  const swReady = await isStreamServiceWorkerReady();
  if (swReady) {
    transferStore.addTask(task);
    activeSwDownloadTasks.set(taskId, fileNode);
    const link = document.createElement('a');
    link.href = `/sw-download/${encodeURIComponent(taskId)}`;
    link.download = fileNode.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    return;
  }

  // Strategy 3: In-memory Blob fallback for small files (< 64 MB) if SW unavailable
  transferStore.addTask(task);
  try {
    if (fileNode.size > 64 * 1024 * 1024) {
      throw new Error(
        'Large file downloads require HTTPS/localhost (Service Worker or File System Access API).'
      );
    }
    const parts: BlobPart[] = [];
    await runSequentialChunkDownload(fileNode, taskId, ctrl, async (chunk) => {
      parts.push(new Uint8Array(chunk));
    });
    const blob = new Blob(parts, { type: fileNode.mimeType || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileNode.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);

    transferStore.updateTask(taskId, {
      status: 'completed',
      progress: 100,
      transferredBytes: fileNode.size,
      speedBytesPerSec: 0,
      etaSeconds: 0,
    });
  } catch (err) {
    if (!ctrl.cancelled && !(err instanceof Error && err.message === 'TRANSFER_CANCELLED')) {
      transferStore.updateTask(taskId, {
        status: 'error',
        speedBytesPerSec: 0,
        etaSeconds: null,
        error: err instanceof Error ? err.message : 'Download failed',
      });
    }
  } finally {
    downloadControllers.delete(taskId);
  }
}

export async function fetchFilePreviewBlob(fileNode: FileNode): Promise<Blob> {
  const dummyCtrl: DownloadController = {
    paused: false,
    cancelled: false,
    resumeWaiters: [],
  };
  const parts: BlobPart[] = [];
  await runSequentialChunkDownload(fileNode, '__preview__', dummyCtrl, async (chunk) => {
    parts.push(new Uint8Array(chunk));
  });
  return new Blob(parts, { type: fileNode.mimeType || 'application/octet-stream' });
}

function createContentDispositionHeader(filename: string): string {
  const asciiFallback = filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(filename);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

async function createRangeStreamSource(
  fileNode: FileNode,
  rangeHeader: string | null,
  isDownloadAttachment: boolean,
  taskIdForProgress: string | null,
  signal: AbortSignal
): Promise<StreamChunkSource> {
  let totalSize = fileNode.size;
  if (!totalSize) {
    const desc = await resolveTelegramMediaDescriptor(fileNode);
    totalSize = desc.telegramSize;
  }

  const parsedRange = parseHttpRangeHeader(rangeHeader, totalSize);
  if ('unsatisfiable' in parsedRange) {
    const err = new Error('Range Not Satisfiable') as Error & {
      status: number;
      headers: Record<string, string>;
    };
    err.status = 416;
    err.headers = { 'Content-Range': `bytes */${totalSize}` };
    throw err;
  }

  const { start, end, isRangeRequest } = parsedRange;
  const contentLength = totalSize === 0 ? 0 : end - start + 1;

  const headers: Record<string, string> = {
    'Content-Type': fileNode.mimeType || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Content-Length': String(contentLength),
    'Cache-Control': 'no-store',
  };

  if (isRangeRequest) {
    headers['Content-Range'] = `bytes ${start}-${end}/${totalSize}`;
  }
  if (isDownloadAttachment) {
    headers['Content-Disposition'] = createContentDispositionHeader(fileNode.name);
  }

  if (totalSize === 0 || contentLength === 0) {
    return {
      status: isRangeRequest ? 206 : 200,
      headers,
      empty: true,
      nextChunk: async () => null,
    };
  }

  const speedTracker = new DownloadSpeedTracker();
  let bytesSent = 0;

  if (fileNode.isEncrypted) {
    const { key, chunkSize } = await resolveE2eeKeyForFile(fileNode, signal);
    let currentPlainChunkIdx = Math.floor(start / chunkSize);
    const lastPlainChunkIdx = Math.floor(end / chunkSize);
    let offsetInFirstChunk = start % chunkSize;

    return {
      status: isRangeRequest ? 206 : 200,
      statusText: isRangeRequest ? 'Partial Content' : 'OK',
      headers,
      nextChunk: async () => {
        if (signal.aborted || bytesSent >= contentLength || currentPlainChunkIdx > lastPlainChunkIdx) {
          if (taskIdForProgress && !signal.aborted && bytesSent >= contentLength) {
            useTransferStore.getState().updateTask(taskIdForProgress, {
              status: 'completed',
              progress: 100,
              transferredBytes: totalSize,
              speedBytesPerSec: 0,
              etaSeconds: 0,
            });
          }
          return null;
        }

        const idx = currentPlainChunkIdx++;
        const bounds = getEncryptedFrameByteBounds(idx, totalSize, chunkSize);
        const frame = await fetchTelegramByteRange(
          fileNode,
          bounds.start,
          bounds.endInclusive,
          signal
        );
        const plain = await decryptChunkFrame(key, idx, bounds.isFinal, frame);

        const sliceStart = offsetInFirstChunk;
        offsetInFirstChunk = 0;
        const maxTake = contentLength - bytesSent;
        const sliceEnd = Math.min(plain.byteLength, sliceStart + maxTake);
        const out = plain.slice(sliceStart, sliceEnd);

        bytesSent += out.byteLength;
        if (taskIdForProgress) {
          const speed = speedTracker.add(out.byteLength);
          const progress = Math.min(100, (bytesSent / totalSize) * 100);
          useTransferStore.getState().updateTask(taskIdForProgress, {
            transferredBytes: bytesSent,
            progress,
            speedBytesPerSec: speed,
            etaSeconds: speed > 0 ? Math.max(0, totalSize - bytesSent) / speed : null,
          });
        }
        return out;
      },
      onCancel: () => {
        if (taskIdForProgress && bytesSent < contentLength) {
          useTransferStore.getState().updateTask(taskIdForProgress, {
            status: 'cancelled',
            speedBytesPerSec: 0,
            etaSeconds: null,
          });
        }
        if (taskIdForProgress) {
          activeSwDownloadTasks.delete(taskIdForProgress);
          downloadControllers.delete(taskIdForProgress);
        }
      },
    };
  }

  // Plaintext Telegram streaming aligned on 512 KB boundaries
  let currentOffset = Math.floor(start / MTPROTO_CHUNK_SIZE) * MTPROTO_CHUNK_SIZE;
  let trimLeading = start - currentOffset;

  return {
    status: isRangeRequest ? 206 : 200,
    statusText: isRangeRequest ? 'Partial Content' : 'OK',
    headers,
    nextChunk: async () => {
      if (signal.aborted || bytesSent >= contentLength) {
        if (taskIdForProgress && !signal.aborted && bytesSent >= contentLength) {
          useTransferStore.getState().updateTask(taskIdForProgress, {
            status: 'completed',
            progress: 100,
            transferredBytes: totalSize,
            speedBytesPerSec: 0,
            etaSeconds: 0,
          });
          activeSwDownloadTasks.delete(taskIdForProgress);
          downloadControllers.delete(taskIdForProgress);
        }
        return null;
      }

      const chunk = await fetchAlignedTelegramBytes(
        fileNode,
        currentOffset,
        MTPROTO_CHUNK_SIZE,
        signal
      );
      if (chunk.byteLength === 0) {
        return null;
      }
      currentOffset += chunk.byteLength;

      const sliceStart = Math.min(trimLeading, chunk.byteLength);
      trimLeading = 0;
      const remaining = contentLength - bytesSent;
      const sliceEnd = Math.min(chunk.byteLength, sliceStart + remaining);
      const out = chunk.slice(sliceStart, sliceEnd);

      bytesSent += out.byteLength;
      if (taskIdForProgress) {
        const speed = speedTracker.add(out.byteLength);
        const progress = Math.min(100, (bytesSent / totalSize) * 100);
        useTransferStore.getState().updateTask(taskIdForProgress, {
          transferredBytes: bytesSent,
          progress,
          speedBytesPerSec: speed,
          etaSeconds: speed > 0 ? Math.max(0, totalSize - bytesSent) / speed : null,
        });
      }
      return out;
    },
    onCancel: () => {
      if (taskIdForProgress) {
        if (bytesSent < contentLength) {
          useTransferStore.getState().updateTask(taskIdForProgress, {
            status: 'cancelled',
            speedBytesPerSec: 0,
            etaSeconds: null,
          });
        }
        activeSwDownloadTasks.delete(taskIdForProgress);
        downloadControllers.delete(taskIdForProgress);
      }
    },
  };
}

export function registerStreamBridgeHandlers(): void {
  setStreamRequestHandler(async (ctx) => {
    if (ctx.mode === 'download') {
      const fileNode = activeSwDownloadTasks.get(ctx.id);
      if (!fileNode) {
        const err = new Error('Download task not found.') as Error & { status: number };
        err.status = 404;
        throw err;
      }
      return createRangeStreamSource(fileNode, ctx.rangeHeader, true, ctx.id, ctx.signal);
    }

    const fromStore = useDriveStore.getState().files.find((f) => f.id === ctx.id);
    const fileNode = fromStore ?? (await db.files.get(ctx.id));
    if (!fileNode) {
      const err = new Error('File not found in drive manifest.') as Error & { status: number };
      err.status = 404;
      throw err;
    }

    return createRangeStreamSource(fileNode, ctx.rangeHeader, false, null, ctx.signal);
  });

  void ensureStreamServiceWorker();
}
