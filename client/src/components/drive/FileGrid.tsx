import { useEffect, useState } from 'react';
import {
  Check,
  File,
  FileArchive,
  FileCode2,
  FileText,
  Film,
  Folder,
  Image as ImageIcon,
  Lock,
  MoreVertical,
  Music,
  Star,
} from 'lucide-react';
import { getOrFetchThumbnailUrl } from '../../core/telegram/thumbnails';
import { useI18n } from '../../i18n';
import type { FileNode, FolderNode } from '../../types/drive';
import {
  categorizeFile,
  formatBytes,
  formatDate,
  getFolderColorStyle,
} from '../../utils/format';

export function FileCategoryIcon({
  mimeType,
  fileName,
  className = 'h-6 w-6',
}: {
  mimeType: string;
  fileName: string;
  className?: string;
}) {
  const cat = categorizeFile(mimeType, fileName);
  switch (cat) {
    case 'image':
      return <ImageIcon className={`${className} text-sky-400`} />;
    case 'video':
      return <Film className={`${className} text-purple-400`} />;
    case 'audio':
      return <Music className={`${className} text-emerald-400`} />;
    case 'pdf':
    case 'document':
      return <FileText className={`${className} text-rose-400`} />;
    case 'code':
      return <FileCode2 className={`${className} text-amber-400`} />;
    case 'archive':
      return <FileArchive className={`${className} text-orange-400`} />;
    default:
      return <File className={`${className} text-muted`} />;
  }
}

export function LazyThumbnail({ file }: { file: FileNode }) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const cat = categorizeFile(file.mimeType, file.name);
    if (!file.isEncrypted && (cat === 'image' || cat === 'video')) {
      void getOrFetchThumbnailUrl(file).then((url) => {
        if (active && url) setThumbUrl(url);
      });
    }
    return () => {
      active = false;
    };
  }, [file]);

  if (thumbUrl) {
    return (
      <img
        src={thumbUrl}
        alt={file.name}
        loading="lazy"
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
      />
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-card/50">
      <FileCategoryIcon
        mimeType={file.mimeType}
        fileName={file.name}
        className="h-10 w-10"
      />
    </div>
  );
}

interface FileGridProps {
  folders: FolderNode[];
  files: FileNode[];
  selectedIds: string[];
  onItemClick: (id: string, e: React.MouseEvent) => void;
  onToggleCheckbox: (id: string) => void;
  onOpenFolder: (folder: FolderNode) => void;
  onOpenFile: (file: FileNode) => void;
  onTagClick: (tag: string) => void;
  onContextMenu: (
    e: React.MouseEvent,
    target: { kind: 'folder'; node: FolderNode } | { kind: 'file'; node: FileNode }
  ) => void;
  onDropMoveToFolder: (ids: string[], targetFolderId: string) => void;
}

export function FileGrid({
  folders,
  files,
  selectedIds,
  onItemClick,
  onToggleCheckbox,
  onOpenFolder,
  onOpenFile,
  onTagClick,
  onContextMenu,
  onDropMoveToFolder,
}: FileGridProps) {
  const { language } = useI18n();
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const selectedSet = new Set(selectedIds);

  const handleDragStart = (e: React.DragEvent, id: string) => {
    const idsToMove = selectedSet.has(id) ? selectedIds : [id];
    e.dataTransfer.setData('application/x-tgcloud-ids', JSON.stringify(idsToMove));
    e.dataTransfer.effectAllowed = 'move';
  };

  return (
    <div className="space-y-6">
      {folders.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
          {folders.map((folder) => {
            const isSelected = selectedSet.has(folder.id);
            const isDropTarget = dragOverFolderId === folder.id;
            const colorStyle = getFolderColorStyle(folder.color);

            return (
              <div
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
                    const ids = JSON.parse(raw) as string[];
                    onDropMoveToFolder(ids, folder.id);
                  } catch {
                    // ignore
                  }
                }}
                onClick={(e) => onItemClick(folder.id, e)}
                onDoubleClick={() => onOpenFolder(folder)}
                onContextMenu={(e) => onContextMenu(e, { kind: 'folder', node: folder })}
                className={`group relative flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-all select-none ${
                  isDropTarget
                    ? 'border-accent bg-accent/15 ring-2 ring-accent/40'
                    : isSelected
                    ? 'border-accent bg-accent/10 ring-1 ring-accent/40'
                    : 'border-subtle bg-surface hover:border-ink/20 hover:bg-card/60'
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleCheckbox(folder.id);
                  }}
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-opacity ${
                    isSelected
                      ? 'border-accent bg-accent text-white opacity-100'
                      : 'border-muted/40 bg-card opacity-0 group-hover:opacity-100'
                  }`}
                >
                  {isSelected && <Check className="h-3 w-3" />}
                </button>

                <Folder
                  className={`h-5 w-5 shrink-0 ${colorStyle.fillClass} ${colorStyle.textClass}`}
                />

                <span className="min-w-0 flex-1 truncate text-start text-sm font-medium text-ink">
                  {folder.name}
                </span>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onContextMenu(e, { kind: 'folder', node: folder });
                  }}
                  className="rounded-md p-1 text-muted opacity-0 transition-opacity hover:bg-card hover:text-ink group-hover:opacity-100"
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {files.length > 0 && (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
          {files.map((file) => {
            const isSelected = selectedSet.has(file.id);
            const versionCount = file.versions?.length ?? 0;

            return (
              <div
                key={file.id}
                draggable
                onDragStart={(e) => handleDragStart(e, file.id)}
                onClick={(e) => onItemClick(file.id, e)}
                onDoubleClick={() => onOpenFile(file)}
                onContextMenu={(e) => onContextMenu(e, { kind: 'file', node: file })}
                className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border transition-all select-none ${
                  isSelected
                    ? 'border-accent bg-accent/10 ring-1 ring-accent/40'
                    : 'border-subtle bg-surface hover:border-ink/20 hover:bg-card/40'
                }`}
              >
                {/* Thumbnail / Preview Area */}
                <div className="relative aspect-[4/3] w-full overflow-hidden border-b border-subtle bg-card/40">
                  <LazyThumbnail file={file} />

                  {/* Checkbox top-start */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleCheckbox(file.id);
                    }}
                    className={`absolute start-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-md border shadow-sm backdrop-blur-md transition-opacity ${
                      isSelected
                        ? 'border-accent bg-accent text-white opacity-100'
                        : 'border-white/30 bg-black/40 text-white opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    {isSelected && <Check className="h-3.5 w-3.5" />}
                  </button>

                  {/* Badges top-end */}
                  <div className="absolute end-2.5 top-2.5 flex items-center gap-1">
                    {versionCount > 0 && (
                      <span className="rounded-md bg-black/60 px-1.5 py-0.5 font-mono text-[10px] text-sky-300 backdrop-blur-md">
                        v{versionCount + 1}
                      </span>
                    )}
                    {file.isEncrypted && (
                      <span
                        title="AES-256-GCM E2EE"
                        className="flex h-6 w-6 items-center justify-center rounded-lg bg-black/55 text-emerald-400 backdrop-blur-md"
                      >
                        <Lock className="h-3.5 w-3.5" />
                      </span>
                    )}
                    {file.starred && (
                      <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-black/55 text-amber-400 backdrop-blur-md">
                        <Star className="h-3.5 w-3.5 fill-amber-400" />
                      </span>
                    )}
                  </div>
                </div>

                {/* Footer info */}
                <div className="flex flex-1 flex-col justify-between gap-1.5 px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-start text-xs font-medium text-ink">
                        {file.name}
                      </p>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted">
                        <span className="font-mono tabular-nums">
                          {formatBytes(file.size, language)}
                        </span>
                        <span>·</span>
                        <span className="truncate">
                          {formatDate(file.updatedAt, language)}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onContextMenu(e, { kind: 'file', node: file });
                      }}
                      className="rounded-lg p-1 text-muted opacity-0 transition-opacity hover:bg-card hover:text-ink group-hover:opacity-100"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                  </div>

                  {(file.tags?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {file.tags!.slice(0, 3).map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTagClick(tag);
                          }}
                          className="rounded-full bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-accent hover:bg-accent/25"
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
