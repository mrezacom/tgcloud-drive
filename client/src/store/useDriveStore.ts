import { create } from 'zustand';
import type {
  AutoSortRule,
  DigestSettings,
  FileNode,
  FolderNode,
  QuickFilter,
  SearchFilters,
  SortConfig,
  VaultChannelInfo,
  VaultManifest,
  ViewMode,
} from '../types/drive';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error';
export type SettingsTab = 'network' | 'vault' | 'rules' | 'security';

export const EMPTY_SEARCH_FILTERS: SearchFilters = {
  query: '',
  types: [],
  minMB: '',
  maxMB: '',
  dateFrom: '',
  dateTo: '',
  tags: [],
  tagMatchMode: 'AND',
};

export function hasActiveSearchFilters(f: SearchFilters): boolean {
  return Boolean(
    f.query.trim() ||
      f.types.length > 0 ||
      f.minMB.trim() ||
      f.maxMB.trim() ||
      f.dateFrom ||
      f.dateTo ||
      f.tags.length > 0
  );
}

interface DriveState {
  folders: FolderNode[];
  files: FileNode[];
  autoSortRules: AutoSortRule[];
  digestSettings: DigestSettings;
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
  filters: SearchFilters;
  filterBarOpen: boolean;

  selectedIds: string[];
  lastSelectedId: string | null;

  previewFileId: string | null;
  infoFileId: string | null;
  isCommandPaletteOpen: boolean;
  isSettingsOpen: boolean;
  settingsTab: SettingsTab;
  isDuplicateScannerOpen: boolean;

  hydrateFromManifest: (manifest: VaultManifest, manifestMessageId: number | null) => void;
  setFoldersAndFiles: (
    folders: FolderNode[],
    files: FileNode[],
    updatedAt?: number,
    autoSortRules?: AutoSortRule[],
    digestSettings?: DigestSettings
  ) => void;
  setManifestMessageId: (messageId: number | null) => void;
  setVaultChannels: (channels: VaultChannelInfo[], active: VaultChannelInfo | null) => void;
  setSyncStatus: (status: SyncStatus, error?: string | null) => void;

  setCurrentFolder: (folderId: string | null) => void;
  setQuickFilter: (filter: QuickFilter) => void;
  setViewMode: (viewMode: ViewMode) => void;
  setSort: (sort: SortConfig) => void;
  setFilters: (patch: Partial<SearchFilters>) => void;
  resetFilters: () => void;
  setFilterBarOpen: (open: boolean) => void;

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
  setDuplicateScannerOpen: (open: boolean) => void;
  resetDrive: () => void;
}

export const useDriveStore = create<DriveState>((set, get) => ({
  folders: [],
  files: [],
  autoSortRules: [],
  digestSettings: { enabled: false, interval: 'weekly', lastSentAt: null },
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
  filters: { ...EMPTY_SEARCH_FILTERS },
  filterBarOpen: false,

  selectedIds: [],
  lastSelectedId: null,

  previewFileId: null,
  infoFileId: null,
  isCommandPaletteOpen: false,
  isSettingsOpen: false,
  settingsTab: 'network',
  isDuplicateScannerOpen: false,

  hydrateFromManifest: (manifest, manifestMessageId) =>
    set({
      folders: manifest.folders,
      files: manifest.files,
      autoSortRules: manifest.autoSortRules ?? [],
      digestSettings: manifest.digestSettings ?? {
        enabled: false,
        interval: 'weekly',
        lastSentAt: null,
      },
      manifestUpdatedAt: manifest.updatedAt,
      manifestMessageId,
    }),

  setFoldersAndFiles: (
    folders,
    files,
    updatedAt = Date.now(),
    autoSortRules,
    digestSettings
  ) =>
    set((state) => ({
      folders,
      files,
      manifestUpdatedAt: updatedAt,
      ...(autoSortRules !== undefined ? { autoSortRules } : {}),
      ...(digestSettings !== undefined ? { digestSettings } : {}),
      ...(autoSortRules === undefined && state.autoSortRules ? {} : {}),
    })),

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
  setFilters: (patch) =>
    set((state) => ({ filters: { ...state.filters, ...patch } })),
  resetFilters: () => set({ filters: { ...EMPTY_SEARCH_FILTERS } }),
  setFilterBarOpen: (filterBarOpen) => set({ filterBarOpen }),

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

  selectAll: (ids) =>
    set({ selectedIds: ids, lastSelectedId: ids[ids.length - 1] ?? null }),

  clearSelection: () => set({ selectedIds: [], lastSelectedId: null }),

  openPreview: (previewFileId) => set({ previewFileId }),
  closePreview: () => set({ previewFileId: null }),

  openInfo: (infoFileId) => set({ infoFileId }),
  closeInfo: () => set({ infoFileId: null }),

  setCommandPaletteOpen: (isCommandPaletteOpen) => set({ isCommandPaletteOpen }),

  openSettings: (tab = 'network') =>
    set({ isSettingsOpen: true, settingsTab: tab }),

  closeSettings: () => set({ isSettingsOpen: false }),

  setDuplicateScannerOpen: (isDuplicateScannerOpen) =>
    set({ isDuplicateScannerOpen }),

  resetDrive: () =>
    set({
      folders: [],
      files: [],
      autoSortRules: [],
      digestSettings: { enabled: false, interval: 'weekly', lastSentAt: null },
      manifestUpdatedAt: 0,
      manifestMessageId: null,
      vaultChannels: [],
      activeVault: null,
      syncStatus: 'idle',
      syncError: null,
      currentFolderId: null,
      quickFilter: 'all',
      filters: { ...EMPTY_SEARCH_FILTERS },
      filterBarOpen: false,
      selectedIds: [],
      lastSelectedId: null,
      previewFileId: null,
      infoFileId: null,
      isDuplicateScannerOpen: false,
    }),
}));
