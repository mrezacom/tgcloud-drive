import { useState } from 'react';
import { Check, Folder, Lock, MoreVertical, Star } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { FileNode, FolderNode, SortConfig, SortField } from '../../types/drive';
import { formatBytes, formatDate, getFolderColorStyle } from '../../utils/format';
import { FileCategoryIcon } from './FileGrid';

interface FileListProps {
  folders: FolderNode[];
  files: FileNode[];
  selectedIds: string[];
  sort: SortConfig;
  onSortChange: (sort: SortConfig) => void;
  onItemClick: (id: string, e: React.MouseEvent) => void;
  onToggleCheckbox: (id: string) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onOpenFolder: (folder: FolderNode) => void;
  onOpenFile: (file: FileNode) => void;
  onTagClick: (tag: string) => void;
  onToggleStar: (file: FileNode) => void;
  onContextMenu: (
    e: React.MouseEvent,
    target: { kind: 'folder'; node: FolderNode } | { kind: 'file'; node: FileNode }
  ) => void;
  onDropMoveToFolder: (ids: string[], targetFolderId: string) => void;
}

export function FileList({
  folders,
  files,
  selectedIds,
  sort,
  onSortChange,
  onItemClick,
  onToggleCheckbox,
  onSelectAll,
  onClearSelection,
  onOpenFolder,
  onOpenFile,
  onTagClick,
  onToggleStar,
  onContextMenu,
  onDropMoveToFolder,
}: FileListProps) {
  const { t, language } = useI18n();
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const selectedSet = new Set(selectedIds);
  const totalItems = folders.length + files.length;
  const allSelected = totalItems > 0 && selectedIds.length === totalItems;

  const handleDragStart = (e: React.DragEvent, id: string) => {
    const idsToMove = selectedSet.has(id) ? selectedIds : [id];
    e.dataTransfer.setData('application/x-tgcloud-ids', JSON.stringify(idsToMove));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleHeaderSort = (field: SortField, e: React.MouseEvent) => {
    e.stopPropagation();
    if (sort.field === field) {
      onSortChange({
        field,
        direction: sort.direction === 'asc' ? 'desc' : 'asc',
      });
    } else {
      onSortChange({
        field,
        direction: field === 'name' || field === 'mimeType' ? 'asc' : 'desc',
      });
    }
  };

  const renderSortArrow = (field: SortField) => {
    if (sort.field !== field) return null;
    return (
      <span className="ms-1 font-mono text-[10px] text-accent">
        {sort.direction === 'asc' ? '↑' : '↓'}
      </span>
    );
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-subtle bg-surface">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-start text-sm">
          <thead>
            <tr className="border-b border-subtle bg-card/50 text-xs font-medium text-muted">
              <th className="w-10 px-3 py-2.5 text-center">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (allSelected) onClearSelection();
                    else onSelectAll();
                  }}
                  className={`mx-auto flex h-4 w-4 items-center justify-center rounded border transition-colors ${
                    allSelected
                      ? 'border-accent bg-accent text-white'
                      : 'border-muted/40 bg-surface hover:border-accent'
                  }`}
                >
                  {allSelected && <Check className="h-3 w-3" />}
                </button>
              </th>
              <th className="px-3 py-2.5 text-start">
                <button
                  type="button"
                  onClick={(e) => handleHeaderSort('name', e)}
                  className="inline-flex items-center hover:text-ink"
                >
                  <span>{t('drive.name')}</span>
                  {renderSortArrow('name')}
                </button>
              </th>
              <th className="hidden w-28 px-3 py-2.5 text-start sm:table-cell">
                <button
                  type="button"
                  onClick={(e) => handleHeaderSort('size', e)}
                  className="inline-flex items-center hover:text-ink"
                >
                  <span>{t('drive.size')}</span>
                  {renderSortArrow('size')}
                </button>
              </th>
              <th className="hidden w-36 px-3 py-2.5 text-start md:table-cell">
                <button
                  type="button"
                  onClick={(e) => handleHeaderSort('mimeType', e)}
                  className="inline-flex items-center hover:text-ink"
                >
                  <span>{t('drive.type')}</span>
                  {renderSortArrow('mimeType')}
                </button>
              </th>
              <th className="hidden w-44 px-3 py-2.5 text-start lg:table-cell">
                <button
                  type="button"
                  onClick={(e) => handleHeaderSort('updatedAt', e)}
                  className="inline-flex items-center hover:text-ink"
                >
                  <span>{t('drive.modified')}</span>
                  {renderSortArrow('updatedAt')}
                </button>
              </th>
              <th className="w-20 px-3 py-2.5 text-end">{t('drive.actions')}</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-subtle">
            {folders.map((folder) => {
              const isSelected = selectedSet.has(folder.id);
              const isDropTarget = dragOverFolderId === folder.id;
              const colorStyle = getFolderColorStyle(folder.color);

              return (
                <tr
                  key={folder.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, folder.id)}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('application/x-tgcloud-ids')) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      setDragOverFolderId(folder.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverFolderId === folder.id) setDragOverFolderId(null);
                  }}
                  onDrop={(e) => {
                    setDragOverFolderId(null);
                    const raw = e.dataTransfer.getData('application/x-tgcloud-ids');
                    if (!raw) return;
                    e.preventDefault();
                    e.stopPropagation();
                    try {
                      onDropMoveToFolder(JSON.parse(raw) as string[], folder.id);
                    } catch {
                      // ignore
                    }
                  }}
                  onClick={(e) => onItemClick(folder.id, e)}
                  onDoubleClick={() => onOpenFolder(folder)}
                  onContextMenu={(e) =>
                    onContextMenu(e, { kind: 'folder', node: folder })
                  }
                  className={`group cursor-pointer transition-colors select-none ${
                    isDropTarget
                      ? 'bg-accent/15'
                      : isSelected
                      ? 'bg-accent/10'
                      : 'hover:bg-card/50'
                  }`}
                >
                  <td className="px-3 py-2.5 text-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleCheckbox(folder.id);
                      }}
                      className={`mx-auto flex h-4 w-4 items-center justify-center rounded border ${
                        isSelected
                          ? 'border-accent bg-accent text-white'
                          : 'border-muted/40 opacity-60 group-hover:opacity-100'
                      }`}
                    >
                      {isSelected && <Check className="h-3 w-3" />}
                    </button>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <Folder
                        className={`h-4 w-4 shrink-0 ${colorStyle.fillClass} ${colorStyle.textClass}`}
                      />
                      <span className="truncate font-medium text-ink">
                        {folder.name}
                      </span>
                    </div>
                  </td>
                  <td className="hidden px-3 py-2.5 font-mono text-xs text-muted sm:table-cell">
                    —
                  </td>
                  <td className="hidden px-3 py-2.5 text-xs text-muted md:table-cell">
                    {t('drive.folder')}
                  </td>
                  <td className="hidden px-3 py-2.5 text-xs text-muted lg:table-cell">
                    {formatDate(folder.updatedAt, language)}
                  </td>
                  <td className="px-3 py-2.5 text-end">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onContextMenu(e, { kind: 'folder', node: folder });
                      }}
                      className="inline-flex rounded-lg p-1 text-muted hover:bg-card hover:text-ink"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              );
            })}

            {files.map((file) => {
              const isSelected = selectedSet.has(file.id);
              return (
                <tr
                  key={file.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, file.id)}
                  onClick={(e) => onItemClick(file.id, e)}
                  onDoubleClick={() => onOpenFile(file)}
                  onContextMenu={(e) => onContextMenu(e, { kind: 'file', node: file })}
                  className={`group cursor-pointer transition-colors select-none ${
                    isSelected ? 'bg-accent/10' : 'hover:bg-card/50'
                  }`}
                >
                  <td className="px-3 py-2.5 text-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleCheckbox(file.id);
                      }}
                      className={`mx-auto flex h-4 w-4 items-center justify-center rounded border ${
                        isSelected
                          ? 'border-accent bg-accent text-white'
                          : 'border-muted/40 opacity-60 group-hover:opacity-100'
                      }`}
                    >
                      {isSelected && <Check className="h-3 w-3" />}
                    </button>
                  </td>
                  <td className="max-w-xs px-3 py-2.5 sm:max-w-md">
                    <div className="flex items-center gap-2.5">
                      <FileCategoryIcon
                        mimeType={file.mimeType}
                        fileName={file.name}
                        className="h-4 w-4 shrink-0"
                      />
                      <span className="truncate font-medium text-ink">
                        {file.name}
                      </span>
                      {(file.versions?.length ?? 0) > 0 && (
                        <span className="rounded bg-card px-1.5 py-0.5 font-mono text-[10px] text-sky-400">
                          v{(file.versions?.length ?? 0) + 1}
                        </span>
                      )}
                      {file.isEncrypted && (
                        <span
                          title={t('drive.encrypted')}
                          className="inline-flex items-center rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-400"
                        >
                          <Lock className="h-2.5 w-2.5" />
                        </span>
                      )}
                      {(file.tags ?? []).slice(0, 2).map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTagClick(tag);
                          }}
                          className="hidden rounded-full bg-accent/15 px-1.5 py-0.5 text-[10px] text-accent hover:bg-accent/25 sm:inline-block"
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  </td>
                  <td className="hidden px-3 py-2.5 font-mono text-xs text-muted tabular-nums sm:table-cell">
                    {formatBytes(file.size, language)}
                  </td>
                  <td className="hidden max-w-[9rem] truncate px-3 py-2.5 font-mono text-xs text-muted md:table-cell">
                    {file.mimeType}
                  </td>
                  <td className="hidden px-3 py-2.5 text-xs text-muted lg:table-cell">
                    {formatDate(file.updatedAt, language)}
                  </td>
                  <td className="px-3 py-2.5 text-end">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleStar(file);
                        }}
                        className={`rounded-lg p-1 transition-colors hover:bg-card ${
                          file.starred
                            ? 'text-amber-400'
                            : 'text-muted opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${
                            file.starred ? 'fill-amber-400' : ''
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onContextMenu(e, { kind: 'file', node: file });
                        }}
                        className="rounded-lg p-1 text-muted hover:bg-card hover:text-ink"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
