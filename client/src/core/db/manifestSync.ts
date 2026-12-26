import bigInt from 'big-integer';
import { Api } from 'telegram';
import { generateRandomLong } from 'telegram/Helpers';
import { useDriveStore } from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type {
  AutoSortRule,
  DigestSettings,
  FileNode,
  FileVersion,
  FolderColorId,
  FolderNode,
  VaultManifest,
} from '../../types/drive';
import { guessMimeType } from '../../utils/format';
import {
  db,
  loadLocalManifestSnapshot,
  normalizeManifest,
  replaceLocalManifest,
  saveManifestSnapshot,
} from '../db/indexedDb';
import { planAutoSortForExistingFiles, type AutoSortDryRunItem } from '../rules/autoSort';
import {
  getTelegramClient,
  resolvePeerEntity,
  withFloodWaitRetry,
} from '../telegram/client';
import { discoverAndEnsureVault } from '../telegram/vaultChannel';

export const MANIFEST_FILENAME = 'tgcloud_manifest.json';
const MANIFEST_CAPTION_PREFIX = '#tgcloud_manifest_v2';
const SNAPSHOT_CAPTION_PREFIX = '#tgcloud_snapshot';
const SYNC_DEBOUNCE_MS = 2500;

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlight: Promise<void> | null = null;
let syncPendingAfterFlight = false;
let hasPendingLocalDirty = false;
let lastKnownRemoteMessageId: number | null = null;
let locallyDeletedIds = new Set<string>();

export function mergeVaultManifests(
  local: VaultManifest,
  remote: VaultManifest,
  deletedIds: ReadonlySet<string> = new Set()
): VaultManifest {
  const folderMap = new Map<string, FolderNode>();
  for (const f of remote.folders) {
    if (!deletedIds.has(f.id)) folderMap.set(f.id, f);
  }
  for (const f of local.folders) {
    if (deletedIds.has(f.id)) continue;
    const existing = folderMap.get(f.id);
    if (!existing || (f.updatedAt || 0) >= (existing.updatedAt || 0)) {
      folderMap.set(f.id, f);
    }
  }

  const fileMap = new Map<string, FileNode>();
  for (const f of remote.files) {
    if (!deletedIds.has(f.id)) fileMap.set(f.id, f);
  }
  for (const f of local.files) {
    if (deletedIds.has(f.id)) continue;
    const existing = fileMap.get(f.id);
    if (!existing || (f.updatedAt || 0) >= (existing.updatedAt || 0)) {
      fileMap.set(f.id, f);
    }
  }

  const ruleMap = new Map<string, AutoSortRule>();
  for (const r of remote.autoSortRules ?? []) ruleMap.set(r.id, r);
  for (const r of local.autoSortRules ?? []) ruleMap.set(r.id, r);

  const localDigest = local.digestSettings ?? {
    enabled: false,
    interval: 'weekly' as const,
    lastSentAt: null,
  };
  const remoteDigest = remote.digestSettings ?? localDigest;
  const mergedDigest: DigestSettings = {
    enabled: (local.updatedAt || 0) >= (remote.updatedAt || 0) ? localDigest.enabled : remoteDigest.enabled,
    interval: (local.updatedAt || 0) >= (remote.updatedAt || 0) ? localDigest.interval : remoteDigest.interval,
    lastSentAt:
      Math.max(localDigest.lastSentAt ?? 0, remoteDigest.lastSentAt ?? 0) || null,
  };

  return normalizeManifest({
    version: 2,
    updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0, Date.now()),
    folders: Array.from(folderMap.values()),
    files: Array.from(fileMap.values()),
    autoSortRules: Array.from(ruleMap.values()),
    digestSettings: mergedDigest,
  });
}

function buildCurrentManifest(): VaultManifest {
  const { folders, files, autoSortRules, digestSettings, manifestUpdatedAt } =
    useDriveStore.getState();
  return {
    version: 2,
    updatedAt: manifestUpdatedAt || Date.now(),
    folders,
    files,
    autoSortRules,
    digestSettings,
  };
}

async function persistManifestLocally(
  manifest: VaultManifest,
  chatId: string,
  manifestMessageId: number | null
): Promise<void> {
  const normalized = normalizeManifest(manifest);
  useDriveStore
    .getState()
    .setFoldersAndFiles(
      normalized.folders,
      normalized.files,
      normalized.updatedAt,
      normalized.autoSortRules,
      normalized.digestSettings
    );
  await replaceLocalManifest(normalized, chatId, manifestMessageId);
}

export async function initializeVaultAndManifest(): Promise<void> {
  const drive = useDriveStore.getState();
  drive.setSyncStatus('syncing');
  hasPendingLocalDirty = false;
  locallyDeletedIds.clear();

  try {
    const { active } = await discoverAndEnsureVault();
    const localSnapshot = await loadLocalManifestSnapshot();

    if (localSnapshot.meta && localSnapshot.meta.chatId === active.id) {
      drive.hydrateFromManifest(
        localSnapshot.manifest,
        localSnapshot.meta.manifestMessageId
      );
      lastKnownRemoteMessageId = localSnapshot.meta.manifestMessageId;
    } else {
      drive.hydrateFromManifest(
        {
          version: 2,
          updatedAt: 0,
          folders: [],
          files: [],
          autoSortRules: [],
          digestSettings: { enabled: false, interval: 'weekly', lastSentAt: null },
        },
        null
      );
      lastKnownRemoteMessageId = null;
    }

    const remote = await pullManifestFromTelegram(active.id);
    const currentLocalUpdatedAt =
      localSnapshot.meta?.chatId === active.id
        ? localSnapshot.manifest.updatedAt
        : 0;

    if (
      remote &&
      (currentLocalUpdatedAt === 0 ||
        remote.manifest.updatedAt >= currentLocalUpdatedAt ||
        (remote.messageId !== localSnapshot.meta?.manifestMessageId &&
          currentLocalUpdatedAt <= remote.manifest.updatedAt))
    ) {
      await replaceLocalManifest(remote.manifest, active.id, remote.messageId);
      drive.hydrateFromManifest(remote.manifest, remote.messageId);
      lastKnownRemoteMessageId = remote.messageId;
      hasPendingLocalDirty = false;
      drive.setSyncStatus('synced');
    } else if (currentLocalUpdatedAt > (remote?.manifest.updatedAt ?? 0)) {
      hasPendingLocalDirty = true;
      await syncManifestNow();
    } else {
      if (remote) lastKnownRemoteMessageId = remote.messageId;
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

function pickLatestManifestMessage(messages: Api.Message[]): Api.Message | null {
  let best: Api.Message | null = null;
  for (const msg of messages) {
    if (
      msg instanceof Api.Message &&
      msg.media instanceof Api.MessageMediaDocument &&
      msg.media.document instanceof Api.Document &&
      getDocumentFileName(msg.media.document) === MANIFEST_FILENAME
    ) {
      if (!best || msg.id > best.id) {
        best = msg;
      }
    }
  }
  return best;
}

async function findLatestManifestMessage(
  client: NonNullable<ReturnType<typeof getTelegramClient>>,
  peer: Awaited<ReturnType<typeof resolvePeerEntity>>
): Promise<Api.Message | null> {
  try {
    const pinned = await withFloodWaitRetry(() =>
      client.getMessages(peer, {
        filter: new Api.InputMessagesFilterPinned(),
        limit: 20,
      })
    );
    const bestPinned = pickLatestManifestMessage(Array.from(pinned));
    if (bestPinned) return bestPinned;
  } catch {
    // Fallback to search/recent messages below
  }

  try {
    const searched = await withFloodWaitRetry(() =>
      client.getMessages(peer, {
        search: 'tgcloud_manifest',
        limit: 15,
      })
    );
    const bestSearched = pickLatestManifestMessage(Array.from(searched));
    if (bestSearched) return bestSearched;
  } catch {
    // Fallback to recent channel history
  }

  try {
    const recent = await withFloodWaitRetry(() =>
      client.getMessages(peer, { limit: 15 })
    );
    return pickLatestManifestMessage(Array.from(recent));
  } catch {
    return null;
  }
}

async function downloadManifestFromMessage(
  client: NonNullable<ReturnType<typeof getTelegramClient>>,
  manifestMessage: Api.Message
): Promise<{ manifest: VaultManifest; messageId: number } | null> {
  const downloaded = await withFloodWaitRetry(() =>
    client.downloadMedia(manifestMessage, {})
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
      (parsed.version === 1 || parsed.version === 2) &&
      Array.isArray(parsed.folders) &&
      Array.isArray(parsed.files)
    ) {
      return {
        manifest: normalizeManifest(parsed),
        messageId: manifestMessage.id,
      };
    }
  } catch {
    return null;
  }

  return null;
}

export async function pullManifestFromTelegram(
  chatId: string
): Promise<{ manifest: VaultManifest; messageId: number } | null> {
  const client = getTelegramClient();
  if (!client) return null;

  const peer = await resolvePeerEntity(chatId);
  const manifestMessage = await findLatestManifestMessage(client, peer);
  if (!manifestMessage) return null;

  return downloadManifestFromMessage(client, manifestMessage);
}

export async function pullManifestIfRemoteChanged(): Promise<boolean> {
  if (syncInFlight || debounceTimer || hasPendingLocalDirty) return false;
  const drive = useDriveStore.getState();
  const client = getTelegramClient();
  const activeVault = drive.activeVault;
  if (!client || !activeVault) return false;

  try {
    const peer = await resolvePeerEntity(activeVault.id);
    const latestMsg = await findLatestManifestMessage(client, peer);
    if (!latestMsg || latestMsg.id === drive.manifestMessageId) {
      return false;
    }

    const remote = await downloadManifestFromMessage(client, latestMsg);
    if (!remote) return false;

    if (hasPendingLocalDirty) {
      // User mutated locally while downloading; let syncManifestNow merge safely
      return false;
    }

    await replaceLocalManifest(remote.manifest, activeVault.id, remote.messageId);
    drive.hydrateFromManifest(remote.manifest, remote.messageId);
    lastKnownRemoteMessageId = remote.messageId;
    drive.setSyncStatus('synced');
    return true;
  } catch {
    return false;
  }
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

async function uploadJsonDocumentToVault(
  fileName: string,
  caption: string,
  jsonText: string
): Promise<number | undefined> {
  const client = getTelegramClient();
  const activeVault = useDriveStore.getState().activeVault;
  if (!client || !activeVault) return undefined;

  const peer = await resolvePeerEntity(activeVault.id);
  const bytes = new TextEncoder().encode(jsonText);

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
    name: fileName,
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
          fileName,
        }),
      ],
    }),
    message: caption,
    silent: true,
    randomId: generateRandomLong(true),
  });

  const updates = await withFloodWaitRetry(() => client.invoke(sendRequest));
  const sentMsg = await (
    client as unknown as {
      _getResponseMessage: (
        req: unknown,
        res: unknown,
        entity: unknown
      ) => Promise<Api.Message>;
    }
  )._getResponseMessage(sendRequest, updates, peer);

  return sentMsg?.id;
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
    const wasDirty = hasPendingLocalDirty;
    hasPendingLocalDirty = false;

    try {
      const peer = await resolvePeerEntity(activeVault.id);
      const latestRemoteMsg = await findLatestManifestMessage(client, peer);

      // Pull-only fast path when web has no unpushed local edits
      if (!wasDirty && latestRemoteMsg) {
        if (
          latestRemoteMsg.id !== drive.manifestMessageId ||
          latestRemoteMsg.id !== lastKnownRemoteMessageId ||
          drive.manifestUpdatedAt === 0
        ) {
          const remote = await downloadManifestFromMessage(client, latestRemoteMsg);
          if (remote) {
            if (hasPendingLocalDirty) {
              // Concurrent edit arrived during download; re-run full merge-push
              syncPendingAfterFlight = true;
            } else {
              await replaceLocalManifest(remote.manifest, activeVault.id, remote.messageId);
              drive.hydrateFromManifest(remote.manifest, remote.messageId);
              lastKnownRemoteMessageId = remote.messageId;
              drive.setSyncStatus('synced');
              return;
            }
          }
        } else {
          drive.setSyncStatus('synced');
          return;
        }
      }

      // Merge remote bot/external changes if Telegram changed since our last sync
      let manifestToPush = buildCurrentManifest();
      let remoteMsgIdToDelete: number | null = null;

      if (latestRemoteMsg && latestRemoteMsg.id !== lastKnownRemoteMessageId) {
        const remote = await downloadManifestFromMessage(client, latestRemoteMsg);
        if (remote) {
          manifestToPush = mergeVaultManifests(
            manifestToPush,
            remote.manifest,
            locallyDeletedIds
          );
          remoteMsgIdToDelete = remote.messageId;
          await persistManifestLocally(
            manifestToPush,
            activeVault.id,
            remote.messageId
          );
        }
      }

      const jsonText = JSON.stringify(manifestToPush);
      const newMsgId = await uploadJsonDocumentToVault(
        MANIFEST_FILENAME,
        `${MANIFEST_CAPTION_PREFIX} | files=${manifestToPush.files.length} | updated=${manifestToPush.updatedAt}`,
        jsonText
      );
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
          // Non-fatal
        }

        const idsToCleanup = new Set<number>();
        if (oldMsgId && oldMsgId !== newMsgId) idsToCleanup.add(oldMsgId);
        if (remoteMsgIdToDelete && remoteMsgIdToDelete !== newMsgId) {
          idsToCleanup.add(remoteMsgIdToDelete);
        }
        if (idsToCleanup.size > 0) {
          try {
            await client.deleteMessages(peer, Array.from(idsToCleanup), {
              revoke: true,
            });
          } catch {
            // ignore
          }
        }

        lastKnownRemoteMessageId = newMsgId;
        locallyDeletedIds.clear();
        useDriveStore.getState().setManifestMessageId(newMsgId);
        await db.manifest.put({
          id: 'current',
          version: 2,
          updatedAt: manifestToPush.updatedAt,
          manifestMessageId: newMsgId,
          chatId: activeVault.id,
          autoSortRules: manifestToPush.autoSortRules ?? [],
          digestSettings: manifestToPush.digestSettings,
        });
      }

      useDriveStore.getState().setSyncStatus('synced');
    } catch (err) {
      if (wasDirty) {
        hasPendingLocalDirty = true;
      }
      useDriveStore
        .getState()
        .setSyncStatus(
          'error',
          err instanceof Error ? err.message : 'Manifest sync failed'
        );
    } finally {
      syncInFlight = null;
      if (syncPendingAfterFlight || hasPendingLocalDirty) {
        syncPendingAfterFlight = false;
        void syncManifestNow();
      }
    }
  })();

  return syncInFlight;
}

export async function createManualVaultSnapshot(
  uploadToVault = false
): Promise<void> {
  const manifest = buildCurrentManifest();
  const maxSnaps = useSettingsStore.getState().maxManifestSnapshots;
  let backupMsgId: number | undefined;

  if (uploadToVault) {
    backupMsgId = await uploadJsonDocumentToVault(
      `tgcloud_snapshot_${Date.now()}.json`,
      `${SNAPSHOT_CAPTION_PREFIX} | files=${manifest.files.length} | folders=${manifest.folders.length}`,
      JSON.stringify(manifest, null, 2)
    );
  }

  await saveManifestSnapshot(manifest, 'manual_backup', maxSnaps, backupMsgId);
}

function getActiveChatId(): string {
  return (
    useDriveStore.getState().activeVault?.id ??
    useSettingsStore.getState().vaultChatId ??
    'me'
  );
}

async function applyManifestMutation(
  mutator: (state: {
    folders: FolderNode[];
    files: FileNode[];
    autoSortRules: AutoSortRule[];
    digestSettings: DigestSettings;
  }) => {
    folders: FolderNode[];
    files: FileNode[];
    autoSortRules?: AutoSortRule[];
    digestSettings?: DigestSettings;
  },
  snapshotReason?: string
): Promise<void> {
  const drive = useDriveStore.getState();
  if (snapshotReason) {
    const maxSnaps = useSettingsStore.getState().maxManifestSnapshots;
    await saveManifestSnapshot(buildCurrentManifest(), snapshotReason, maxSnaps);
  }

  const next = mutator({
    folders: [...drive.folders],
    files: [...drive.files],
    autoSortRules: [...drive.autoSortRules],
    digestSettings: { ...drive.digestSettings },
  });

  const updatedAt = Date.now();
  const manifest: VaultManifest = {
    version: 2,
    updatedAt,
    folders: next.folders,
    files: next.files,
    autoSortRules: next.autoSortRules ?? drive.autoSortRules,
    digestSettings: next.digestSettings ?? drive.digestSettings,
  };
  await persistManifestLocally(manifest, getActiveChatId(), drive.manifestMessageId);
  hasPendingLocalDirty = true;
  scheduleManifestSync();
}

export async function createFolder(
  name: string,
  parentId: string | null,
  color?: FolderColorId
): Promise<FolderNode> {
  const trimmed = name.trim() || 'Untitled Folder';
  const now = Date.now();
  const folder: FolderNode = {
    id: crypto.randomUUID(),
    name: trimmed,
    parentId,
    ...(color ? { color } : {}),
    createdAt: now,
    updatedAt: now,
    trashed: false,
  };

  await applyManifestMutation(({ folders, files }) => ({
    folders: [...folders, folder],
    files,
  }));

  return folder;
}

export async function setFolderColor(
  folderId: string,
  color: FolderColorId
): Promise<void> {
  const now = Date.now();
  await applyManifestMutation(({ folders, files }) => ({
    folders: folders.map((f) =>
      f.id === folderId ? { ...f, color, updatedAt: now } : f
    ),
    files,
  }));
}

export async function renameNode(id: string, newName: string): Promise<void> {
  const trimmed = newName.trim();
  if (!trimmed) return;
  const now = Date.now();

  await applyManifestMutation(({ folders, files }) => ({
    folders: folders.map((f) =>
      f.id === id ? { ...f, name: trimmed, updatedAt: now } : f
    ),
    files: files.map((f) =>
      f.id === id ? { ...f, name: trimmed, updatedAt: now } : f
    ),
  }));
}

export async function setFileTags(fileId: string, tags: string[]): Promise<void> {
  const cleanTags = Array.from(
    new Set(tags.map((t) => t.trim()).filter(Boolean))
  ).slice(0, 20);
  const now = Date.now();

  await applyManifestMutation(({ folders, files }) => ({
    folders,
    files: files.map((f) =>
      f.id === fileId ? { ...f, tags: cleanTags, updatedAt: now } : f
    ),
  }));
}

export async function moveNodes(
  ids: string[],
  targetFolderId: string | null
): Promise<void> {
  const idSet = new Set(ids);
  const now = Date.now();

  await applyManifestMutation(({ folders, files }) => ({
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

  await applyManifestMutation(({ folders, files }) => ({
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

  await applyManifestMutation(({ folders, files }) => {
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

  await applyManifestMutation(({ folders, files }) => {
    const folderIdsToRestore = collectDescendantFolderIds(folders, idSet);
    const trashedFolderIds = new Set(
      folders
        .filter((f) => f.trashed && !folderIdsToRestore.has(f.id))
        .map((f) => f.id)
    );

    return {
      folders: folders.map((f) => {
        if (!folderIdsToRestore.has(f.id)) return f;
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

  const client = getTelegramClient();
  if (client && filesToDelete.length > 0) {
    const byChat = new Map<string, number[]>();
    for (const f of filesToDelete) {
      const list = byChat.get(f.chatId) ?? [];
      list.push(f.messageId);
      for (const ver of f.versions ?? []) {
        const verList = byChat.get(ver.chatId) ?? [];
        verList.push(ver.messageId);
        byChat.set(ver.chatId, verList);
      }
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
        // Continue updating local manifest
      }
    }
  }

  for (const f of filesToDelete) {
    void db.thumbnails.delete(f.id);
  }

  const deletedFileIds = new Set(filesToDelete.map((f) => f.id));
  for (const id of folderIdsToDelete) locallyDeletedIds.add(id);
  for (const id of deletedFileIds) locallyDeletedIds.add(id);
  await applyManifestMutation(
    ({ folders, files }) => ({
      folders: folders.filter((f) => !folderIdsToDelete.has(f.id)),
      files: files.filter((f) => !deletedFileIds.has(f.id)),
    }),
    'before_permanent_delete'
  );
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
  await applyManifestMutation(({ folders, files }) => ({
    folders,
    files: [fileNode, ...files],
  }));
}

export async function addNewVersionToFile(
  existingFileId: string,
  newFileMeta: {
    messageId: number;
    chatId: string;
    size: number;
    mimeType: string;
    dcId?: number;
    sha256?: string;
    isEncrypted: boolean;
    encryptionSalt?: string;
    note?: string;
  }
): Promise<void> {
  const now = Date.now();
  await applyManifestMutation(({ folders, files }) => ({
    folders,
    files: files.map((f) => {
      if (f.id !== existingFileId) return f;
      const archivedPrev: FileVersion = {
        versionId: crypto.randomUUID(),
        messageId: f.messageId,
        chatId: f.chatId,
        size: f.size,
        sha256: f.sha256,
        createdAt: f.updatedAt || f.createdAt,
        note: newFileMeta.note,
      };
      return {
        ...f,
        messageId: newFileMeta.messageId,
        chatId: newFileMeta.chatId,
        size: newFileMeta.size,
        mimeType: newFileMeta.mimeType,
        dcId: newFileMeta.dcId,
        sha256: newFileMeta.sha256,
        isEncrypted: newFileMeta.isEncrypted,
        encryptionSalt: newFileMeta.encryptionSalt,
        versions: [archivedPrev, ...(f.versions ?? [])],
        updatedAt: now,
      };
    }),
  }));
}

export async function restoreFileVersion(
  fileId: string,
  versionId: string
): Promise<void> {
  const now = Date.now();
  await applyManifestMutation(
    ({ folders, files }) => ({
      folders,
      files: files.map((f) => {
        if (f.id !== fileId || !f.versions) return f;
        const target = f.versions.find((v) => v.versionId === versionId);
        if (!target) return f;

        const archivedCurrent: FileVersion = {
          versionId: crypto.randomUUID(),
          messageId: f.messageId,
          chatId: f.chatId,
          size: f.size,
          sha256: f.sha256,
          createdAt: f.updatedAt || f.createdAt,
          note: 'Archived on version restore',
        };
        const remaining = f.versions.filter((v) => v.versionId !== versionId);
        return {
          ...f,
          messageId: target.messageId,
          chatId: target.chatId,
          size: target.size,
          sha256: target.sha256,
          versions: [archivedCurrent, ...remaining],
          updatedAt: now,
        };
      }),
    }),
    'before_version_restore'
  );
}

export async function saveAutoSortRules(rules: AutoSortRule[]): Promise<void> {
  await applyManifestMutation(({ folders, files }) => ({
    folders,
    files,
    autoSortRules: rules,
  }));
}

export async function saveDigestSettings(settings: DigestSettings): Promise<void> {
  await applyManifestMutation(({ folders, files }) => ({
    folders,
    files,
    digestSettings: settings,
  }));
}

export function previewAutoSortDryRun(): AutoSortDryRunItem[] {
  const { files, folders, autoSortRules } = useDriveStore.getState();
  return planAutoSortForExistingFiles(files, folders, autoSortRules);
}

export async function applyAutoSortRulesToExistingFiles(): Promise<number> {
  const plan = previewAutoSortDryRun();
  if (plan.length === 0) return 0;

  const now = Date.now();
  await applyManifestMutation(
    ({ folders, files }) => {
      const nextFolders = [...folders];
      const createdByName = new Map<string, string>();
      for (const f of nextFolders) {
        if (!f.trashed && f.parentId === null) {
          createdByName.set(f.name.trim().toLowerCase(), f.id);
        }
      }

      const fileTargetMap = new Map<string, string>();
      for (const item of plan) {
        let targetId = item.targetFolderId;
        if (!targetId && item.targetFolderName) {
          const key = item.targetFolderName.trim().toLowerCase();
          const existingId = createdByName.get(key);
          if (existingId) {
            targetId = existingId;
          } else {
            const newFolder: FolderNode = {
              id: crypto.randomUUID(),
              name: item.targetFolderName.trim(),
              parentId: null,
              createdAt: now,
              updatedAt: now,
              trashed: false,
            };
            nextFolders.push(newFolder);
            createdByName.set(key, newFolder.id);
            targetId = newFolder.id;
          }
        }
        if (targetId) {
          fileTargetMap.set(item.file.id, targetId);
        }
      }

      return {
        folders: nextFolders,
        files: files.map((f) => {
          const targetId = fileTargetMap.get(f.id);
          return targetId ? { ...f, folderId: targetId, updatedAt: now } : f;
        }),
      };
    },
    'before_auto_sort'
  );

  return plan.length;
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
      .flatMap((f) => [f.messageId, ...(f.versions ?? []).map((v) => v.messageId)])
  );

  const discovered: FileNode[] = [];

  for await (const message of client.iterMessages(peer, { limit: 500 })) {
    if (!(message instanceof Api.Message)) continue;
    if (existingMsgIds.has(message.id)) continue;

    if (message.media instanceof Api.MessageMediaDocument) {
      const doc = message.media.document;
      if (!(doc instanceof Api.Document)) continue;

      const rawName = getDocumentFileName(doc) || `telegram_file_${message.id}`;
      if (
        rawName === MANIFEST_FILENAME ||
        rawName.startsWith('tgcloud_snapshot_')
      ) {
        continue;
      }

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
    await applyManifestMutation(({ folders, files }) => ({
      folders,
      files: [...discovered, ...files],
    }));
  }

  return discovered.length;
}

export function exportManifestJson(): string {
  return JSON.stringify(buildCurrentManifest(), null, 2);
}

export interface BackupDryRunSummary {
  manifest: VaultManifest;
  sourceVersion: number;
  incomingFilesCount: number;
  incomingFoldersCount: number;
  currentFilesCount: number;
  currentFoldersCount: number;
  filesAdded: number;
  filesRemoved: number;
  foldersAdded: number;
  foldersRemoved: number;
  rulesCount: number;
}

export function previewImportBackupJson(rawJson: string): BackupDryRunSummary {
  const parsed = JSON.parse(rawJson) as Partial<VaultManifest>;
  if (
    !parsed ||
    (parsed.version !== 1 && parsed.version !== 2) ||
    !Array.isArray(parsed.folders) ||
    !Array.isArray(parsed.files)
  ) {
    throw new Error('Invalid TGCloud manifest JSON format (expected version 1 or 2).');
  }

  const normalized = normalizeManifest(parsed);
  const current = buildCurrentManifest();
  const currentFileIds = new Set(current.files.map((f) => f.id));
  const incomingFileIds = new Set(normalized.files.map((f) => f.id));
  const currentFolderIds = new Set(current.folders.map((f) => f.id));
  const incomingFolderIds = new Set(normalized.folders.map((f) => f.id));

  return {
    manifest: normalized,
    sourceVersion: parsed.version,
    incomingFilesCount: normalized.files.length,
    incomingFoldersCount: normalized.folders.length,
    currentFilesCount: current.files.length,
    currentFoldersCount: current.folders.length,
    filesAdded: normalized.files.filter((f) => !currentFileIds.has(f.id)).length,
    filesRemoved: current.files.filter((f) => !incomingFileIds.has(f.id)).length,
    foldersAdded: normalized.folders.filter((f) => !currentFolderIds.has(f.id)).length,
    foldersRemoved: current.folders.filter((f) => !incomingFolderIds.has(f.id)).length,
    rulesCount: normalized.autoSortRules?.length ?? 0,
  };
}

export async function applyImportedManifest(manifest: VaultManifest): Promise<void> {
  const maxSnaps = useSettingsStore.getState().maxManifestSnapshots;
  await saveManifestSnapshot(buildCurrentManifest(), 'before_backup_restore', maxSnaps);

  const next: VaultManifest = {
    ...normalizeManifest(manifest),
    updatedAt: Date.now(),
  };

  await persistManifestLocally(
    next,
    getActiveChatId(),
    useDriveStore.getState().manifestMessageId
  );
  hasPendingLocalDirty = true;
  await syncManifestNow();
}

export async function importManifestJson(rawJson: string): Promise<void> {
  const summary = previewImportBackupJson(rawJson);
  await applyImportedManifest(summary.manifest);
}

export async function switchActiveVaultChannel(chatId: string): Promise<void> {
  useSettingsStore.getState().setVaultChatId(chatId);
  await initializeVaultAndManifest();
}
