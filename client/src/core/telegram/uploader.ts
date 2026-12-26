import bigInt from 'big-integer';
import { Api, errors } from 'telegram';
import { generateRandomLong } from 'telegram/Helpers';
import { useDriveStore } from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { useTransferStore } from '../../store/useTransferStore';
import type { FileNode } from '../../types/drive';
import type { TransferTask } from '../../types/transfer';
import { guessMimeType } from '../../utils/format';
import {
  addNewVersionToFile,
  addUploadedFileToManifest,
  createFolder,
} from '../db/manifestSync';
import { evaluateAutoSortRules } from '../rules/autoSort';
import { getTelegramClient, resolvePeerEntity, withFloodWaitRetry } from './client';
import {
  E2EE_CHUNK_SIZE,
  StreamingSha256,
  computeSha256Hex,
  createE2eeHeader,
  deriveAesGcmKey,
  encryptChunkFrame,
  generateSalt,
  getEncryptedTotalSize,
  toBase64,
} from './crypto';
import { useDuplicatePromptStore, type DuplicateResolution } from './uploadFlow';

const MTPROTO_PART_SIZE = 512 * 1024; // 512 KiB
const BIG_FILE_THRESHOLD = 10 * 1024 * 1024; // 10 MB
const PREUPLOAD_HASH_MAX_BYTES = 256 * 1024 * 1024; // 256 MB

interface UploadController {
  paused: boolean;
  cancelled: boolean;
  abortController: AbortController;
  resumeWaiters: Array<() => void>;
}

const uploadControllers = new Map<string, UploadController>();
const uploadQueue: Array<() => Promise<void>> = [];
let activeUploadFiles = 0;
const MAX_CONCURRENT_FILES = 2;

function pumpUploadQueue(): void {
  while (activeUploadFiles < MAX_CONCURRENT_FILES && uploadQueue.length > 0) {
    const job = uploadQueue.shift();
    if (!job) break;
    activeUploadFiles++;
    void job().finally(() => {
      activeUploadFiles--;
      pumpUploadQueue();
    });
  }
}

export function pauseUpload(taskId: string): void {
  const ctrl = uploadControllers.get(taskId);
  if (!ctrl || ctrl.cancelled) return;
  ctrl.paused = true;
  useTransferStore.getState().updateTask(taskId, {
    status: 'paused',
    speedBytesPerSec: 0,
    etaSeconds: null,
  });
}

export function resumeUpload(taskId: string): void {
  const ctrl = uploadControllers.get(taskId);
  if (!ctrl || ctrl.cancelled) return;
  ctrl.paused = false;
  useTransferStore.getState().updateTask(taskId, { status: 'active' });
  const waiters = ctrl.resumeWaiters.splice(0);
  for (const resolve of waiters) resolve();
}

export function cancelUpload(taskId: string): void {
  const ctrl = uploadControllers.get(taskId);
  if (!ctrl) return;
  ctrl.cancelled = true;
  ctrl.paused = false;
  ctrl.abortController.abort();
  const waiters = ctrl.resumeWaiters.splice(0);
  for (const resolve of waiters) resolve();
  useTransferStore.getState().updateTask(taskId, {
    status: 'cancelled',
    speedBytesPerSec: 0,
    etaSeconds: null,
  });
}

async function waitIfPaused(ctrl: UploadController): Promise<void> {
  while (ctrl.paused && !ctrl.cancelled) {
    await new Promise<void>((resolve) => {
      ctrl.resumeWaiters.push(resolve);
    });
  }
  if (ctrl.cancelled) {
    throw new Error('TRANSFER_CANCELLED');
  }
}

async function generateMediaThumbnailAndMetadata(
  file: File,
  mimeType: string
): Promise<{
  thumbBytes: Uint8Array | null;
  width?: number;
  height?: number;
  duration?: number;
}> {
  if (mimeType.startsWith('image/') && !mimeType.includes('svg')) {
    try {
      const bitmap = await createImageBitmap(file);
      const maxDim = 320;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, w, h);
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', 0.72)
        );
        bitmap.close();
        if (blob) {
          return {
            thumbBytes: new Uint8Array(await blob.arrayBuffer()),
            width: bitmap.width,
            height: bitmap.height,
          };
        }
      }
      bitmap.close();
    } catch {
      return { thumbBytes: null };
    }
  }

  if (mimeType.startsWith('video/')) {
    try {
      const url = URL.createObjectURL(file);
      const result = await new Promise<{
        thumbBytes: Uint8Array | null;
        width?: number;
        height?: number;
        duration?: number;
      }>((resolve) => {
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.muted = true;
        video.playsInline = true;
        let done = false;

        const finish = (res: {
          thumbBytes: Uint8Array | null;
          width?: number;
          height?: number;
          duration?: number;
        }) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          URL.revokeObjectURL(url);
          video.removeAttribute('src');
          video.load();
          resolve(res);
        };

        const timer = setTimeout(() => finish({ thumbBytes: null }), 3500);

        video.onloadedmetadata = () => {
          const seekTo =
            Number.isFinite(video.duration) && video.duration > 1 ? 1.0 : 0.05;
          try {
            video.currentTime = seekTo;
          } catch {
            finish({
              thumbBytes: null,
              width: video.videoWidth || undefined,
              height: video.videoHeight || undefined,
              duration: Number.isFinite(video.duration) ? video.duration : undefined,
            });
          }
        };

        video.onseeked = () => {
          const vw = video.videoWidth || 320;
          const vh = video.videoHeight || 240;
          const scale = Math.min(1, 320 / Math.max(vw, vh));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(vw * scale));
          canvas.height = Math.max(1, Math.round(vh * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            finish({
              thumbBytes: null,
              width: vw,
              height: vh,
              duration: Number.isFinite(video.duration) ? video.duration : undefined,
            });
            return;
          }
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(
            async (blob) => {
              const thumbBytes = blob ? new Uint8Array(await blob.arrayBuffer()) : null;
              finish({
                thumbBytes,
                width: vw,
                height: vh,
                duration: Number.isFinite(video.duration) ? video.duration : undefined,
              });
            },
            'image/jpeg',
            0.72
          );
        };

        video.onerror = () => finish({ thumbBytes: null });
        video.src = url;
      });
      return result;
    } catch {
      return { thumbBytes: null };
    }
  }

  return { thumbBytes: null };
}

class SpeedTracker {
  private samples: Array<{ t: number; bytes: number }> = [];
  private total = 0;

  add(bytes: number): { speed: number; total: number } {
    const now = performance.now();
    this.total += bytes;
    this.samples.push({ t: now, bytes });
    const cutoff = now - 3000;
    while (this.samples.length > 0 && this.samples[0]!.t < cutoff) {
      this.samples.shift();
    }
    if (this.samples.length === 0) return { speed: 0, total: this.total };
    const spanSec = Math.max(0.25, (now - this.samples[0]!.t) / 1000);
    const windowBytes = this.samples.reduce((acc, s) => acc + s.bytes, 0);
    return { speed: windowBytes / spanSec, total: this.total };
  }
}

async function uploadSinglePartWithRetry(
  tgFileId: bigInt.BigInteger,
  partIndex: number,
  totalParts: number,
  isLarge: boolean,
  partBytes: Uint8Array,
  ctrl: UploadController
): Promise<void> {
  const client = getTelegramClient();
  if (!client) throw new Error('Telegram client is disconnected.');

  let attempts = 0;
  while (true) {
    await waitIfPaused(ctrl);
    try {
      const sender = await client.getSender(client.session.dcId);
      const req = isLarge
        ? new Api.upload.SaveBigFilePart({
            fileId: tgFileId,
            filePart: partIndex,
            fileTotalParts: totalParts,
            bytes: Buffer.from(partBytes),
          })
        : new Api.upload.SaveFilePart({
            fileId: tgFileId,
            filePart: partIndex,
            bytes: Buffer.from(partBytes),
          });
      await sender.send(req);
      return;
    } catch (err) {
      if (ctrl.cancelled) throw new Error('TRANSFER_CANCELLED');
      if (err instanceof errors.FloodWaitError) {
        await new Promise((r) => setTimeout(r, err.seconds * 1000));
        continue;
      }
      attempts++;
      if (attempts >= 6) throw err;
      await new Promise((r) => setTimeout(r, Math.min(4000, attempts * 600)));
    }
  }
}

async function executeUploadTask(
  taskId: string,
  file: File,
  folderId: string | null,
  replaceExistingFileId?: string
): Promise<void> {
  const ctrl = uploadControllers.get(taskId);
  if (!ctrl || ctrl.cancelled) return;

  const transferStore = useTransferStore.getState();
  const settings = useSettingsStore.getState();
  const client = getTelegramClient();
  const activeVault = useDriveStore.getState().activeVault;

  if (!client || !activeVault) {
    transferStore.updateTask(taskId, {
      status: 'error',
      error: 'Telegram vault is not connected.',
    });
    return;
  }

  const useE2ee = settings.e2eeEnabled;
  const passphrase = settings.e2eePassphrase;

  if (useE2ee && !passphrase) {
    transferStore.updateTask(taskId, {
      status: 'error',
      error: 'E2EE is enabled, but your passphrase is not unlocked in Settings.',
    });
    return;
  }

  if (!useE2ee && file.size === 0) {
    transferStore.updateTask(taskId, {
      status: 'error',
      error: 'Telegram rejects empty 0-byte uploads unless client E2EE is enabled.',
    });
    return;
  }

  transferStore.updateTask(taskId, { status: 'active' });

  try {
    const mimeType = file.type || guessMimeType(file.name);
    const totalUploadBytes = useE2ee
      ? getEncryptedTotalSize(file.size, E2EE_CHUNK_SIZE)
      : file.size;

    const isLarge = totalUploadBytes > BIG_FILE_THRESHOLD;
    const totalParts = Math.max(1, Math.ceil(totalUploadBytes / MTPROTO_PART_SIZE));
    const tgFileId = bigInt.randBetween(
      '-9223372036854775807',
      '9223372036854775807'
    );

    const hasher = new StreamingSha256();
    const speedTracker = new SpeedTracker();
    const workersCount = Math.min(settings.uploadWorkers, totalParts);

    let salt: Uint8Array | null = null;
    let aesKey: CryptoKey | null = null;
    let stagingBuf: Uint8Array = new Uint8Array(0);

    if (useE2ee && passphrase) {
      salt = generateSalt();
      aesKey = await deriveAesGcmKey(passphrase, salt);
      stagingBuf = createE2eeHeader(salt, E2EE_CHUNK_SIZE);
    }

    await client.getSender(client.session.dcId);

    const appendToStaging = (chunk: Uint8Array) => {
      const merged = new Uint8Array(stagingBuf.byteLength + chunk.byteLength);
      merged.set(stagingBuf, 0);
      merged.set(chunk, stagingBuf.byteLength);
      stagingBuf = merged;
    };

    let nextPlainOffset = 0;
    let nextEncryptChunkIdx = 0;
    let emittedPartIndex = 0;
    const totalPlainChunks = Math.max(1, Math.ceil(file.size / E2EE_CHUNK_SIZE));
    let plainFinished = false;

    const produceNextPart = async (): Promise<{
      partIndex: number;
      bytes: Uint8Array;
    } | null> => {
      if (emittedPartIndex >= totalParts) return null;

      if (!useE2ee) {
        const start = emittedPartIndex * MTPROTO_PART_SIZE;
        const end = Math.min(file.size, start + MTPROTO_PART_SIZE);
        const raw = new Uint8Array(await file.slice(start, end).arrayBuffer());
        hasher.update(raw);
        const partIndex = emittedPartIndex++;
        return { partIndex, bytes: raw };
      }

      while (stagingBuf.byteLength < MTPROTO_PART_SIZE && !plainFinished) {
        if (file.size === 0) {
          const encrypted = await encryptChunkFrame(aesKey!, 0, true, new Uint8Array(0));
          appendToStaging(encrypted);
          plainFinished = true;
          break;
        }
        const sliceEnd = Math.min(file.size, nextPlainOffset + E2EE_CHUNK_SIZE);
        const plainChunk = new Uint8Array(
          await file.slice(nextPlainOffset, sliceEnd).arrayBuffer()
        );
        hasher.update(plainChunk);
        const isFinal = nextEncryptChunkIdx === totalPlainChunks - 1;
        const encryptedFrame = await encryptChunkFrame(
          aesKey!,
          nextEncryptChunkIdx,
          isFinal,
          plainChunk
        );
        appendToStaging(encryptedFrame);
        nextPlainOffset = sliceEnd;
        nextEncryptChunkIdx++;
        if (nextPlainOffset >= file.size) {
          plainFinished = true;
        }
      }

      const takeLen = Math.min(MTPROTO_PART_SIZE, stagingBuf.byteLength);
      const outBytes = stagingBuf.slice(0, takeLen);
      stagingBuf = stagingBuf.slice(takeLen);
      const partIndex = emittedPartIndex++;
      return { partIndex, bytes: outBytes };
    };

    let produceLock: Promise<void> = Promise.resolve();
    const acquireNextPart = () => {
      const nextPromise = produceLock.then(() => produceNextPart());
      produceLock = nextPromise.then(
        () => undefined,
        () => undefined
      );
      return nextPromise;
    };

    let bytesConfirmed = 0;

    const runWorker = async () => {
      while (true) {
        await waitIfPaused(ctrl);
        const item = await acquireNextPart();
        if (!item) return;

        await uploadSinglePartWithRetry(
          tgFileId,
          item.partIndex,
          totalParts,
          isLarge,
          item.bytes,
          ctrl
        );

        bytesConfirmed += item.bytes.byteLength;
        const { speed } = speedTracker.add(item.bytes.byteLength);
        const progress = Math.min(99, (bytesConfirmed / totalUploadBytes) * 100);
        const remainingBytes = Math.max(0, totalUploadBytes - bytesConfirmed);
        const eta = speed > 0 ? remainingBytes / speed : null;

        useTransferStore.getState().updateTask(taskId, {
          transferredBytes: Math.min(
            file.size,
            Math.round((bytesConfirmed / totalUploadBytes) * file.size)
          ),
          progress,
          speedBytesPerSec: speed,
          etaSeconds: eta,
        });
      }
    };

    await Promise.all(Array.from({ length: workersCount }, () => runWorker()));

    if (ctrl.cancelled) {
      throw new Error('TRANSFER_CANCELLED');
    }

    const sha256 = hasher.digestHex();
    const telegramFileName = useE2ee ? `${file.name}.tgce` : file.name;

    const inputFile = isLarge
      ? new Api.InputFileBig({
          id: tgFileId,
          parts: totalParts,
          name: telegramFileName,
        })
      : new Api.InputFile({
          id: tgFileId,
          parts: totalParts,
          name: telegramFileName,
          md5Checksum: '',
        });

    let inputThumb: Api.InputFile | undefined;
    const attributes: Api.TypeDocumentAttribute[] = [
      new Api.DocumentAttributeFilename({ fileName: telegramFileName }),
    ];

    if (!useE2ee) {
      const meta = await generateMediaThumbnailAndMetadata(file, mimeType);
      if (meta.thumbBytes && meta.thumbBytes.byteLength > 0) {
        const thumbId = bigInt.randBetween(
          '-9223372036854775807',
          '9223372036854775807'
        );
        await client.invoke(
          new Api.upload.SaveFilePart({
            fileId: thumbId,
            filePart: 0,
            bytes: Buffer.from(meta.thumbBytes),
          })
        );
        inputThumb = new Api.InputFile({
          id: thumbId,
          parts: 1,
          name: 'thumb.jpg',
          md5Checksum: '',
        });
      }
      if (mimeType.startsWith('video/')) {
        attributes.push(
          new Api.DocumentAttributeVideo({
            supportsStreaming:
              mimeType === 'video/mp4' ||
              mimeType === 'video/webm' ||
              mimeType === 'video/quicktime',
            duration: meta.duration ?? 0,
            w: meta.width ?? 1280,
            h: meta.height ?? 720,
          })
        );
      } else if (mimeType.startsWith('audio/')) {
        attributes.push(
          new Api.DocumentAttributeAudio({
            duration: 0,
            title: file.name.replace(/\.[^/.]+$/, ''),
          })
        );
      }
    }

    const peer = await resolvePeerEntity(activeVault.id);
    const localNodeId = replaceExistingFileId || crypto.randomUUID();
    const captionTag = useE2ee
      ? `#tgcloud #tgcloud_e2ee | ${file.name} | ${localNodeId}`
      : `#tgcloud | ${file.name} | ${localNodeId}`;

    const sendMediaReq = new Api.messages.SendMedia({
      peer,
      media: new Api.InputMediaUploadedDocument({
        file: inputFile,
        thumb: inputThumb,
        mimeType: useE2ee ? 'application/octet-stream' : mimeType,
        forceFile: true,
        attributes,
      }),
      message: captionTag,
      silent: true,
      randomId: generateRandomLong(true),
    });

    const updates = await withFloodWaitRetry(() => client.invoke(sendMediaReq));
    const sentMsg = await (
      client as unknown as {
        _getResponseMessage: (
          req: unknown,
          res: unknown,
          entity: unknown
        ) => Promise<Api.Message>;
      }
    )._getResponseMessage(sendMediaReq, updates, peer);

    const dcId =
      sentMsg?.media instanceof Api.MessageMediaDocument &&
      sentMsg.media.document instanceof Api.Document
        ? sentMsg.media.document.dcId
        : client.session.dcId;

    if (replaceExistingFileId) {
      await addNewVersionToFile(replaceExistingFileId, {
        messageId: sentMsg.id,
        chatId: activeVault.id,
        size: file.size,
        mimeType,
        dcId,
        sha256,
        isEncrypted: useE2ee,
        encryptionSalt: salt ? toBase64(salt) : undefined,
      });
    } else {
      const now = Date.now();
      const fileNode: FileNode = {
        id: localNodeId,
        name: file.name,
        folderId,
        size: file.size,
        mimeType,
        messageId: sentMsg.id,
        chatId: activeVault.id,
        dcId,
        sha256,
        isEncrypted: useE2ee,
        encryptionSalt: salt ? toBase64(salt) : undefined,
        starred: false,
        trashed: false,
        createdAt: now,
        updatedAt: now,
      };
      await addUploadedFileToManifest(fileNode);
    }

    useTransferStore.getState().updateTask(taskId, {
      status: 'completed',
      transferredBytes: file.size,
      progress: 100,
      speedBytesPerSec: 0,
      etaSeconds: 0,
      targetFileId: localNodeId,
    });
  } catch (err) {
    if (ctrl.cancelled || (err instanceof Error && err.message === 'TRANSFER_CANCELLED')) {
      return;
    }
    useTransferStore.getState().updateTask(taskId, {
      status: 'error',
      speedBytesPerSec: 0,
      etaSeconds: null,
      error: err instanceof Error ? err.message : 'Upload failed',
    });
  } finally {
    uploadControllers.delete(taskId);
  }
}

function queueUploadJob(
  file: File,
  folderId: string | null,
  replaceExistingFileId?: string
): void {
  const settings = useSettingsStore.getState();
  const taskId = crypto.randomUUID();
  const ctrl: UploadController = {
    paused: false,
    cancelled: false,
    abortController: new AbortController(),
    resumeWaiters: [],
  };
  uploadControllers.set(taskId, ctrl);

  const task: TransferTask = {
    id: taskId,
    fileName: file.name,
    mimeType: file.type || guessMimeType(file.name),
    size: file.size,
    transferredBytes: 0,
    speedBytesPerSec: 0,
    etaSeconds: null,
    progress: 0,
    direction: 'upload',
    status: 'queued',
    folderId,
    targetFileId: replaceExistingFileId,
    isEncrypted: settings.e2eeEnabled,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  useTransferStore.getState().addTask(task);
  uploadQueue.push(() =>
    executeUploadTask(taskId, file, folderId, replaceExistingFileId)
  );
  pumpUploadQueue();
}

async function resolveAutoSortTargetFolder(
  file: File,
  explicitFolderId: string | null
): Promise<string | null> {
  const settings = useSettingsStore.getState();
  if (!settings.autoApplyRulesOnUpload || explicitFolderId !== null) {
    return explicitFolderId;
  }

  const drive = useDriveStore.getState();
  const matched = evaluateAutoSortRules(
    {
      name: file.name,
      mimeType: file.type || guessMimeType(file.name),
      size: file.size,
      isEncrypted: settings.e2eeEnabled,
    },
    drive.autoSortRules
  );

  if (!matched) return explicitFolderId;

  if (
    matched.targetFolderId &&
    drive.folders.some((f) => !f.trashed && f.id === matched.targetFolderId)
  ) {
    return matched.targetFolderId;
  }

  if (matched.targetFolderName && matched.targetFolderName.trim()) {
    const cleanName = matched.targetFolderName.trim();
    const existing = drive.folders.find(
      (f) =>
        !f.trashed &&
        f.parentId === null &&
        f.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (existing) return existing.id;
    if (matched.autoCreateFolder !== false) {
      const created = await createFolder(cleanName, null);
      return created.id;
    }
  }

  return explicitFolderId;
}

export function enqueueNewFileVersion(existingFile: FileNode, file: File): void {
  queueUploadJob(file, existingFile.folderId, existingFile.id);
}

export async function enqueueFilesUpload(
  files: File[],
  folderId: string | null,
  options?: { skipDuplicateCheck?: boolean }
): Promise<void> {
  if (files.length === 0) return;

  let batchAction: DuplicateResolution | null = null;

  for (const file of files) {
    const destinationFolderId = await resolveAutoSortTargetFolder(file, folderId);

    if (!options?.skipDuplicateCheck) {
      const activeFiles = useDriveStore
        .getState()
        .files.filter((f) => !f.trashed);

      let sha256: string | undefined;
      if (file.size <= PREUPLOAD_HASH_MAX_BYTES) {
        try {
          sha256 = await computeSha256Hex(file);
        } catch {
          sha256 = undefined;
        }
      }

      const exactHashMatch = sha256
        ? activeFiles.find((f) => f.sha256 && f.sha256 === sha256)
        : undefined;
      const sameFolderNameMatch = activeFiles.find(
        (f) =>
          f.folderId === destinationFolderId &&
          f.name.toLowerCase() === file.name.toLowerCase()
      );
      const nameSizeMatch = activeFiles.find(
        (f) => f.name.toLowerCase() === file.name.toLowerCase() && f.size === file.size
      );

      const match = exactHashMatch ?? sameFolderNameMatch ?? nameSizeMatch;
      if (match) {
        const matchKind = exactHashMatch
          ? 'sha256'
          : sameFolderNameMatch
          ? 'same_name_folder'
          : 'name_size';

        let decision = batchAction;
        if (!decision) {
          const promptRes = await useDuplicatePromptStore.getState().enqueuePrompt({
            file,
            targetFolderId: destinationFolderId,
            existingFile: match,
            matchKind,
            sha256,
          });
          decision = promptRes.action;
          if (promptRes.applyToAll) {
            batchAction = promptRes.action;
          }
        }

        if (decision === 'skip') {
          continue;
        }
        if (decision === 'new_version') {
          queueUploadJob(file, match.folderId, match.id);
          continue;
        }
      }
    }

    queueUploadJob(file, destinationFolderId);
  }
}

function readEntryFiles(entry: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = entry.createReader();
  return new Promise((resolve, reject) => {
    const all: FileSystemEntry[] = [];
    const readBatch = () => {
      reader.readEntries(
        (batch) => {
          if (batch.length === 0) {
            resolve(all);
          } else {
            all.push(...batch);
            readBatch();
          }
        },
        reject
      );
    };
    readBatch();
  });
}

function getFileFromEntry(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => {
    entry.file(resolve, reject);
  });
}

async function processDroppedEntry(
  entry: FileSystemEntry,
  parentFolderId: string | null
): Promise<void> {
  if (entry.isFile) {
    const file = await getFileFromEntry(entry as FileSystemFileEntry);
    await enqueueFilesUpload([file], parentFolderId);
    return;
  }

  if (entry.isDirectory) {
    const created = await createFolder(entry.name, parentFolderId);
    const children = await readEntryFiles(entry as FileSystemDirectoryEntry);
    for (const child of children) {
      await processDroppedEntry(child, created.id);
    }
  }
}

export async function enqueueDroppedDataTransfer(
  dataTransfer: DataTransfer,
  targetFolderId: string | null
): Promise<void> {
  const items = dataTransfer.items;
  if (items && items.length > 0) {
    const entries: FileSystemEntry[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || item.kind !== 'file') continue;
      const entry = item.webkitGetAsEntry?.();
      if (entry) entries.push(entry);
    }
    if (entries.length > 0) {
      for (const entry of entries) {
        await processDroppedEntry(entry, targetFolderId);
      }
      return;
    }
  }

  if (dataTransfer.files && dataTransfer.files.length > 0) {
    await enqueueFilesUpload(Array.from(dataTransfer.files), targetFolderId);
  }
}

export async function enqueueDirectoryInputFiles(
  fileList: FileList,
  rootFolderId: string | null
): Promise<void> {
  const folderMap = new Map<string, string>();
  const ensureFolderPath = async (segments: string[]): Promise<string | null> => {
    let parentId = rootFolderId;
    let accumPath = '';
    for (const seg of segments) {
      accumPath = accumPath ? `${accumPath}/${seg}` : seg;
      const existing = folderMap.get(accumPath);
      if (existing) {
        parentId = existing;
      } else {
        const created = await createFolder(seg, parentId);
        folderMap.set(accumPath, created.id);
        parentId = created.id;
      }
    }
    return parentId;
  };

  for (const file of Array.from(fileList)) {
    const relPath =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    const parts = relPath.split('/').filter(Boolean);
    if (parts.length <= 1) {
      await enqueueFilesUpload([file], rootFolderId);
    } else {
      const dirSegments = parts.slice(0, -1);
      const targetId = await ensureFolderPath(dirSegments);
      await enqueueFilesUpload([file], targetId);
    }
  }
}
