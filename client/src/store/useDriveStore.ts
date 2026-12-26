import { create } from 'zustand';
import type {
  FileNode,
  FolderNode,
  QuickFilter,
  SortConfig,
  VaultChannelInfo,
  VaultManifest,
  ViewMode,
} from '../types/drive';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error';
export type SettingsTab = 'network' | 'vault' | 'security';

interface DriveState {
  folders: FolderNode[];
  files: FileNode[];
  manifestUpdatedAt: number;
  manifestMessageId: number | null;

  vaultChannels: VaultChannelInfo[];
  activeVault: VaultChannelInfo | null;
  syncStatus: SyncStatus;
  syncError: string | null;

  currentFolderId: string | null;
  quickFilter: QuickFilter;
  viewMode: ViewMode;
  sort: SortConfig;
  searchQuery: string;

  selectedIds: string[];
  lastSelectedId: string | null;

  previewFileId: string | null;
  infoFileId: string | null;
  isCommandPaletteOpen: boolean;
  isSettingsOpen: boolean;
  settingsTab: SettingsTab;

  hydrateFromManifest: (manifest: VaultManifest, manifestMessageId: number | null) => void;
  setFoldersAndFiles: (folders: FolderNode[], files: FileNode[], updatedAt?: number) => void;
  setManifestMessageId: (messageId: number | null) => void;
  setVaultChannels: (channels: VaultChannelInfo[], active: VaultChannelInfo | null) => void;
  setSyncStatus: (status: SyncStatus, error?: string | null) => void;

  setCurrentFolder: (folderId: string | null) => void;
  setQuickFilter: (filter: QuickFilter) => void;
  setViewMode: (viewMode: ViewMode) => void;
  setSort: (sort: SortConfig) => void;
  setSearchQuery: (searchQuery: string) => void;

  selectSingle: (id: string) => void;
  toggleSelect: (id: string) => void;
  selectRange: (orderedIds: string[], targetId: string) => void;
  selectAll: (ids: string[]) => void;
  clearSelection: () => void;

  openPreview: (fileId: string) => void;
  closePreview: () => void;
  openInfo: (fileId: string) => void;
  closeInfo: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  openSettings: (tab?: SettingsTab) => void;
  closeSettings: () => void;
  resetDrive: () => void;
}

export const useDriveStore = create<DriveState>((set, get) => ({
  folders: [],
  files: [],
  manifestUpdatedAt: 0,
  manifestMessageId: null,

  vaultChannels: [],
  activeVault: null,
  syncStatus: 'idle',
  syncError: null,

  currentFolderId: null,
  quickFilter: 'all',
  viewMode: 'grid',
  sort: { field: 'updatedAt', direction: 'desc' },
  searchQuery: '',

  selectedIds: [],
  lastSelectedId: null,

  previewFileId: null,
  infoFileId: null,
  isCommandPaletteOpen: false,
  isSettingsOpen: false,
  settingsTab: 'network',

  hydrateFromManifest: (manifest, manifestMessageId) =>
    set({
      folders: manifest.folders,
      files: manifest.files,
      manifestUpdatedAt: manifest.updatedAt,
      manifestMessageId,
    }),

  setFoldersAndFiles: (folders, files, updatedAt = Date.now()) =>
    set({
      folders,
      files,
      manifestUpdatedAt: updatedAt,
    }),

  setManifestMessageId: (manifestMessageId) => set({ manifestMessageId }),

  setVaultChannels: (vaultChannels, activeVault) =>
    set({ vaultChannels, activeVault }),

  setSyncStatus: (syncStatus, syncError = null) =>
    set({ syncStatus, syncError }),

  setCurrentFolder: (currentFolderId) =>
    set({
      currentFolderId,
      quickFilter: 'all',
      selectedIds: [],
      lastSelectedId: null,
    }),

  setQuickFilter: (quickFilter) =>
    set({
      quickFilter,
      ...(quickFilter !== 'all' ? { currentFolderId: null } : {}),
      selectedIds: [],
      lastSelectedId: null,
    }),

  setViewMode: (viewMode) => set({ viewMode }),
  setSort: (sort) => set({ sort }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),

  selectSingle: (id) => set({ selectedIds: [id], lastSelectedId: id }),

  toggleSelect: (id) => {
    const current = get().selectedIds;
    const exists = current.includes(id);
    const next = exists ? current.filter((x) => x !== id) : [...current, id];
    set({ selectedIds: next, lastSelectedId: id });
  },

  selectRange: (orderedIds, targetId) => {
    const anchor = get().lastSelectedId;
    if (!anchor) {
      set({ selectedIds: [targetId], lastSelectedId: targetId });
      return;
    }
    const startIdx = orderedIds.indexOf(anchor);
    const endIdx = orderedIds.indexOf(targetId);
    if (startIdx === -1 || endIdx === -1) {
      set({ selectedIds: [targetId], lastSelectedId: targetId });
      return;
    }
    const [lo, hi] = startIdx <= endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
    const slice = orderedIds.slice(lo, hi + 1);
    const merged = Array.from(new Set([...get().selectedIds, ...slice]));
    set({ selectedIds: merged });
  },

  selectAll: (ids) => set({ selectedIds: ids, lastSelectedId: ids[ids.length - 1] ?? null }),

  clearSelection: () => set({ selectedIds: [], lastSelectedId: null }),

  openPreview: (previewFileId) => set({ previewFileId }),
  closePreview: () => set({ previewFileId: null }),

  openInfo: (infoFileId) => set({ infoFileId }),
  closeInfo: () => set({ infoFileId: null }),

  setCommandPaletteOpen: (isCommandPaletteOpen) => set({ isCommandPaletteOpen }),

  openSettings: (tab = 'network') =>
    set({ isSettingsOpen: true, settingsTab: tab }),

  closeSettings: () => set({ isSettingsOpen: false }),

  resetDrive: () =>
    set({
      folders: [],
      files: [],
      manifestUpdatedAt: 0,
      manifestMessageId: null,
      vaultChannels: [],
      activeVault: null,
      syncStatus: 'idle',
      syncError: null,
      currentFolderId: null,
      quickFilter: 'all',
      searchQuery: '',
      selectedIds: [],
      lastSelectedId: null,
      previewFileId: null,
      infoFileId: null,
    }),
}));
