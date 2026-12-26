export type FolderColorId =
  | 'indigo'
  | 'sky'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'violet'
  | 'cyan'
  | 'slate';

export interface FolderNode {
  id: string;           // UUIDv4
  name: string;
  parentId: string | null;
  color?: FolderColorId | string;
  createdAt: number;
  updatedAt: number;
  trashed: boolean;
}

export interface FileVersion {
  versionId: string;
  messageId: number;
  chatId: string;
  size: number;
  sha256?: string;
  createdAt: number;
  note?: string;
}

export interface FileNode {
  id: string;           // UUIDv4
  name: string;
  folderId: string | null;
  size: number;         // bytes
  mimeType: string;
  messageId: number;    // Telegram message ID in vault channel
  chatId: string;       // Vault channel ID ("me" for Saved Messages or numeric channel ID string)
  dcId?: number;
  sha256?: string;
  tags?: string[];
  versions?: FileVersion[];
  isEncrypted: boolean;
  encryptionSalt?: string;
  encryptionIv?: string;
  starred: boolean;
  trashed: boolean;
  createdAt: number;
  updatedAt: number;
}

export type AutoSortMatchGroup =
  | 'images'
  | 'videos'
  | 'audio'
  | 'documents'
  | 'archives'
  | 'encrypted'
  | 'any';

export interface AutoSortRule {
  id: string;
  name: string;
  matchGroup: AutoSortMatchGroup;
  minSizeBytes?: number;
  maxSizeBytes?: number;
  targetFolderId: string | null;
  targetFolderName?: string;
  autoCreateFolder?: boolean;
  enabled: boolean;
}

export interface DigestSettings {
  enabled: boolean;
  interval: 'weekly' | 'monthly';
  lastSentAt: number | null;
}

export interface VaultManifest {
  version: 1 | 2;
  updatedAt: number;
  folders: FolderNode[];
  files: FileNode[];
  autoSortRules?: AutoSortRule[];
  digestSettings?: DigestSettings;
}

export interface ManifestSnapshotRecord {
  id: string;
  createdAt: number;
  filesCount: number;
  foldersCount: number;
  reason: string;
  vaultBackupMessageId?: number;
  manifestJson: string;
}

export type SortField = 'name' | 'size' | 'updatedAt' | 'mimeType';
export type SortDirection = 'asc' | 'desc';

export interface SortConfig {
  field: SortField;
  direction: SortDirection;
}

export type ViewMode = 'grid' | 'list';

export type QuickFilter =
  | 'all'
  | 'recent'
  | 'photos'
  | 'videos'
  | 'audio'
  | 'documents'
  | 'starred'
  | 'trash';

export type FileTypeFilter =
  | 'video'
  | 'image'
  | 'document'
  | 'archive'
  | 'encrypted'
  | 'audio';

export interface SearchFilters {
  query: string;
  types: FileTypeFilter[];
  minMB: string;
  maxMB: string;
  dateFrom: string;
  dateTo: string;
  tags: string[];
  tagMatchMode: 'AND' | 'OR';
}

export interface FilterPreset {
  id: string;
  name: string;
  filters: SearchFilters;
}

export interface VaultChannelInfo {
  id: string;           // "me" or Telegram channel/supergroup peer id string
  title: string;
  isSavedMessages: boolean;
  isCreator: boolean;
  accessHash?: string;
}
