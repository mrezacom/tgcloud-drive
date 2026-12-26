import { AsyncZipDeflate, Zip, ZipPassThrough } from 'fflate';
import { useDriveStore } from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { useTransferStore } from '../../store/useTransferStore';
import type { FileNode, FolderNode } from '../../types/drive';
import { getExtension } from '../../utils/format';
import { fetchTelegramByteRange, resolveTelegramMediaDescriptor } from '../telegram/downloader';
import {
  E2EE_HEADER_SIZE,
  decryptChunkFrame,
  deriveAesGcmKey,
  getEncryptedFrameByteBounds,
  parseE2eeHeader,
} from '../telegram/crypto';

const ALREADY_COMPRESSED_EXT = new Set([
  'mp4', 'm4v', 'mkv', 'mov', 'avi', 'webm',
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'avif',
  'mp3', 'aac', 'ogg', 'opus', 'flac', 'm4a',
  'zip', 'rar', '7z', 'gz', 'bz2', 'xz', 'zst',
]);

const MTPROTO_CHUNK_SIZE = 512 * 1024;

interface ZipJobController {
  cancelled: boolean;
}

const activeZipJobs = new Map<string, ZipJobController>();

export function cancelZipArchiveJob(taskId: string): void {
  const ctrl = activeZipJobs.get(taskId);
  if (!ctrl) return;
  ctrl.cancelled = true;
  useTransferStore.getState().updateTask(taskId, {
    status: 'cancelled',
    speedBytesPerSec: 0,
    etaSeconds: null,
  });
}

export interface CollectedFolderEntry {
  file: FileNode;
  archivePath: string;
}

export function collectFolderZipEntries(
  rootFolder: FolderNode,
  folders: FolderNode[],
  files: FileNode[]
): {
  entries: CollectedFolderEntry[];
  totalBytes: number;
  skippedEncryptedLocked: number;
  storeOnlyMediaCount: number;
} {
  const e2eePassphrase = useSettingsStore.getState().e2eePassphrase;
  const activeFolders = folders.filter((f) => !f.trashed);
  const activeFiles = files.filter((f) => !f.trashed);

  const entries: CollectedFolderEntry[] = [];
  const usedPaths = new Set<string>();
  let totalBytes = 0;
  let skippedEncryptedLocked = 0;
  let storeOnlyMediaCount = 0;

  const dedupePath = (rawPath: string): string => {
    if (!usedPaths.has(rawPath)) {
      usedPaths.add(rawPath);
      return rawPath;
    }
    const dot = rawPath.lastIndexOf('.');
    const base = dot > 0 ? rawPath.slice(0, dot) : rawPath;
    const ext = dot > 0 ? rawPath.slice(dot) : '';
    let counter = 1;
    while (usedPaths.has(`${base} (${counter})${ext}`)) counter++;
    const unique = `${base} (${counter})${ext}`;
    usedPaths.add(unique);
    return unique;
  };

  const walk = (folderId: string, prefixPath: string) => {
    const childFiles = activeFiles.filter((f) => f.folderId === folderId);
    for (const file of childFiles) {
      if (file.isEncrypted && !e2eePassphrase) {
        skippedEncryptedLocked++;
        continue;
      }
      const ext = getExtension(file.name);
      if (ALREADY_COMPRESSED_EXT.has(ext)) {
        storeOnlyMediaCount++;
      }
      const safeName = file.name.replace(/[\\/:*?"<>|]/g, '_');
      const archivePath = dedupePath(`${prefixPath}/${safeName}`);
      entries.push({ file, archivePath });
      totalBytes += file.size;
    }

    const childFolders = activeFolders.filter((f) => f.parentId === folderId);
    for (const sub of childFolders) {
      const safeDir = sub.name.replace(/[\\/:*?"<>|]/g, '_');
      walk(sub.id, `${prefixPath}/${safeDir}`);
    }
  };

  const safeRoot = rootFolder.name.replace(/[\\/:*?"<>|]/g, '_');
  walk(rootFolder.id, safeRoot);

  return { entries, totalBytes, skippedEncryptedLocked, storeOnlyMediaCount };
}

async function streamTelegramFileIntoZip(
  fileNode: FileNode,
  zipEntry: AsyncZipDeflate | ZipPassThrough,
  ctrl: ZipJobController,
  onBytes: (n: number) => void
): Promise<void> {
  if (fileNode.size === 0 && !fileNode.isEncrypted) {
    zipEntry.push(new Uint8Array(0), true);
    return;
  }

  if (fileNode.isEncrypted) {
    const passphrase = useSettingsStore.getState().e2eePassphrase;
    if (!passphrase) {
      throw new Error(`E2EE passphrase required for "${fileNode.name}".`);
    }
    const header = await fetchTelegramByteRange(fileNode, 0, E2EE_HEADER_SIZE - 1);
    const parsed = parseE2eeHeader(header);
    const key = await deriveAesGcmKey(passphrase, parsed.salt);
    const totalChunks = Math.max(1, Math.ceil(fileNode.size / parsed.chunkSize));

    for (let i = 0; i < totalChunks; i++) {
      if (ctrl.cancelled) throw new Error('TRANSFER_CANCELLED');
      const bounds = getEncryptedFrameByteBounds(i, fileNode.size, parsed.chunkSize);
      const frame = await fetchTelegramByteRange(
        fileNode,
        bounds.start,
        bounds.endInclusive
      );
      const plain = await decryptChunkFrame(key, i, bounds.isFinal, frame);
      const isLast = i === totalChunks - 1;
      zipEntry.push(plain, isLast);
      onBytes(plain.byteLength);
    }
    return;
  }

  const desc = await resolveTelegramMediaDescriptor(fileNode);
  const actualTotal = fileNode.size || desc.telegramSize;
  const totalChunks = Math.max(1, Math.ceil(actualTotal / MTPROTO_CHUNK_SIZE));

  for (let i = 0; i < totalChunks; i++) {
    if (ctrl.cancelled) throw new Error('TRANSFER_CANCELLED');
    const start = i * MTPROTO_CHUNK_SIZE;
    const end = Math.min(actualTotal - 1, start + MTPROTO_CHUNK_SIZE - 1);
    const chunk = await fetchTelegramByteRange(fileNode, start, end);
    const isLast = i === totalChunks - 1;
    zipEntry.push(chunk, isLast);
    onBytes(chunk.byteLength);
  }
}

export async function exportFolderAsZip(folder: FolderNode): Promise<void> {
  const { folders, files } = useDriveStore.getState();
  const transferStore = useTransferStore.getState();
  const { entries, totalBytes } = collectFolderZipEntries(folder, folders, files);

  const zipFilename = `${folder.name.replace(/[\\/:*?"<>|]/g, '_') || 'archive'}.zip`;
  const taskId = crypto.randomUUID();
  const ctrl: ZipJobController = { cancelled: false };
  activeZipJobs.set(taskId, ctrl);

  const showPicker = (
    window as unknown as {
      showSaveFilePicker?: (opts: { suggestedName: string }) => Promise<FileSystemFileHandle>;
    }
  ).showSaveFilePicker;

  let writable: FileSystemWritableFileStream | null = null;
  const fallbackChunks: BlobPart[] = [];

  if (typeof showPicker === 'function' && window.isSecureContext) {
    try {
      const handle = await showPicker({ suggestedName: zipFilename });
      writable = await handle.createWritable();
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') {
        activeZipJobs.delete(taskId);
        return;
      }
      writable = null;
    }
  }

  transferStore.addTask({
    id: taskId,
    fileName: zipFilename,
    mimeType: 'application/zip',
    size: totalBytes,
    transferredBytes: 0,
    speedBytesPerSec: 0,
    etaSeconds: null,
    progress: 0,
    direction: 'download',
    status: 'active',
    folderId: folder.id,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });

  try {
    let writeChain: Promise<void> = Promise.resolve();
    let zipFinishedResolve!: () => void;
    let zipFinishedReject!: (err: Error) => void;
    const zipDonePromise = new Promise<void>((resolve, reject) => {
      zipFinishedResolve = resolve;
      zipFinishedReject = reject;
    });

    const zip = new Zip((err, chunk, final) => {
      if (err) {
        zipFinishedReject(err);
        return;
      }
      if (writable) {
        const copy = new Uint8Array(chunk);
        writeChain = writeChain.then(() => writable!.write(copy));
      } else if (chunk.byteLength > 0) {
        fallbackChunks.push(new Uint8Array(chunk));
      }
      if (final) {
        writeChain.then(zipFinishedResolve, zipFinishedReject);
      }
    });

    let archivedBytes = 0;
    const startedAt = performance.now();

    for (const entry of entries) {
      if (ctrl.cancelled) throw new Error('TRANSFER_CANCELLED');

      const ext = getExtension(entry.file.name);
      const useStoreOnly = ALREADY_COMPRESSED_EXT.has(ext);
      const zipInput = useStoreOnly
        ? new ZipPassThrough(entry.archivePath)
        : new AsyncZipDeflate(entry.archivePath, { level: 6 });

      zip.add(zipInput);

      await streamTelegramFileIntoZip(entry.file, zipInput, ctrl, (bytesCount) => {
        archivedBytes += bytesCount;
        const elapsedSec = Math.max(0.2, (performance.now() - startedAt) / 1000);
        const speed = archivedBytes / elapsedSec;
        const progress =
          totalBytes > 0 ? Math.min(99, (archivedBytes / totalBytes) * 100) : 99;
        useTransferStore.getState().updateTask(taskId, {
          transferredBytes: archivedBytes,
          progress,
          speedBytesPerSec: speed,
          etaSeconds: speed > 0 ? Math.max(0, totalBytes - archivedBytes) / speed : null,
        });
      });
    }

    zip.end();
    await zipDonePromise;

    if (writable) {
      await writable.close();
    } else {
      const blob = new Blob(fallbackChunks, { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = zipFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }

    useTransferStore.getState().updateTask(taskId, {
      status: 'completed',
      progress: 100,
      transferredBytes: totalBytes,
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
    if (ctrl.cancelled || (err instanceof Error && err.message === 'TRANSFER_CANCELLED')) {
      return;
    }
    useTransferStore.getState().updateTask(taskId, {
      status: 'error',
      speedBytesPerSec: 0,
      etaSeconds: null,
      error: err instanceof Error ? err.message : 'ZIP export failed',
    });
  } finally {
    activeZipJobs.delete(taskId);
  }
}
