import bigInt from 'big-integer';
import { Api } from 'telegram';
import { generateRandomLong } from 'telegram/Helpers';
import { useDriveStore } from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { FileNode, FolderNode, VaultManifest } from '../../types/drive';
import { guessMimeType } from '../../utils/format';
import {
  db,
  loadLocalManifestSnapshot,
  replaceLocalManifest,
} from '../db/indexedDb';
import {
  getTelegramClient,
  resolvePeerEntity,
  withFloodWaitRetry,
} from '../telegram/client';
import { discoverAndEnsureVault } from '../telegram/vaultChannel';

export const MANIFEST_FILENAME = 'tgcloud_manifest.json';
const MANIFEST_CAPTION_PREFIX = '#tgcloud_manifest_v1';
const SYNC_DEBOUNCE_MS = 3000;

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlight: Promise<void> | null = null;
let syncPendingAfterFlight = false;

function buildCurrentManifest(): VaultManifest {
  const { folders, files, manifestUpdatedAt } = useDriveStore.getState();
  return {
    version: 1,
    updatedAt: manifestUpdatedAt || Date.now(),
    folders,
    files,
  };
}

async function persistManifestLocally(
  manifest: VaultManifest,
  chatId: string,
  manifestMessageId: number | null
): Promise<void> {
  useDriveStore.getState().setFoldersAndFiles(manifest.folders, manifest.files, manifest.updatedAt);
  await replaceLocalManifest(manifest, chatId, manifestMessageId);
}

export async function initializeVaultAndManifest(): Promise<void> {
  const drive = useDriveStore.getState();
  drive.setSyncStatus('syncing');

  try {
    const { active } = await discoverAndEnsureVault();
    const localSnapshot = await loadLocalManifestSnapshot();

    if (localSnapshot.meta && localSnapshot.meta.chatId === active.id) {
      drive.hydrateFromManifest(
        localSnapshot.manifest,
        localSnapshot.meta.manifestMessageId
      );
    } else {
      // Switched vault or fresh local DB
      drive.hydrateFromManifest(
        { version: 1, updatedAt: 0, folders: [], files: [] },
        null
      );
    }

    const remote = await pullManifestFromTelegram(active.id);
    const currentLocalUpdatedAt =
      localSnapshot.meta?.chatId === active.id
        ? localSnapshot.manifest.updatedAt
        : 0;

    if (remote && (currentLocalUpdatedAt === 0 || remote.manifest.updatedAt >= currentLocalUpdatedAt)) {
      await replaceLocalManifest(remote.manifest, active.id, remote.messageId);
      drive.hydrateFromManifest(remote.manifest, remote.messageId);
      drive.setSyncStatus('synced');
    } else if (currentLocalUpdatedAt > (remote?.manifest.updatedAt ?? 0)) {
      await syncManifestNow();
    } else {
      drive.setSyncStatus('synced');
    }
  } catch (err) {
    drive.setSyncStatus(
      'error',
      err instanceof Error ? err.message : 'Failed initializing Telegram vault'
    );
    throw err;
  }
}

function getDocumentFileName(doc: Api.Document): string {
  for (const attr of doc.attributes) {
    if (attr instanceof Api.DocumentAttributeFilename) {
      return attr.fileName;
    }
  }
  return '';
}

export async function pullManifestFromTelegram(
  chatId: string
): Promise<{ manifest: VaultManifest; messageId: number } | null> {
  const client = getTelegramClient();
  if (!client) return null;

  const peer = await resolvePeerEntity(chatId);
  let manifestMessage: Api.Message | null = null;

  try {
    const pinned = await withFloodWaitRetry(() =>
      client.getMessages(peer, {
        filter: new Api.InputMessagesFilterPinned(),
        limit: 20,
      })
    );
    for (const msg of pinned) {
      if (
        msg instanceof Api.Message &&
        msg.media instanceof Api.MessageMediaDocument &&
        msg.media.document instanceof Api.Document
      ) {
        if (getDocumentFileName(msg.media.document) === MANIFEST_FILENAME) {
          manifestMessage = msg;
          break;
        }
      }
    }
  } catch {
    // Fallback to search below
  }

  if (!manifestMessage) {
    try {
      const searched = await withFloodWaitRetry(() =>
        client.getMessages(peer, {
          search: MANIFEST_CAPTION_PREFIX,
          limit: 15,
        })
      );
      for (const msg of searched) {
        if (
          msg instanceof Api.Message &&
          msg.media instanceof Api.MessageMediaDocument &&
          msg.media.document instanceof Api.Document &&
          getDocumentFileName(msg.media.document) === MANIFEST_FILENAME
        ) {
          manifestMessage = msg;
          break;
        }
      }
    } catch {
      // ignore
    }
  }

  if (!manifestMessage) return null;

  const downloaded = await withFloodWaitRetry(() =>
    client.downloadMedia(manifestMessage!, {})
  );
  if (!downloaded) return null;

  const text =
    typeof downloaded === 'string'
      ? downloaded
      : new TextDecoder().decode(downloaded as Uint8Array);

  try {
    const parsed = JSON.parse(text) as Partial<VaultManifest>;
    if (
      parsed &&
      parsed.version === 1 &&
      Array.isArray(parsed.folders) &&
      Array.isArray(parsed.files)
    ) {
      return {
        manifest: {
          version: 1,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
          folders: parsed.folders,
          files: parsed.files,
        },
        messageId: manifestMessage.id,
      };
    }
  } catch {
    return null;
  }

  return null;
}

export function scheduleManifestSync(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void syncManifestNow();
  }, SYNC_DEBOUNCE_MS);
}

export async function syncManifestNow(): Promise<void> {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }

  if (syncInFlight) {
    syncPendingAfterFlight = true;
    return syncInFlight;
  }

  syncInFlight = (async () => {
    const drive = useDriveStore.getState();
    const client = getTelegramClient();
    const activeVault = drive.activeVault;

    if (!client || !activeVault) return;

    drive.setSyncStatus('syncing');
    try {
      const peer = await resolvePeerEntity(activeVault.id);
      const manifest = buildCurrentManifest();
      const jsonText = JSON.stringify(manifest);
      const bytes = new TextEncoder().encode(jsonText);

      // Upload small manifest JSON via SaveFilePart
      const fileId = bigInt.randBetween('-9223372036854775807', '9223372036854775807');
      const chunkSize = 512 * 1024;
      const totalParts = Math.max(1, Math.ceil(bytes.byteLength / chunkSize));

      for (let part = 0; part < totalParts; part++) {
        const slice = bytes.subarray(part * chunkSize, (part + 1) * chunkSize);
        await withFloodWaitRetry(() =>
          client.invoke(
            new Api.upload.SaveFilePart({
              fileId,
              filePart: part,
              bytes: Buffer.from(slice),
            })
          )
        );
      }

      const inputFile = new Api.InputFile({
        id: fileId,
        parts: totalParts,
        name: MANIFEST_FILENAME,
        md5Checksum: '',
      });

      const sendRequest = new Api.messages.SendMedia({
        peer,
        media: new Api.InputMediaUploadedDocument({
          file: inputFile,
          mimeType: 'application/json',
          forceFile: true,
          attributes: [
            new Api.DocumentAttributeFilename({
              fileName: MANIFEST_FILENAME,
            }),
          ],
        }),
        message: `${MANIFEST_CAPTION_PREFIX} | files=${manifest.files.length} | updated=${manifest.updatedAt}`,
        silent: true,
        randomId: generateRandomLong(true),
      });

      const updates = await withFloodWaitRetry(() => client.invoke(sendRequest));
      const sentMsg = await (
        client as unknown as {
          _getResponseMessage: (req: unknown, res: unknown, entity: unknown) => Promise<Api.Message>;
        }
      )._getResponseMessage(sendRequest, updates, peer);

      const newMsgId = sentMsg?.id;
      const oldMsgId = useDriveStore.getState().manifestMessageId;

      if (typeof newMsgId === 'number') {
        try {
          await withFloodWaitRetry(() =>
            client.invoke(
              new Api.messages.UpdatePinnedMessage({
                peer,
                id: newMsgId,
                silent: true,
                pmOneside: true,
              })
            )
          );
        } catch {
          // Non-fatal if pinning isn't allowed in some edge peer
        }

        if (oldMsgId && oldMsgId !== newMsgId) {
          try {
            await client.deleteMessages(peer, [oldMsgId], { revoke: true });
          } catch {
            // ignore failure deleting old manifest
          }
        }

        useDriveStore.getState().setManifestMessageId(newMsgId);
        await db.manifest.put({
          id: 'current',
          version: 1,
          updatedAt: manifest.updatedAt,
          manifestMessageId: newMsgId,
          chatId: activeVault.id,
        });
      }

      useDriveStore.getState().setSyncStatus('synced');
    } catch (err) {
      useDriveStore
        .getState()
        .setSyncStatus(
          'error',
          err instanceof Error ? err.message : 'Manifest sync failed'
        );
    } finally {
      syncInFlight = null;
      if (syncPendingAfterFlight) {
        syncPendingAfterFlight = false;
        void syncManifestNow();
      }
    }
  })();

  return syncInFlight;
}

function getActiveChatId(): string {
  return (
    useDriveStore.getState().activeVault?.id ??
    useSettingsStore.getState().vaultChatId ??
    'me'
  );
}

async function applyManifestMutation(
  mutator: (folders: FolderNode[], files: FileNode[]) => {
    folders: FolderNode[];
    files: FileNode[];
  }
): Promise<void> {
  const drive = useDriveStore.getState();
  const next = mutator([...drive.folders], [...drive.files]);
  const updatedAt = Date.now();
  const manifest: VaultManifest = {
    version: 1,
    updatedAt,
    folders: next.folders,
    files: next.files,
  };
  await persistManifestLocally(manifest, getActiveChatId(), drive.manifestMessageId);
  scheduleManifestSync();
}

export async function createFolder(
  name: string,
  parentId: string | null
): Promise<FolderNode> {
  const trimmed = name.trim() || 'Untitled Folder';
  const now = Date.now();
  const folder: FolderNode = {
    id: crypto.randomUUID(),
    name: trimmed,
    parentId,
    createdAt: now,
    updatedAt: now,
    trashed: false,
  };

  await applyManifestMutation((folders, files) => ({
    folders: [...folders, folder],
    files,
  }));

  return folder;
}

export async function renameNode(id: string, newName: string): Promise<void> {
  const trimmed = newName.trim();
  if (!trimmed) return;
  const now = Date.now();

  await applyManifestMutation((folders, files) => ({
    folders: folders.map((f) =>
      f.id === id ? { ...f, name: trimmed, updatedAt: now } : f
    ),
    files: files.map((f) =>
      f.id === id ? { ...f, name: trimmed, updatedAt: now } : f
    ),
  }));
}

export async function moveNodes(
  ids: string[],
  targetFolderId: string | null
): Promise<void> {
  const idSet = new Set(ids);
  const now = Date.now();

  await applyManifestMutation((folders, files) => ({
    folders: folders.map((f) =>
      idSet.has(f.id) && f.id !== targetFolderId
        ? { ...f, parentId: targetFolderId, updatedAt: now }
        : f
    ),
    files: files.map((f) =>
      idSet.has(f.id) ? { ...f, folderId: targetFolderId, updatedAt: now } : f
    ),
  }));
}

export async function toggleStarFiles(
  ids: string[],
  explicitStarred?: boolean
): Promise<void> {
  const idSet = new Set(ids);
  const now = Date.now();

  await applyManifestMutation((folders, files) => ({
    folders,
    files: files.map((f) =>
      idSet.has(f.id)
        ? {
            ...f,
            starred: explicitStarred !== undefined ? explicitStarred : !f.starred,
            updatedAt: now,
          }
        : f
    ),
  }));
}

function collectDescendantFolderIds(
  folders: FolderNode[],
  rootIds: Set<string>
): Set<string> {
  const result = new Set<string>(rootIds);
  let added = true;
  while (added) {
    added = false;
    for (const f of folders) {
      if (f.parentId && result.has(f.parentId) && !result.has(f.id)) {
        result.add(f.id);
        added = true;
      }
    }
  }
  return result;
}

export async function trashNodes(ids: string[]): Promise<void> {
  const idSet = new Set(ids);
  const now = Date.now();

  await applyManifestMutation((folders, files) => {
    const folderIdsToTrash = collectDescendantFolderIds(folders, idSet);
    return {
      folders: folders.map((f) =>
        folderIdsToTrash.has(f.id) ? { ...f, trashed: true, updatedAt: now } : f
      ),
      files: files.map((f) =>
        idSet.has(f.id) || (f.folderId && folderIdsToTrash.has(f.folderId))
          ? { ...f, trashed: true, updatedAt: now }
          : f
      ),
    };
  });
}

export async function restoreNodes(ids: string[]): Promise<void> {
  const idSet = new Set(ids);
  const now = Date.now();

  await applyManifestMutation((folders, files) => {
    const folderIdsToRestore = collectDescendantFolderIds(folders, idSet);
    const trashedFolderIds = new Set(
      folders
        .filter((f) => f.trashed && !folderIdsToRestore.has(f.id))
        .map((f) => f.id)
    );

    return {
      folders: folders.map((f) => {
        if (!folderIdsToRestore.has(f.id)) return f;
        // If parent is still trashed or missing, restore to root
        const parentStillTrashed = f.parentId && trashedFolderIds.has(f.parentId);
        return {
          ...f,
          parentId: parentStillTrashed ? null : f.parentId,
          trashed: false,
          updatedAt: now,
        };
      }),
      files: files.map((f) => {
        const shouldRestore =
          idSet.has(f.id) || (f.folderId && folderIdsToRestore.has(f.folderId));
        if (!shouldRestore) return f;
        const parentStillTrashed = f.folderId && trashedFolderIds.has(f.folderId);
        return {
          ...f,
          folderId: parentStillTrashed ? null : f.folderId,
          trashed: false,
          updatedAt: now,
        };
      }),
    };
  });
}

export async function deleteNodesPermanently(ids: string[]): Promise<void> {
  const idSet = new Set(ids);
  const drive = useDriveStore.getState();
  const folderIdsToDelete = collectDescendantFolderIds(drive.folders, idSet);

  const filesToDelete = drive.files.filter(
    (f) => idSet.has(f.id) || (f.folderId && folderIdsToDelete.has(f.folderId))
  );

  // Best-effort deletion of Telegram messages from vault channel
  const client = getTelegramClient();
  if (client && filesToDelete.length > 0) {
    const byChat = new Map<string, number[]>();
    for (const f of filesToDelete) {
      const list = byChat.get(f.chatId) ?? [];
      list.push(f.messageId);
      byChat.set(f.chatId, list);
    }

    for (const [chatId, messageIds] of byChat.entries()) {
      try {
        const peer = await resolvePeerEntity(chatId);
        for (let i = 0; i < messageIds.length; i += 100) {
          const batch = messageIds.slice(i, i + 100);
          await withFloodWaitRetry(() =>
            client.deleteMessages(peer, batch, { revoke: true })
          );
        }
      } catch {
        // Continue updating local manifest even if Telegram message already deleted
      }
    }
  }

  for (const f of filesToDelete) {
    void db.thumbnails.delete(f.id);
  }

  const deletedFileIds = new Set(filesToDelete.map((f) => f.id));
  await applyManifestMutation((folders, files) => ({
    folders: folders.filter((f) => !folderIdsToDelete.has(f.id)),
    files: files.filter((f) => !deletedFileIds.has(f.id)),
  }));
}

export async function emptyTrashPermanently(): Promise<void> {
  const drive = useDriveStore.getState();
  const trashedIds = [
    ...drive.folders.filter((f) => f.trashed).map((f) => f.id),
    ...drive.files.filter((f) => f.trashed).map((f) => f.id),
  ];
  if (trashedIds.length > 0) {
    await deleteNodesPermanently(trashedIds);
  }
}

export async function addUploadedFileToManifest(fileNode: FileNode): Promise<void> {
  await applyManifestMutation((folders, files) => ({
    folders,
    files: [fileNode, ...files],
  }));
}

export async function scanUnindexedChannelFiles(): Promise<number> {
  const client = getTelegramClient();
  const activeVault = useDriveStore.getState().activeVault;
  if (!client || !activeVault) {
    throw new Error('Telegram vault is not connected.');
  }

  const peer = await resolvePeerEntity(activeVault.id);
  const existingMsgIds = new Set(
    useDriveStore
      .getState()
      .files.filter((f) => f.chatId === activeVault.id)
      .map((f) => f.messageId)
  );

  const discovered: FileNode[] = [];

  for await (const message of client.iterMessages(peer, { limit: 500 })) {
    if (!(message instanceof Api.Message)) continue;
    if (existingMsgIds.has(message.id)) continue;

    if (message.media instanceof Api.MessageMediaDocument) {
      const doc = message.media.document;
      if (!(doc instanceof Api.Document)) continue;

      const rawName = getDocumentFileName(doc) || `telegram_file_${message.id}`;
      if (rawName === MANIFEST_FILENAME) continue;

      const isEncrypted =
        rawName.endsWith('.tgce') || (message.message ?? '').includes('#tgcloud_e2ee');
      const cleanName = rawName.endsWith('.tgce') ? rawName.slice(0, -5) : rawName;
      const mimeType =
        doc.mimeType && doc.mimeType !== 'application/octet-stream'
          ? doc.mimeType
          : guessMimeType(cleanName);

      discovered.push({
        id: crypto.randomUUID(),
        name: cleanName,
        folderId: null,
        size: doc.size.toJSNumber(),
        mimeType,
        messageId: message.id,
        chatId: activeVault.id,
        dcId: doc.dcId,
        isEncrypted,
        starred: false,
        trashed: false,
        createdAt: message.date * 1000,
        updatedAt: message.date * 1000,
      });
    } else if (message.media instanceof Api.MessageMediaPhoto) {
      const photo = message.media.photo;
      if (!(photo instanceof Api.Photo)) continue;

      let largestBytes = 0;
      for (const s of photo.sizes) {
        if ('size' in s && typeof s.size === 'number' && s.size > largestBytes) {
          largestBytes = s.size;
        }
      }

      discovered.push({
        id: crypto.randomUUID(),
        name: `photo_${message.id}.jpg`,
        folderId: null,
        size: largestBytes,
        mimeType: 'image/jpeg',
        messageId: message.id,
        chatId: activeVault.id,
        dcId: photo.dcId,
        isEncrypted: false,
        starred: false,
        trashed: false,
        createdAt: message.date * 1000,
        updatedAt: message.date * 1000,
      });
    }
  }

  if (discovered.length > 0) {
    await applyManifestMutation((folders, files) => ({
      folders,
      files: [...discovered, ...files],
    }));
  }

  return discovered.length;
}

export function exportManifestJson(): string {
  return JSON.stringify(buildCurrentManifest(), null, 2);
}

export async function importManifestJson(rawJson: string): Promise<void> {
  const parsed = JSON.parse(rawJson) as Partial<VaultManifest>;
  if (
    !parsed ||
    parsed.version !== 1 ||
    !Array.isArray(parsed.folders) ||
    !Array.isArray(parsed.files)
  ) {
    throw new Error('Invalid TGCloud manifest JSON format.');
  }
  const manifest: VaultManifest = {
    version: 1,
    updatedAt: Date.now(),
    folders: parsed.folders,
    files: parsed.files,
  };
  await persistManifestLocally(
    manifest,
    getActiveChatId(),
    useDriveStore.getState().manifestMessageId
  );
  await syncManifestNow();
}

export async function switchActiveVaultChannel(chatId: string): Promise<void> {
  useSettingsStore.getState().setVaultChatId(chatId);
  await initializeVaultAndManifest();
}
