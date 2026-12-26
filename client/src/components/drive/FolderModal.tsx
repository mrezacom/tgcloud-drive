import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Folder, HardDrive, Trash2, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { FolderNode } from '../../types/drive';
import { isFolderDescendantOrSelf } from '../../utils/format';

export type FolderModalState =
  | { mode: 'create'; parentId: string | null }
  | { mode: 'rename'; id: string; currentName: string }
  | { mode: 'move'; ids: string[] }
  | { mode: 'confirmDelete'; ids: string[] }
  | null;

interface FolderModalProps {
  modal: FolderModalState;
  folders: FolderNode[];
  onClose: () => void;
  onCreateFolder: (name: string, parentId: string | null) => Promise<void>;
  onRename: (id: string, newName: string) => Promise<void>;
  onMove: (ids: string[], targetFolderId: string | null) => Promise<void>;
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
              <Folder className="h-4 w-4 shrink-0 text-accent" />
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
  onConfirmDelete,
}: FolderModalProps) {
  const { t } = useI18n();
  const [nameInput, setNameInput] = useState('');
  const [selectedMoveTarget, setSelectedMoveTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!modal) return;
    setBusy(false);
    if (modal.mode === 'create') {
      setNameInput('');
    } else if (modal.mode === 'rename') {
      setNameInput(modal.currentName);
    } else if (modal.mode === 'move') {
      setSelectedMoveTarget(null);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      if (modal.mode === 'create') {
        if (!nameInput.trim()) return;
        await onCreateFolder(nameInput.trim(), modal.parentId);
      } else if (modal.mode === 'rename') {
        if (!nameInput.trim()) return;
        await onRename(modal.id, nameInput.trim());
      } else if (modal.mode === 'move') {
        await onMove(modal.ids, selectedMoveTarget);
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
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">
                {modal.mode === 'create' ? t('modals.folderName') : t('modals.itemName')}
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
              disabled={busy}
              className={`rounded-xl px-4 py-2 text-xs font-medium text-white transition-opacity disabled:opacity-50 ${
                modal.mode === 'confirmDelete' ? 'bg-rose-600 hover:bg-rose-500' : 'bg-accent hover:opacity-95'
              }`}
            >
              {modal.mode === 'create' && t('modals.create')}
              {modal.mode === 'rename' && t('modals.save')}
              {modal.mode === 'move' && t('modals.moveHere')}
              {modal.mode === 'confirmDelete' && t('drive.deleteForever')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
