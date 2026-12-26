import https from 'node:https';
import type http from 'node:http';
import { InputFile, type Api } from 'grammy';
import { v4 as uuidv4 } from 'uuid';
import type { BotEnv } from '../env.js';

// Exact schema parity with client/src/types/drive.ts
export interface FolderNode {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
  updatedAt: number;
  trashed: boolean;
}

export interface FileNode {
  id: string;
  name: string;
  folderId: string | null;
  size: number;
  mimeType: string;
  messageId: number;
  chatId: string;
  dcId?: number;
  sha256?: string;
  isEncrypted: boolean;
  encryptionSalt?: string;
  encryptionIv?: string;
  starred: boolean;
  trashed: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface VaultManifest {
  version: 1;
  updatedAt: number;
  folders: FolderNode[];
  files: FileNode[];
}

export const MANIFEST_FILENAME = 'tgcloud_manifest.json';
const MANIFEST_CAPTION_PREFIX = '#tgcloud_manifest_v1';

export class ManifestStore {
  private readonly api: Api;
  private readonly env: BotEnv;
  private readonly agent: http.Agent | undefined;

  private cachedManifest: VaultManifest = {
    version: 1,
    updatedAt: 0,
    folders: [],
    files: [],
  };
  private pinnedManifestMessageId: number | null = null;
  private lastSyncedAt = 0;
  private lastRemoteCheckAt = 0;
  private initialized = false;
  private lockTail: Promise<void> = Promise.resolve();

  constructor(api: Api, env: BotEnv, agent?: http.Agent) {
    this.api = api;
    this.env = env;
    this.agent = agent;
  }

  public getVaultChannelId(): string {
    if (!this.env.tgVaultChannelId) {
      throw new Error('TG_VAULT_CHANNEL_ID is not configured in .env.');
    }
    return this.env.tgVaultChannelId;
  }

  public getLastSyncedAt(): number {
    return this.lastSyncedAt;
  }

  public getPinnedMessageId(): number | null {
    return this.pinnedManifestMessageId;
  }

  private async withLock<T>(fn: () => Promise<T>): Promise<T> {
    const previous = this.lockTail;
    let release!: () => void;
    this.lockTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private downloadBotFileText(filePath: string): Promise<string> {
    const token = this.env.tgBotToken;
    if (!token) {
      return Promise.reject(new Error('TG_BOT_TOKEN is missing.'));
    }
    const fileUrl = `https://api.telegram.org/file/bot${token}/${filePath}`;

    return new Promise((resolve, reject) => {
      const req = https.get(
        fileUrl,
        {
          ...(this.agent ? { agent: this.agent } : {}),
          timeout: 20_000,
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            reject(
              new Error(`Failed downloading manifest file (HTTP ${res.statusCode ?? 0}).`)
            );
            return;
          }
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => {
            resolve(Buffer.concat(chunks).toString('utf8'));
          });
          res.on('error', reject);
        }
      );

      req.on('timeout', () => {
        req.destroy(new Error('Timed out downloading manifest from Telegram.'));
      });
      req.on('error', reject);
    });
  }

  private async pullLatestUnlocked(): Promise<VaultManifest> {
    const chatId = this.getVaultChannelId();
    const chat = await this.api.getChat(chatId);
    const pinned = 'pinned_message' in chat ? chat.pinned_message : undefined;

    if (
      pinned &&
      'document' in pinned &&
      pinned.document &&
      pinned.document.file_name === MANIFEST_FILENAME
    ) {
      // Skip re-downloading if we already hold this exact pinned message ID
      if (this.initialized && this.pinnedManifestMessageId === pinned.message_id) {
        this.lastRemoteCheckAt = Date.now();
        return this.cachedManifest;
      }

      const fileInfo = await this.api.getFile(pinned.document.file_id);
      if (!fileInfo.file_path) {
        throw new Error('Telegram did not return a file_path for tgcloud_manifest.json.');
      }
      const rawJson = await this.downloadBotFileText(fileInfo.file_path);
      const parsed = JSON.parse(rawJson) as Partial<VaultManifest>;
      if (
        parsed &&
        parsed.version === 1 &&
        Array.isArray(parsed.folders) &&
        Array.isArray(parsed.files)
      ) {
        this.cachedManifest = {
          version: 1,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
          folders: parsed.folders,
          files: parsed.files,
        };
        this.pinnedManifestMessageId = pinned.message_id;
        this.lastSyncedAt = Date.now();
        this.lastRemoteCheckAt = Date.now();
        this.initialized = true;
        return this.cachedManifest;
      }
    }

    this.initialized = true;
    this.lastSyncedAt = Date.now();
    this.lastRemoteCheckAt = Date.now();
    return this.cachedManifest;
  }

  private async pushManifestUnlocked(next: VaultManifest): Promise<void> {
    const chatId = this.getVaultChannelId();
    const previousMsgId = this.pinnedManifestMessageId;

    const jsonBuffer = Buffer.from(JSON.stringify(next), 'utf8');
    const caption = `${MANIFEST_CAPTION_PREFIX} | files=${next.files.length} | updated=${next.updatedAt}`;

    const sent = await this.api.sendDocument(
      chatId,
      new InputFile(jsonBuffer, MANIFEST_FILENAME),
      {
        caption,
        disable_notification: true,
      }
    );

    try {
      await this.api.pinChatMessage(chatId, sent.message_id, {
        disable_notification: true,
      });
    } catch (err) {
      throw new Error(
        `Uploaded manifest, but failed to pin message in vault channel: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }

    if (previousMsgId && previousMsgId !== sent.message_id) {
      try {
        await this.api.deleteMessage(chatId, previousMsgId);
      } catch {
        // Ignore if previous manifest message was already deleted manually
      }
    }

    this.cachedManifest = next;
    this.pinnedManifestMessageId = sent.message_id;
    this.lastSyncedAt = Date.now();
    this.lastRemoteCheckAt = Date.now();
    this.initialized = true;
  }

  public async getManifest(forceRefresh = false): Promise<VaultManifest> {
    if (!forceRefresh && this.initialized && Date.now() - this.lastRemoteCheckAt < 5000) {
      return this.cachedManifest;
    }
    return this.withLock(async () => {
      if (forceRefresh) {
        this.pinnedManifestMessageId = null;
      }
      return this.pullLatestUnlocked();
    });
  }

  public async forceSyncFromRemote(): Promise<VaultManifest> {
    return this.withLock(async () => {
      this.pinnedManifestMessageId = null;
      return this.pullLatestUnlocked();
    });
  }

  public async forcePushManifest(): Promise<VaultManifest> {
    return this.withLock(async () => {
      await this.pullLatestUnlocked();
      const next: VaultManifest = {
        version: 1,
        updatedAt: Date.now(),
        folders: [...this.cachedManifest.folders],
        files: [...this.cachedManifest.files],
      };
      await this.pushManifestUnlocked(next);
      return next;
    });
  }

  private async mutate(
    mutator: (folders: FolderNode[], files: FileNode[]) => {
      folders: FolderNode[];
      files: FileNode[];
    }
  ): Promise<VaultManifest> {
    return this.withLock(async () => {
      // Pull latest pinned manifest if changed externally (e.g., from Web App)
      const latest = await this.pullLatestUnlocked();
      const updated = mutator(
        latest.folders.map((f) => ({ ...f })),
        latest.files.map((f) => ({ ...f }))
      );
      const next: VaultManifest = {
        version: 1,
        updatedAt: Date.now(),
        folders: updated.folders,
        files: updated.files,
      };
      await this.pushManifestUnlocked(next);
      return next;
    });
  }

  public async addFile(params: {
    name: string;
    folderId: string | null;
    size: number;
    mimeType: string;
    messageId: number;
  }): Promise<FileNode> {
    const now = Date.now();
    const newFile: FileNode = {
      id: uuidv4(),
      name: params.name,
      folderId: params.folderId,
      size: params.size,
      mimeType: params.mimeType,
      messageId: params.messageId,
      chatId: this.getVaultChannelId(),
      isEncrypted: false,
      starred: false,
      trashed: false,
      createdAt: now,
      updatedAt: now,
    };

    await this.mutate((folders, files) => ({
      folders,
      files: [newFile, ...files],
    }));

    return newFile;
  }

  public async createFolder(
    name: string,
    parentId: string | null
  ): Promise<FolderNode> {
    const trimmed = name.trim() || 'Untitled Folder';
    const now = Date.now();
    const folder: FolderNode = {
      id: uuidv4(),
      name: trimmed,
      parentId,
      createdAt: now,
      updatedAt: now,
      trashed: false,
    };

    await this.mutate((folders, files) => ({
      folders: [...folders, folder],
      files,
    }));

    return folder;
  }

  public async renameNode(nodeId: string, newName: string): Promise<boolean> {
    const trimmed = newName.trim();
    if (!trimmed) return false;
    const now = Date.now();
    let found = false;

    await this.mutate((folders, files) => ({
      folders: folders.map((f) => {
        if (f.id === nodeId) {
          found = true;
          return { ...f, name: trimmed, updatedAt: now };
        }
        return f;
      }),
      files: files.map((f) => {
        if (f.id === nodeId) {
          found = true;
          return { ...f, name: trimmed, updatedAt: now };
        }
        return f;
      }),
    }));

    return found;
  }

  public async moveNode(
    nodeId: string,
    targetFolderId: string | null
  ): Promise<void> {
    const now = Date.now();
    await this.mutate((folders, files) => {
      if (targetFolderId && isDescendantOrSelf(folders, targetFolderId, nodeId)) {
        return { folders, files };
      }
      return {
        folders: folders.map((f) =>
          f.id === nodeId && f.id !== targetFolderId
            ? { ...f, parentId: targetFolderId, updatedAt: now }
            : f
        ),
        files: files.map((f) =>
          f.id === nodeId ? { ...f, folderId: targetFolderId, updatedAt: now } : f
        ),
      };
    });
  }

  public async toggleStar(fileId: string): Promise<boolean | null> {
    const now = Date.now();
    let nextStar: boolean | null = null;

    await this.mutate((folders, files) => ({
      folders,
      files: files.map((f) => {
        if (f.id === fileId) {
          nextStar = !f.starred;
          return { ...f, starred: nextStar, updatedAt: now };
        }
        return f;
      }),
    }));

    return nextStar;
  }

  public async trashNode(nodeId: string): Promise<void> {
    const now = Date.now();
    const rootSet = new Set([nodeId]);

    await this.mutate((folders, files) => {
      const folderIdsToTrash = collectDescendantFolderIds(folders, rootSet);
      return {
        folders: folders.map((f) =>
          folderIdsToTrash.has(f.id) ? { ...f, trashed: true, updatedAt: now } : f
        ),
        files: files.map((f) =>
          f.id === nodeId || (f.folderId && folderIdsToTrash.has(f.folderId))
            ? { ...f, trashed: true, updatedAt: now }
            : f
        ),
      };
    });
  }

  public async restoreNode(nodeId: string): Promise<void> {
    const now = Date.now();
    const rootSet = new Set([nodeId]);

    await this.mutate((folders, files) => {
      const folderIdsToRestore = collectDescendantFolderIds(folders, rootSet);
      const trashedFolderIds = new Set(
        folders
          .filter((f) => f.trashed && !folderIdsToRestore.has(f.id))
          .map((f) => f.id)
      );

      return {
        folders: folders.map((f) => {
          if (!folderIdsToRestore.has(f.id)) return f;
          const parentTrashed = f.parentId && trashedFolderIds.has(f.parentId);
          return {
            ...f,
            parentId: parentTrashed ? null : f.parentId,
            trashed: false,
            updatedAt: now,
          };
        }),
        files: files.map((f) => {
          const match =
            f.id === nodeId || (f.folderId && folderIdsToRestore.has(f.folderId));
          if (!match) return f;
          const parentTrashed = f.folderId && trashedFolderIds.has(f.folderId);
          return {
            ...f,
            folderId: parentTrashed ? null : f.folderId,
            trashed: false,
            updatedAt: now,
          };
        }),
      };
    });
  }

  public async deleteNodePermanently(nodeId: string): Promise<void> {
    const chatId = this.getVaultChannelId();
    const toDeleteMessageIds: number[] = [];

    await this.mutate((folders, files) => {
      const folderIdsToDelete = collectDescendantFolderIds(
        folders,
        new Set([nodeId])
      );
      const filesToDelete = files.filter(
        (f) => f.id === nodeId || (f.folderId && folderIdsToDelete.has(f.folderId))
      );
      for (const f of filesToDelete) {
        toDeleteMessageIds.push(f.messageId);
      }
      const deletedSet = new Set(filesToDelete.map((f) => f.id));
      return {
        folders: folders.filter((f) => !folderIdsToDelete.has(f.id)),
        files: files.filter((f) => !deletedSet.has(f.id)),
      };
    });

    for (const msgId of toDeleteMessageIds) {
      try {
        await this.api.deleteMessage(chatId, msgId);
      } catch {
        // Ignore if message was already deleted or older than 48h in non-channel
      }
    }
  }

  public async emptyTrashPermanently(): Promise<number> {
    const chatId = this.getVaultChannelId();
    const toDeleteMessageIds: number[] = [];

    await this.mutate((folders, files) => {
      const trashedFolders = new Set(folders.filter((f) => f.trashed).map((f) => f.id));
      const trashedFiles = files.filter(
        (f) => f.trashed || (f.folderId && trashedFolders.has(f.folderId))
      );
      for (const f of trashedFiles) {
        toDeleteMessageIds.push(f.messageId);
      }
      const trashedFileIds = new Set(trashedFiles.map((f) => f.id));
      return {
        folders: folders.filter((f) => !trashedFolders.has(f.id)),
        files: files.filter((f) => !trashedFileIds.has(f.id)),
      };
    });

    for (const msgId of toDeleteMessageIds) {
      try {
        await this.api.deleteMessage(chatId, msgId);
      } catch {
        // ignore
      }
    }

    return toDeleteMessageIds.length;
  }
}

export function collectDescendantFolderIds(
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

export function isDescendantOrSelf(
  folders: FolderNode[],
  candidateFolderId: string | null,
  movingFolderId: string
): boolean {
  if (!candidateFolderId) return false;
  if (candidateFolderId === movingFolderId) return true;
  const byId = new Map(folders.map((f) => [f.id, f]));
  const seen = new Set<string>();
  let cursor: string | null = candidateFolderId;
  while (cursor && !seen.has(cursor)) {
    if (cursor === movingFolderId) return true;
    seen.add(cursor);
    cursor = byId.get(cursor)?.parentId ?? null;
  }
  return false;
}

export function getFolderPathString(
  folders: FolderNode[],
  folderId: string | null,
  rootLabel = 'Root'
): string {
  if (!folderId) return rootLabel;
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parts: string[] = [];
  const seen = new Set<string>();
  let cursor: string | null = folderId;
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const node = byId.get(cursor);
    if (!node) break;
    parts.unshift(node.name);
    cursor = node.parentId;
  }
  return parts.length === 0 ? rootLabel : `${rootLabel} / ${parts.join(' / ')}`;
}

export function getStorageStats(manifest: VaultManifest): {
  activeFilesCount: number;
  activeFoldersCount: number;
  totalBytes: number;
} {
  const activeFiles = manifest.files.filter((f) => !f.trashed);
  const activeFolders = manifest.folders.filter((f) => !f.trashed);
  const totalBytes = activeFiles.reduce((sum, f) => sum + f.size, 0);
  return {
    activeFilesCount: activeFiles.length,
    activeFoldersCount: activeFolders.length,
    totalBytes,
  };
}
