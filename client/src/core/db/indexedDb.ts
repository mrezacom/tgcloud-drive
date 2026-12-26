import Dexie, { type Table } from 'dexie';
import type { FileNode, FolderNode, VaultManifest } from '../../types/drive';

export interface ManifestRecord {
  id: string; // "current"
  version: 1;
  updatedAt: number;
  manifestMessageId: number | null;
  chatId: string;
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

class TGCloudDatabase extends Dexie {
  manifest!: Table<ManifestRecord, string>;
  folders!: Table<FolderNode, string>;
  files!: Table<FileNode, string>;
  thumbnails!: Table<ThumbnailRecord, string>;
  sessions!: Table<SessionRecord, string>;

  constructor() {
    super('tgcloud_drive_db');
    this.version(1).stores({
      manifest: '&id, chatId, updatedAt',
      folders: '&id, parentId, trashed, updatedAt',
      files: '&id, folderId, messageId, chatId, mimeType, starred, trashed, updatedAt',
      thumbnails: '&fileId, updatedAt',
      sessions: '&key, updatedAt',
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
      version: 1,
      updatedAt: meta?.updatedAt ?? 0,
      folders,
      files,
    },
    meta: meta ?? null,
  };
}

export async function replaceLocalManifest(
  manifest: VaultManifest,
  chatId: string,
  manifestMessageId: number | null
): Promise<void> {
  await db.transaction('rw', db.manifest, db.folders, db.files, async () => {
    await db.folders.clear();
    await db.files.clear();

    if (manifest.folders.length > 0) {
      await db.folders.bulkPut(manifest.folders);
    }
    if (manifest.files.length > 0) {
      await db.files.bulkPut(manifest.files);
    }

    await db.manifest.put({
      id: 'current',
      version: 1,
      updatedAt: manifest.updatedAt,
      manifestMessageId,
      chatId,
    });
  });
}

export async function clearDriveDatabase(): Promise<void> {
  await db.transaction(
    'rw',
    [db.manifest, db.folders, db.files, db.thumbnails, db.sessions],
    async () => {
      await Promise.all([
        db.manifest.clear(),
        db.folders.clear(),
        db.files.clear(),
        db.thumbnails.clear(),
        db.sessions.clear(),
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
