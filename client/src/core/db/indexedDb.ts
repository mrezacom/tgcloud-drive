import Dexie, { type Table } from 'dexie';
import type {
  AutoSortRule,
  DigestSettings,
  FileNode,
  FolderNode,
  ManifestSnapshotRecord,
  VaultManifest,
} from '../../types/drive';

export interface ManifestRecord {
  id: string; // "current"
  version: 1 | 2;
  updatedAt: number;
  manifestMessageId: number | null;
  chatId: string;
  autoSortRules?: AutoSortRule[];
  digestSettings?: DigestSettings;
}

export interface ThumbnailRecord {
  fileId: string;
  blob: Blob;
  mimeType: string;
  updatedAt: number;
}

export interface SessionRecord {
  key: string;
  value: string;
  updatedAt: number;
}

export const DEFAULT_DIGEST_SETTINGS: DigestSettings = {
  enabled: false,
  interval: 'weekly',
  lastSentAt: null,
};

export function normalizeManifest(raw: Partial<VaultManifest>): VaultManifest {
  const folders: FolderNode[] = Array.isArray(raw.folders)
    ? raw.folders.map((f) => ({
        id: String(f.id),
        name: String(f.name || 'Folder'),
        parentId: f.parentId ?? null,
        color: f.color,
        createdAt: Number(f.createdAt) || Date.now(),
        updatedAt: Number(f.updatedAt) || Date.now(),
        trashed: Boolean(f.trashed),
      }))
    : [];

  const files: FileNode[] = Array.isArray(raw.files)
    ? raw.files.map((f) => ({
        id: String(f.id),
        name: String(f.name || 'file'),
        folderId: f.folderId ?? null,
        size: Number(f.size) || 0,
        mimeType: String(f.mimeType || 'application/octet-stream'),
        messageId: Number(f.messageId),
        chatId: String(f.chatId),
        dcId: f.dcId,
        sha256: f.sha256,
        tags: Array.isArray(f.tags) ? f.tags.filter((t) => typeof t === 'string' && t.trim()) : undefined,
        versions: Array.isArray(f.versions) ? f.versions : undefined,
        isEncrypted: Boolean(f.isEncrypted),
        encryptionSalt: f.encryptionSalt,
        encryptionIv: f.encryptionIv,
        starred: Boolean(f.starred),
        trashed: Boolean(f.trashed),
        createdAt: Number(f.createdAt) || Date.now(),
        updatedAt: Number(f.updatedAt) || Date.now(),
      }))
    : [];

  return {
    version: 2,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    folders,
    files,
    autoSortRules: Array.isArray(raw.autoSortRules) ? raw.autoSortRules : [],
    digestSettings: raw.digestSettings ?? { ...DEFAULT_DIGEST_SETTINGS },
  };
}

class TGCloudDatabase extends Dexie {
  manifest!: Table<ManifestRecord, string>;
  folders!: Table<FolderNode, string>;
  files!: Table<FileNode, string>;
  thumbnails!: Table<ThumbnailRecord, string>;
  sessions!: Table<SessionRecord, string>;
  snapshots!: Table<ManifestSnapshotRecord, string>;

  constructor() {
    super('tgcloud_drive_db');
    this.version(1).stores({
      manifest: '&id, chatId, updatedAt',
      folders: '&id, parentId, trashed, updatedAt',
      files: '&id, folderId, messageId, chatId, mimeType, starred, trashed, updatedAt',
      thumbnails: '&fileId, updatedAt',
      sessions: '&key, updatedAt',
    });
    this.version(2).stores({
      manifest: '&id, chatId, updatedAt',
      folders: '&id, parentId, trashed, updatedAt',
      files: '&id, folderId, messageId, chatId, mimeType, starred, trashed, updatedAt',
      thumbnails: '&fileId, updatedAt',
      sessions: '&key, updatedAt',
      snapshots: '&id, createdAt',
    });
  }
}

export const db = new TGCloudDatabase();

export async function getSessionValue(key: string): Promise<string | null> {
  try {
    const row = await db.sessions.get(key);
    if (row) return row.value;
  } catch {
    // Fallback to localStorage below
  }
  try {
    return localStorage.getItem(`tgcloud_${key}`);
  } catch {
    return null;
  }
}

export async function setSessionValue(key: string, value: string): Promise<void> {
  try {
    localStorage.setItem(`tgcloud_${key}`, value);
  } catch {
    // ignore storage quota errors
  }
  try {
    await db.sessions.put({
      key,
      value,
      updatedAt: Date.now(),
    });
  } catch {
    // ignore Dexie errors
  }
}

export async function deleteSessionValue(key: string): Promise<void> {
  try {
    localStorage.removeItem(`tgcloud_${key}`);
  } catch {
    // ignore
  }
  try {
    await db.sessions.delete(key);
  } catch {
    // ignore
  }
}

export async function loadLocalManifestSnapshot(): Promise<{
  manifest: VaultManifest;
  meta: ManifestRecord | null;
}> {
  const [meta, folders, files] = await Promise.all([
    db.manifest.get('current'),
    db.folders.toArray(),
    db.files.toArray(),
  ]);

  return {
    manifest: {
      version: 2,
      updatedAt: meta?.updatedAt ?? 0,
      folders,
      files,
      autoSortRules: meta?.autoSortRules ?? [],
      digestSettings: meta?.digestSettings ?? { ...DEFAULT_DIGEST_SETTINGS },
    },
    meta: meta ?? null,
  };
}

export async function replaceLocalManifest(
  manifest: VaultManifest,
  chatId: string,
  manifestMessageId: number | null
): Promise<void> {
  const normalized = normalizeManifest(manifest);
  await db.transaction('rw', db.manifest, db.folders, db.files, async () => {
    await db.folders.clear();
    await db.files.clear();

    if (normalized.folders.length > 0) {
      await db.folders.bulkPut(normalized.folders);
    }
    if (normalized.files.length > 0) {
      await db.files.bulkPut(normalized.files);
    }

    await db.manifest.put({
      id: 'current',
      version: 2,
      updatedAt: normalized.updatedAt,
      manifestMessageId,
      chatId,
      autoSortRules: normalized.autoSortRules ?? [],
      digestSettings: normalized.digestSettings ?? { ...DEFAULT_DIGEST_SETTINGS },
    });
  });
}

export async function saveManifestSnapshot(
  manifest: VaultManifest,
  reason: string,
  maxSnapshots = 10,
  vaultBackupMessageId?: number
): Promise<ManifestSnapshotRecord> {
  const record: ManifestSnapshotRecord = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    filesCount: manifest.files.length,
    foldersCount: manifest.folders.length,
    reason,
    vaultBackupMessageId,
    manifestJson: JSON.stringify(normalizeManifest(manifest)),
  };

  await db.snapshots.put(record);
  const all = await db.snapshots.orderBy('createdAt').reverse().toArray();
  const limit = Math.max(1, Math.min(25, maxSnapshots));
  if (all.length > limit) {
    const staleIds = all.slice(limit).map((s) => s.id);
    await db.snapshots.bulkDelete(staleIds);
  }
  return record;
}

export async function listManifestSnapshots(): Promise<ManifestSnapshotRecord[]> {
  return db.snapshots.orderBy('createdAt').reverse().toArray();
}

export async function deleteManifestSnapshot(id: string): Promise<void> {
  await db.snapshots.delete(id);
}

export async function clearDriveDatabase(): Promise<void> {
  await db.transaction(
    'rw',
    [db.manifest, db.folders, db.files, db.thumbnails, db.sessions, db.snapshots],
    async () => {
      await Promise.all([
        db.manifest.clear(),
        db.folders.clear(),
        db.files.clear(),
        db.thumbnails.clear(),
        db.sessions.clear(),
        db.snapshots.clear(),
      ]);
    }
  );
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('tgcloud_') && k !== 'tgcloud_settings') {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}
