import { useEffect, useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Folder,
  HardDrive,
  Plus,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  collectFolderZipEntries,
  exportFolderAsZip,
} from '../../core/zip/folderArchiver';
import { useI18n } from '../../i18n';
import { useDriveStore } from '../../store/useDriveStore';
import type { FileNode, FolderColorId, FolderNode } from '../../types/drive';
import {
  FOLDER_COLORS,
  formatBytes,
  getFolderColorStyle,
  isFolderDescendantOrSelf,
} from '../../utils/format';

export type FolderModalState =
  | { mode: 'create'; parentId: string | null }
  | { mode: 'rename'; id: string; currentName: string; currentColor?: string; isFolder: boolean }
  | { mode: 'move'; ids: string[] }
  | { mode: 'tags'; file: FileNode }
  | { mode: 'zipConfirm'; folder: FolderNode }
  | { mode: 'confirmDelete'; ids: string[] }
  | null;

interface FolderModalProps {
  modal: FolderModalState;
  folders: FolderNode[];
  onClose: () => void;
  onCreateFolder: (
    name: string,
    parentId: string | null,
    color?: FolderColorId
  ) => Promise<void>;
  onRename: (id: string, newName: string, color?: FolderColorId) => Promise<void>;
  onMove: (ids: string[], targetFolderId: string | null) => Promise<void>;
  onSaveTags: (fileId: string, tags: string[]) => Promise<void>;
  onConfirmDelete: (ids: string[]) => Promise<void>;
}

function FolderPickerTree({
  folders,
  parentId,
  depth,
  selectedTarget,
  disabledFolderIds,
  onSelect,
}: {
  folders: FolderNode[];
  parentId: string | null;
  depth: number;
  selectedTarget: string | null;
  disabledFolderIds: Set<string>;
  onSelect: (id: string | null) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const children = folders
    .filter((f) => !f.trashed && f.parentId === parentId)
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      {children.map((folder) => {
        const disabled = disabledFolderIds.has(folder.id);
        const hasChildren = folders.some((c) => !c.trashed && c.parentId === folder.id);
        const isOpen = expanded.has(folder.id);
        const isSelected = selectedTarget === folder.id;
        const colorStyle = getFolderColorStyle(folder.color);

        return (
          <div key={folder.id}>
            <div
              onClick={() => {
                if (!disabled) onSelect(folder.id);
              }}
              style={{ paddingInlineStart: `${depth * 18 + 10}px` }}
              className={`flex items-center gap-2 rounded-lg py-1.5 pe-3 text-xs transition-colors ${
                disabled
                  ? 'cursor-not-allowed opacity-40'
                  : isSelected
                  ? 'cursor-pointer bg-accent/15 font-medium text-accent'
                  : 'cursor-pointer text-ink hover:bg-card'
              }`}
            >
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(folder.id)) next.delete(folder.id);
                      else next.add(folder.id);
                      return next;
                    });
                  }}
                  className="rounded p-0.5 hover:bg-surface"
                >
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 text-muted" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-muted rtl:rotate-180" />
                  )}
                </button>
              ) : (
                <span className="w-4" />
              )}
              <Folder className={`h-4 w-4 shrink-0 ${colorStyle.textClass}`} />
              <span className="truncate">{folder.name}</span>
            </div>

            {isOpen && hasChildren && (
              <FolderPickerTree
                folders={folders}
                parentId={folder.id}
                depth={depth + 1}
                selectedTarget={selectedTarget}
                disabledFolderIds={disabledFolderIds}
                onSelect={onSelect}
              />
            )}
          </div>
        );
      })}
    </>
  );
}

export function FolderModal({
  modal,
  folders,
  onClose,
  onCreateFolder,
  onRename,
  onMove,
  onSaveTags,
  onConfirmDelete,
}: FolderModalProps) {
  const { t, language } = useI18n();
  const files = useDriveStore((s) => s.files);

  const [nameInput, setNameInput] = useState('');
  const [selectedColor, setSelectedColor] = useState<FolderColorId>('indigo');
  const [selectedMoveTarget, setSelectedMoveTarget] = useState<string | null>(null);
  const [tagList, setTagList] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!modal) return;
    setBusy(false);
    if (modal.mode === 'create') {
      setNameInput('');
      setSelectedColor('indigo');
    } else if (modal.mode === 'rename') {
      setNameInput(modal.currentName);
      setSelectedColor((modal.currentColor as FolderColorId) || 'indigo');
    } else if (modal.mode === 'move') {
      setSelectedMoveTarget(null);
    } else if (modal.mode === 'tags') {
      setTagList(modal.file.tags ?? []);
      setTagInput('');
    }
  }, [modal]);

  if (!modal) return null;

  const movingFolderIds =
    modal.mode === 'move'
      ? new Set(
          folders
            .filter((f) => modal.ids.includes(f.id))
            .flatMap((moving) =>
              folders
                .filter((candidate) =>
                  isFolderDescendantOrSelf(folders, candidate.id, moving.id)
                )
                .map((c) => c.id)
            )
        )
      : new Set<string>();

  const zipStats =
    modal.mode === 'zipConfirm'
      ? collectFolderZipEntries(modal.folder, folders, files)
      : null;

  const addTag = () => {
    const clean = tagInput.trim().replace(/^#+/, '');
    if (!clean) return;
    if (!tagList.includes(clean)) {
      setTagList((prev) => [...prev, clean]);
    }
    setTagInput('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      if (modal.mode === 'create') {
        if (!nameInput.trim()) return;
        await onCreateFolder(nameInput.trim(), modal.parentId, selectedColor);
      } else if (modal.mode === 'rename') {
        if (!nameInput.trim()) return;
        await onRename(
          modal.id,
          nameInput.trim(),
          modal.isFolder ? selectedColor : undefined
        );
      } else if (modal.mode === 'move') {
        await onMove(modal.ids, selectedMoveTarget);
      } else if (modal.mode === 'tags') {
        const pendingTag = tagInput.trim().replace(/^#+/, '');
        const finalTags = pendingTag
          ? Array.from(new Set([...tagList, pendingTag]))
          : tagList;
        await onSaveTags(modal.file.id, finalTags);
      } else if (modal.mode === 'zipConfirm') {
        onClose();
        void exportFolderAsZip(modal.folder);
        return;
      } else if (modal.mode === 'confirmDelete') {
        await onConfirmDelete(modal.ids);
      }
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-subtle bg-surface p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold text-ink">
            {modal.mode === 'create' && t('modals.createFolder')}
            {modal.mode === 'rename' && t('modals.renameItem')}
            {modal.mode === 'move' && t('modals.moveTitle')}
            {modal.mode === 'tags' && t('modals.tagsTitle')}
            {modal.mode === 'zipConfirm' && t('modals.zipTitle')}
            {modal.mode === 'confirmDelete' && t('drive.confirmDeleteTitle')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-muted hover:bg-card hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {(modal.mode === 'create' || modal.mode === 'rename') && (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">
                  {modal.mode === 'create'
                    ? t('modals.folderName')
                    : t('modals.itemName')}
                </label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  autoFocus
                  required
                  className="w-full rounded-xl border border-subtle bg-card px-3.5 py-2.5 text-sm text-ink outline-none focus:border-accent"
                />
              </div>

              {(modal.mode === 'create' || modal.isFolder) && (
                <div>
                  <label className="mb-2 block text-xs font-medium text-muted">
                    {t('modals.folderColor')}
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {FOLDER_COLORS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedColor(c.id)}
                        className={`h-7 w-7 rounded-full ${c.dotClass} transition-transform ${
                          selectedColor === c.id
                            ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-surface'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {modal.mode === 'move' && (
            <div className="max-h-64 overflow-y-auto rounded-xl border border-subtle bg-card/40 p-2">
              <div
                onClick={() => setSelectedMoveTarget(null)}
                className={`flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                  selectedMoveTarget === null
                    ? 'bg-accent/15 font-medium text-accent'
                    : 'text-ink hover:bg-card'
                }`}
              >
                <HardDrive className="h-4 w-4 text-accent" />
                <span>{t('modals.root')}</span>
              </div>

              <FolderPickerTree
                folders={folders}
                parentId={null}
                depth={1}
                selectedTarget={selectedMoveTarget}
                disabledFolderIds={movingFolderIds}
                onSelect={setSelectedMoveTarget}
              />
            </div>
          )}

          {modal.mode === 'tags' && (
            <div className="space-y-3">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addTag();
                      }
                    }}
                    placeholder={t('modals.addTagPlaceholder')}
                    autoFocus
                    className="w-full rounded-xl border border-subtle bg-card py-2 ps-9 pe-3 text-xs text-ink outline-none focus:border-accent"
                  />
                </div>
                <button
                  type="button"
                  onClick={addTag}
                  className="rounded-xl border border-subtle bg-card px-3 py-2 text-xs font-medium text-ink hover:border-accent/50"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <div className="flex min-h-10 flex-wrap gap-1.5 rounded-xl border border-subtle bg-card/40 p-2.5">
                {tagList.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-1 text-xs font-medium text-accent"
                  >
                    <span>#{tag}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setTagList((prev) => prev.filter((x) => x !== tag))
                      }
                      className="rounded-full hover:text-ink"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {modal.mode === 'zipConfirm' && zipStats && (
            <div className="space-y-2.5 rounded-xl border border-subtle bg-card/50 p-3.5 text-xs">
              <div className="flex items-center gap-2 font-medium text-ink">
                <Archive className="h-4 w-4 text-accent" />
                <span>
                  {t('modals.zipSummary', {
                    count: zipStats.entries.length,
                    size: formatBytes(zipStats.totalBytes, language),
                  })}
                </span>
              </div>
              {zipStats.storeOnlyMediaCount > 0 && (
                <p className="text-[11px] text-muted">{t('modals.zipMediaNote')}</p>
              )}
              {zipStats.skippedEncryptedLocked > 0 && (
                <p className="text-[11px] text-amber-400">
                  {t('modals.zipLockedNote', {
                    count: zipStats.skippedEncryptedLocked,
                  })}
                </p>
              )}
            </div>
          )}

          {modal.mode === 'confirmDelete' && (
            <div className="flex items-start gap-3 rounded-xl border border-rose-500/25 bg-rose-500/10 p-3.5 text-xs text-rose-300">
              <Trash2 className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <p className="leading-relaxed">{t('drive.confirmDeleteDesc')}</p>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-subtle bg-card px-4 py-2 text-xs font-medium text-ink transition-colors hover:bg-card/80"
            >
              {t('modals.cancel')}
            </button>
            <button
              type="submit"
              disabled={
                busy ||
                (modal.mode === 'zipConfirm' && (zipStats?.entries.length ?? 0) === 0)
              }
              className={`rounded-xl px-4 py-2 text-xs font-medium text-white transition-opacity disabled:opacity-50 ${
                modal.mode === 'confirmDelete'
                  ? 'bg-rose-600 hover:bg-rose-500'
                  : 'bg-accent hover:opacity-95'
              }`}
            >
              {modal.mode === 'create' && t('modals.create')}
              {modal.mode === 'rename' && t('modals.save')}
              {modal.mode === 'move' && t('modals.moveHere')}
              {modal.mode === 'tags' && t('modals.save')}
              {modal.mode === 'zipConfirm' && t('modals.zipStart')}
              {modal.mode === 'confirmDelete' && t('drive.deleteForever')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
