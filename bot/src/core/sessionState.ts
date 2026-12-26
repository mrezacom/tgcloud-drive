import type { BotLang } from '../i18n/index.js';
import type { FolderColorId } from './manifestStore.js';

export type ExplorerViewMode = 'folder' | 'starred' | 'recent' | 'trash';

export type PendingAction =
  | { type: 'mkdir'; parentFolderId: string | null; panelMessageId?: number }
  | { type: 'mkdir_upload'; pendingUploadId: string; pickerMessageId?: number }
  | { type: 'rename'; nodeId: string; panelMessageId?: number }
  | { type: 'search'; panelMessageId?: number }
  | { type: 'tags'; fileId: string; panelMessageId?: number };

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
  activeVersionFileId: string | null;
  lastSearchQuery: string | null;
  panelMessageId: number | null;
  panelIsPhoto: boolean;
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
      activeVersionFileId: null,
      lastSearchQuery: null,
      panelMessageId: null,
      panelIsPhoto: false,
      pendingUploads: new Map(),
    };
    sessions.set(userId, state);
  }
  return state;
}

export function createShortToken(): string {
  return Math.random().toString(36).slice(2, 10);
}

export const BOT_FOLDER_COLORS: Array<{ id: FolderColorId; emoji: string; labelEn: string; labelFa: string }> = [
  { id: 'indigo', emoji: '🟣', labelEn: 'Indigo', labelFa: 'نیلی' },
  { id: 'sky', emoji: '🔵', labelEn: 'Sky', labelFa: 'آبی' },
  { id: 'emerald', emoji: '🟢', labelEn: 'Emerald', labelFa: 'سبز' },
  { id: 'amber', emoji: '🟡', labelEn: 'Amber', labelFa: 'زرد' },
  { id: 'rose', emoji: '🔴', labelEn: 'Rose', labelFa: 'قرمز' },
  { id: 'violet', emoji: '🪻', labelEn: 'Violet', labelFa: 'بنفش' },
  { id: 'cyan', emoji: '🩵', labelEn: 'Cyan', labelFa: 'فیروزه‌ای' },
  { id: 'slate', emoji: '⚪', labelEn: 'Slate', labelFa: 'خاکستری' },
];

export function getFolderColorEmoji(color?: string): string {
  return BOT_FOLDER_COLORS.find((c) => c.id === color)?.emoji ?? '📁';
}
