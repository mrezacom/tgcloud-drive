import type { BotLang } from '../i18n/index.js';

export type ExplorerViewMode = 'folder' | 'starred' | 'recent' | 'trash';

export type PendingAction =
  | { type: 'mkdir'; parentFolderId: string | null; panelMessageId?: number }
  | { type: 'mkdir_upload'; pendingUploadId: string; pickerMessageId?: number }
  | { type: 'rename'; nodeId: string; panelMessageId?: number }
  | { type: 'search'; panelMessageId?: number };

export interface PendingUploadItem {
  id: string;              // short 8-char ID so callback_data stays <= 64 bytes
  vaultMessageId: number;
  name: string;
  size: number;
  mimeType: string;
  createdAt: number;
}

export interface AdminSessionState {
  userId: number;
  lang: BotLang;
  currentFolderId: string | null;
  viewMode: ExplorerViewMode;
  page: number;
  quickUploadEnabled: boolean;
  quickUploadFolderId: string | null;
  pendingAction: PendingAction | null;
  pendingMoveNodeId: string | null;
  lastSearchQuery: string | null;
  panelMessageId: number | null;
  pendingUploads: Map<string, PendingUploadItem>;
}

const sessions = new Map<number, AdminSessionState>();
let defaultLang: BotLang = 'fa';

export function setDefaultBotLang(lang: BotLang): void {
  defaultLang = lang;
}

export function getAdminSession(userId: number): AdminSessionState {
  let state = sessions.get(userId);
  if (!state) {
    state = {
      userId,
      lang: defaultLang,
      currentFolderId: null,
      viewMode: 'folder',
      page: 0,
      quickUploadEnabled: false,
      quickUploadFolderId: null,
      pendingAction: null,
      pendingMoveNodeId: null,
      lastSearchQuery: null,
      panelMessageId: null,
      pendingUploads: new Map(),
    };
    sessions.set(userId, state);
  }
  return state;
}

export function createShortToken(): string {
  return Math.random().toString(36).slice(2, 10);
}
