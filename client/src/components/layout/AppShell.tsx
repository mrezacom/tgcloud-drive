import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CloudUpload,
  Download,
  FolderInput,
  RotateCcw,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  createFolder,
  deleteNodesPermanently,
  emptyTrashPermanently,
  moveNodes,
  pullManifestIfRemoteChanged,
  renameNode,
  restoreNodes,
  setFileTags,
  setFolderColor,
  toggleStarFiles,
  trashNodes,
} from '../../core/db/manifestSync';
import { enqueueFileDownload } from '../../core/telegram/downloader';
import { sendFileToBotHandoff } from '../../core/telegram/miniApp';
import {
  enqueueDroppedDataTransfer,
  enqueueNewFileVersion,
} from '../../core/telegram/uploader';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';
import {
  hasActiveSearchFilters,
  useDriveStore,
} from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { FileNode, FolderColorId, FolderNode } from '../../types/drive';
import {
  matchesQuickFilter,
  matchesSearchFilters,
  sortFiles,
  sortFolders,
} from '../../utils/format';
import { ContextMenu, type ContextMenuState, type ContextMenuTarget } from '../drive/ContextMenu';
import { DropzoneOverlay } from '../drive/DropzoneOverlay';
import {
  DuplicateScannerModal,
  PreUploadDuplicateModal,
} from '../drive/DuplicateModal';
import { FileGrid } from '../drive/FileGrid';
import { FileInfoDrawer } from '../drive/FileInfoDrawer';
import { FileList } from '../drive/FileList';
import { FilterBar } from '../drive/FilterBar';
import { FolderModal, type FolderModalState } from '../drive/FolderModal';
import { PreviewModal } from '../preview/PreviewModal';
import { SettingsModal } from '../settings/SettingsModal';
import { TransferDrawer } from '../transfers/TransferDrawer';
import { CommandPalette } from './CommandPalette';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';

export function AppShell() {
  const { t } = useI18n();
  const floodWaitSeconds = useAuthStore((s) => s.floodWaitSeconds);

  const folders = useDriveStore((s) => s.folders);
  const files = useDriveStore((s) => s.files);
  const currentFolderId = useDriveStore((s) => s.currentFolderId);
  const quickFilter = useDriveStore((s) => s.quickFilter);
  const viewMode = useDriveStore((s) => s.viewMode);
  const sort = useDriveStore((s) => s.sort);
  const selectedIds = useDriveStore((s) => s.selectedIds);
  const previewFileId = useDriveStore((s) => s.previewFileId);
  const infoFileId = useDriveStore((s) => s.infoFileId);
  const syncError = useDriveStore((s) => s.syncError);

  const setCurrentFolder = useDriveStore((s) => s.setCurrentFolder);
  const setSort = useDriveStore((s) => s.setSort);
  const selectSingle = useDriveStore((s) => s.selectSingle);
  const toggleSelect = useDriveStore((s) => s.toggleSelect);
  const selectRange = useDriveStore((s) => s.selectRange);
  const selectAll = useDriveStore((s) => s.selectAll);
  const clearSelection = useDriveStore((s) => s.clearSelection);
  const openPreview = useDriveStore((s) => s.openPreview);
  const closePreview = useDriveStore((s) => s.closePreview);
  const openInfo = useDriveStore((s) => s.openInfo);
  const closeInfo = useDriveStore((s) => s.closeInfo);
  const setCommandPaletteOpen = useDriveStore((s) => s.setCommandPaletteOpen);

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [draggingOsFiles, setDraggingOsFiles] = useState(false);
  const dragDepthRef = useRef(0);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [folderModal, setFolderModal] = useState<FolderModalState>(null);

  const filters = useDriveStore((s) => s.filters);
  const setFilters = useDriveStore((s) => s.setFilters);
  const setFilterBarOpen = useDriveStore((s) => s.setFilterBarOpen);
  const botUsername = useSettingsStore((s) => s.botUsername);
  const filtersActive = hasActiveSearchFilters(filters);

  const [versionUploadTarget, setVersionUploadTarget] = useState<FileNode | null>(null);
  const [botToast, setBotToast] = useState<string | null>(null);
  const versionInputRef = useRef<HTMLInputElement | null>(null);

  const visibleFolders = useMemo(() => {
    if (filtersActive) {
      const hasFileOnlyFacets =
        filters.types.length > 0 ||
        filters.tags.length > 0 ||
        Boolean(filters.minMB) ||
        Boolean(filters.maxMB) ||
        Boolean(filters.dateFrom) ||
        Boolean(filters.dateTo);
      if (hasFileOnlyFacets) return [];
      const q = filters.query.trim().toLowerCase();
      if (!q) return [];
      return sortFolders(
        folders.filter(
          (f) => !f.trashed && f.name.toLowerCase().includes(q)
        ),
        sort
      );
    }
    if (quickFilter === 'trash') {
      return sortFolders(folders.filter((f) => f.trashed), sort);
    }
    if (quickFilter !== 'all') {
      return [];
    }
    return sortFolders(
      folders.filter((f) => !f.trashed && f.parentId === currentFolderId),
      sort
    );
  }, [folders, quickFilter, currentFolderId, sort, filtersActive, filters]);

  const visibleFiles = useMemo(() => {
    if (filtersActive) {
      const base =
        quickFilter === 'all'
          ? files.filter((f) => !f.trashed)
          : files.filter((f) => matchesQuickFilter(f, quickFilter));
      return sortFiles(
        base.filter((f) => matchesSearchFilters(f, filters)),
        sort
      );
    }
    if (quickFilter === 'all') {
      return sortFiles(
        files.filter((f) => !f.trashed && f.folderId === currentFolderId),
        sort
      );
    }
    return sortFiles(
      files.filter((f) => matchesQuickFilter(f, quickFilter)),
      sort
    );
  }, [files, quickFilter, currentFolderId, sort, filtersActive, filters]);

  const orderedVisibleIds = useMemo(
    () => [...visibleFolders.map((f) => f.id), ...visibleFiles.map((f) => f.id)],
    [visibleFolders, visibleFiles]
  );

  const previewFile = useMemo(
    () => files.find((f) => f.id === previewFileId) ?? null,
    [files, previewFileId]
  );

  const infoFile = useMemo(
    () => files.find((f) => f.id === infoFileId) ?? null,
    [files, infoFileId]
  );

  const handleItemClick = useCallback(
    (id: string, e: React.MouseEvent) => {
      e.stopPropagation();
      if (e.shiftKey) {
        selectRange(orderedVisibleIds, id);
      } else if (e.ctrlKey || e.metaKey) {
        toggleSelect(id);
      } else {
        selectSingle(id);
      }
    },
    [orderedVisibleIds, selectRange, toggleSelect, selectSingle]
  );

  const handleDropMoveToFolder = useCallback(
    (ids: string[], targetFolderId: string | null) => {
      if (ids.length === 0) return;
      void moveNodes(ids, targetFolderId);
      clearSelection();
    },
    [clearSelection]
  );

  const handleRenameTarget = useCallback((target: ContextMenuTarget) => {
    setFolderModal({
      mode: 'rename',
      id: target.node.id,
      currentName: target.node.name,
      currentColor: target.kind === 'folder' ? target.node.color : undefined,
      isFolder: target.kind === 'folder',
    });
  }, []);

  const handleMoveTarget = useCallback((target: ContextMenuTarget) => {
    setFolderModal({ mode: 'move', ids: [target.node.id] });
  }, []);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement?.tagName || '').toLowerCase();
      const isTyping =
        activeTag === 'input' ||
        activeTag === 'textarea' ||
        (document.activeElement as HTMLElement | null)?.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
        return;
      }

      if (isTyping) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selectAll(orderedVisibleIds);
        return;
      }

      if (e.key === 'Escape') {
        if (contextMenu) setContextMenu(null);
        else if (folderModal) setFolderModal(null);
        else if (infoFileId) closeInfo();
        else clearSelection();
        return;
      }

      if (e.key === 'Delete' && selectedIds.length > 0 && !previewFileId) {
        e.preventDefault();
        if (quickFilter === 'trash') {
          setFolderModal({ mode: 'confirmDelete', ids: selectedIds });
        } else {
          void trashNodes(selectedIds);
          clearSelection();
        }
        return;
      }

      if (e.key === 'F2' && selectedIds.length === 1 && !previewFileId) {
        e.preventDefault();
        const targetId = selectedIds[0]!;
        const f =
          folders.find((x) => x.id === targetId) ??
          files.find((x) => x.id === targetId);
        if (f) {
          const isFld = folders.some((x) => x.id === f.id);
          setFolderModal({
            mode: 'rename',
            id: f.id,
            currentName: f.name,
            currentColor: isFld ? (f as FolderNode).color : undefined,
            isFolder: isFld,
          });
        }
        return;
      }

      if (e.key === ' ' && selectedIds.length === 1 && !previewFileId && !folderModal) {
        const targetFile = files.find((x) => x.id === selectedIds[0]);
        if (targetFile) {
          e.preventDefault();
          openPreview(targetFile.id);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    setCommandPaletteOpen,
    selectAll,
    orderedVisibleIds,
    contextMenu,
    folderModal,
    infoFileId,
    closeInfo,
    clearSelection,
    selectedIds,
    previewFileId,
    quickFilter,
    folders,
    files,
    openPreview,
  ]);

  // Automatic background & focus sync with changes made in Bot / other clients
  useEffect(() => {
    const checkRemote = () => {
      void pullManifestIfRemoteChanged();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkRemote();
      }
    };
    window.addEventListener('focus', checkRemote);
    document.addEventListener('visibilitychange', onVisibility);
    const interval = window.setInterval(checkRemote, 15_000);
    return () => {
      window.removeEventListener('focus', checkRemote);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(interval);
    };
  }, []);

  // Full-window OS drag-and-drop handlers
  const handleWindowDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current++;
    setDraggingOsFiles(true);
  };

  const handleWindowDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleWindowDragLeave = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDraggingOsFiles(false);
    }
  };

  const handleWindowDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setDraggingOsFiles(false);
    if (quickFilter === 'trash') return;
    const targetFolder = quickFilter === 'all' ? currentFolderId : null;
    void enqueueDroppedDataTransfer(e.dataTransfer, targetFolder);
  };

  const selectedFiles = files.filter((f) => selectedIds.includes(f.id));
  const isEmpty = visibleFolders.length === 0 && visibleFiles.length === 0;

  return (
    <div
      onDragEnter={handleWindowDragEnter}
      onDragOver={handleWindowDragOver}
      onDragLeave={handleWindowDragLeave}
      onDrop={handleWindowDrop}
      className="flex h-screen w-full overflow-hidden bg-canvas text-ink"
    >
      <Sidebar
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onDropMoveToFolder={handleDropMoveToFolder}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Topbar
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onNewFolder={() =>
            setFolderModal({ mode: 'create', parentId: currentFolderId })
          }
          onDropMoveToFolder={handleDropMoveToFolder}
        />

        {/* Alerts bar (FloodWait / Sync error / Trash actions) */}
        {floodWaitSeconds !== null && (
          <div className="border-b border-amber-500/25 bg-amber-500/10 px-4 py-2 text-xs text-amber-300">
            {t('auth.floodWait', { seconds: floodWaitSeconds })}
          </div>
        )}

        {syncError && (
          <div className="border-b border-rose-500/25 bg-rose-500/10 px-4 py-2 text-xs text-rose-300">
            {syncError}
          </div>
        )}

        {quickFilter === 'trash' && !isEmpty && (
          <div className="flex items-center justify-between border-b border-subtle bg-card/40 px-5 py-2.5 text-xs">
            <span className="text-muted">{t('nav.trash')}</span>
            <button
              type="button"
              onClick={() => void emptyTrashPermanently()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600/90 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-500"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('drive.emptyTrash')}</span>
            </button>
          </div>
        )}

        {/* Main Workspace */}
        <main
          onClick={() => clearSelection()}
          className="relative z-0 flex-1 overflow-y-auto p-4 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="-mx-4 -mt-4 mb-4 sm:-mx-6 sm:-mt-6 sm:mb-6"
          >
            <FilterBar matchCount={visibleFiles.length} />
          </div>
          {isEmpty ? (
            <div className="flex h-full min-h-[55vh] flex-col items-center justify-center text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-subtle bg-surface text-accent shadow-sm">
                <CloudUpload className="h-7 w-7" />
              </div>
              <h2 className="text-base font-semibold text-ink">
                {t('drive.emptyTitle')}
              </h2>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted">
                {t('drive.emptySubtitle')}
              </p>
            </div>
          ) : viewMode === 'grid' ? (
            <FileGrid
              folders={visibleFolders}
              files={visibleFiles}
              selectedIds={selectedIds}
              onItemClick={handleItemClick}
              onToggleCheckbox={(id) => toggleSelect(id)}
              onOpenFolder={(folder: FolderNode) => setCurrentFolder(folder.id)}
              onOpenFile={(file: FileNode) => openPreview(file.id)}
              onTagClick={(tag) => {
                setFilterBarOpen(true);
                setFilters({ tags: Array.from(new Set([...filters.tags, tag])) });
              }}
              onContextMenu={(e, target) => {
                e.preventDefault();
                e.stopPropagation();
                setContextMenu({ x: e.clientX, y: e.clientY, target });
              }}
              onDropMoveToFolder={handleDropMoveToFolder}
            />
          ) : (
            <FileList
              folders={visibleFolders}
              files={visibleFiles}
              selectedIds={selectedIds}
              sort={sort}
              onSortChange={setSort}
              onItemClick={handleItemClick}
              onToggleCheckbox={(id) => toggleSelect(id)}
              onSelectAll={() => selectAll(orderedVisibleIds)}
              onClearSelection={() => clearSelection()}
              onOpenFolder={(folder) => setCurrentFolder(folder.id)}
              onOpenFile={(file) => openPreview(file.id)}
              onTagClick={(tag) => {
                setFilterBarOpen(true);
                setFilters({ tags: Array.from(new Set([...filters.tags, tag])) });
              }}
              onToggleStar={(file) => void toggleStarFiles([file.id])}
              onContextMenu={(e, target) => {
                e.preventDefault();
                e.stopPropagation();
                setContextMenu({ x: e.clientX, y: e.clientY, target });
              }}
              onDropMoveToFolder={handleDropMoveToFolder}
            />
          )}

          {/* Floating Multi-select Bulk Action Bar */}
          {selectedIds.length > 0 && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="fixed bottom-5 start-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-subtle bg-surface/95 px-4 py-2.5 text-xs shadow-2xl backdrop-blur-xl rtl:translate-x-1/2"
            >
              <span className="font-medium text-ink">
                {t('drive.selectedCount', { count: selectedIds.length })}
              </span>
              <div className="mx-1 h-4 w-px bg-subtle" />

              {quickFilter === 'trash' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      void restoreNodes(selectedIds);
                      clearSelection();
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium text-emerald-400 hover:bg-emerald-500/10"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{t('drive.bulkRestore')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setFolderModal({ mode: 'confirmDelete', ids: selectedIds })
                    }
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{t('drive.deleteForever')}</span>
                  </button>
                </>
              ) : (
                <>
                  {selectedFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        for (const f of selectedFiles) {
                          void enqueueFileDownload(f);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium text-transfer hover:bg-card"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{t('drive.bulkDownload')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setFolderModal({ mode: 'move', ids: selectedIds })
                    }
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium text-ink hover:bg-card"
                  >
                    <FolderInput className="h-3.5 w-3.5 text-muted" />
                    <span>{t('drive.bulkMove')}</span>
                  </button>
                  {selectedFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        void toggleStarFiles(
                          selectedFiles.map((f) => f.id),
                          true
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium text-amber-400 hover:bg-card"
                    >
                      <Star className="h-3.5 w-3.5" />
                      <span>{t('drive.bulkStar')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void trashNodes(selectedIds);
                      clearSelection();
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{t('drive.bulkTrash')}</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={clearSelection}
                title={t('drive.clearSelection')}
                className="rounded-lg p-1.5 text-muted hover:bg-card hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </main>
      </div>

      {/* Overlays, Menus, Drawers & Modals */}
      <DropzoneOverlay visible={draggingOsFiles} />

      <ContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
        onOpenFolder={(folder) => setCurrentFolder(folder.id)}
        onDownloadZip={(folder) =>
          setFolderModal({ mode: 'zipConfirm', folder })
        }
        onPreviewFile={(file) => openPreview(file.id)}
        onDownloadFile={(file) => void enqueueFileDownload(file)}
        onRename={handleRenameTarget}
        onMove={handleMoveTarget}
        onEditTags={(file) => setFolderModal({ mode: 'tags', file })}
        onUploadVersion={(file) => {
          setVersionUploadTarget(file);
          versionInputRef.current?.click();
        }}
        onSendToBot={(file) => {
          const res = sendFileToBotHandoff(file, botUsername);
          if (!res.opened) {
            setBotToast(t('modals.botUsernameNeeded'));
            setTimeout(() => setBotToast(null), 4000);
          }
        }}
        onToggleStar={(file) => void toggleStarFiles([file.id])}
        onInfo={(file) => openInfo(file.id)}
        onTrash={(target) => {
          void trashNodes([target.node.id]);
          clearSelection();
        }}
        onRestore={(target) => {
          void restoreNodes([target.node.id]);
          clearSelection();
        }}
        onDeleteForever={(target) =>
          setFolderModal({ mode: 'confirmDelete', ids: [target.node.id] })
        }
      />

      <FolderModal
        modal={folderModal}
        folders={folders}
        onClose={() => setFolderModal(null)}
        onCreateFolder={async (name, parentId, color?: FolderColorId) => {
          await createFolder(name, parentId, color);
        }}
        onRename={async (id, newName, color?: FolderColorId) => {
          await renameNode(id, newName);
          if (color) {
            await setFolderColor(id, color);
          }
        }}
        onMove={async (ids, targetFolderId) => {
          await moveNodes(ids, targetFolderId);
          clearSelection();
        }}
        onSaveTags={async (fileId, tags) => {
          await setFileTags(fileId, tags);
        }}
        onConfirmDelete={async (ids) => {
          await deleteNodesPermanently(ids);
          clearSelection();
        }}
      />

      <FileInfoDrawer
        file={infoFile}
        onClose={closeInfo}
        onPreview={(file) => openPreview(file.id)}
        onDownload={(file) => void enqueueFileDownload(file)}
      />

      <PreviewModal
        file={previewFile}
        siblingFiles={visibleFiles}
        onClose={closePreview}
        onSelectFile={(fileId) => openPreview(fileId)}
      />

      <CommandPalette
        onNewFolder={() =>
          setFolderModal({ mode: 'create', parentId: currentFolderId })
        }
      />

      <SettingsModal />
      <TransferDrawer />
      <PreUploadDuplicateModal />
      <DuplicateScannerModal />

      <input
        ref={versionInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          if (picked && versionUploadTarget) {
            enqueueNewFileVersion(versionUploadTarget, picked);
          }
          setVersionUploadTarget(null);
          e.target.value = '';
        }}
      />

      {botToast && (
        <div className="fixed bottom-5 start-1/2 z-50 -translate-x-1/2 rounded-xl border border-amber-500/30 bg-amber-950/90 px-4 py-2 text-xs text-amber-200 shadow-lg rtl:translate-x-1/2">
          {botToast}
        </div>
      )}
    </div>
  );
}
