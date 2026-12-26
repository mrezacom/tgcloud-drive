export interface FolderNode {
  id: string;           // UUIDv4
  name: string;
  parentId: string | null;
  createdAt: number;
  updatedAt: number;
  trashed: boolean;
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

export interface VaultChannelInfo {
  id: string;           // "me" or Telegram channel/supergroup peer id string
  title: string;
  isSavedMessages: boolean;
  isCreator: boolean;
  accessHash?: string;
}
