import { useEffect, useRef } from 'react';
import {
  Archive,
  Download,
  Eye,
  FolderInput,
  FolderOpen,
  History,
  Info,
  Pencil,
  RotateCcw,
  Send,
  Star,
  Tag,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { FileNode, FolderNode } from '../../types/drive';

export type ContextMenuTarget =
  | { kind: 'folder'; node: FolderNode }
  | { kind: 'file'; node: FileNode };

export interface ContextMenuState {
  x: number;
  y: number;
  target: ContextMenuTarget;
}

interface ContextMenuProps {
  menu: ContextMenuState | null;
  onClose: () => void;
  onOpenFolder: (folder: FolderNode) => void;
  onDownloadZip: (folder: FolderNode) => void;
  onPreviewFile: (file: FileNode) => void;
  onDownloadFile: (file: FileNode) => void;
  onRename: (target: ContextMenuTarget) => void;
  onMove: (target: ContextMenuTarget) => void;
  onEditTags: (file: FileNode) => void;
  onUploadVersion: (file: FileNode) => void;
  onSendToBot: (file: FileNode) => void;
  onToggleStar: (file: FileNode) => void;
  onInfo: (file: FileNode) => void;
  onTrash: (target: ContextMenuTarget) => void;
  onRestore: (target: ContextMenuTarget) => void;
  onDeleteForever: (target: ContextMenuTarget) => void;
}

export function ContextMenu({
  menu,
  onClose,
  onOpenFolder,
  onDownloadZip,
  onPreviewFile,
  onDownloadFile,
  onRename,
  onMove,
  onEditTags,
  onUploadVersion,
  onSendToBot,
  onToggleStar,
  onInfo,
  onTrash,
  onRestore,
  onDeleteForever,
}: ContextMenuProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const isTrashed = menu.target.node.trashed;
  const menuWidth = 224;
  const menuHeight = 380;
  const clampedLeft = Math.max(
    8,
    Math.min(
      menu.x,
      (typeof window !== 'undefined' ? window.innerWidth : 1200) - menuWidth - 8
    )
  );
  const clampedTop = Math.max(
    8,
    Math.min(
      menu.y,
      (typeof window !== 'undefined' ? window.innerHeight : 800) - menuHeight - 8
    )
  );

  const itemClass =
    'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-xs font-medium text-ink transition-colors hover:bg-card';

  return (
    <div
      ref={ref}
      style={{ left: `${clampedLeft}px`, top: `${clampedTop}px` }}
      className="fixed z-50 w-56 rounded-xl border border-subtle bg-surface/95 p-1.5 shadow-2xl backdrop-blur-xl"
    >
      {!isTrashed && menu.target.kind === 'folder' && (
        <>
          <button
            type="button"
            onClick={() => {
              onOpenFolder(menu.target.node as FolderNode);
              onClose();
            }}
            className={itemClass}
          >
            <FolderOpen className="h-3.5 w-3.5 text-accent" />
            <span>{t('context.open')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onDownloadZip(menu.target.node as FolderNode);
              onClose();
            }}
            className={itemClass}
          >
            <Archive className="h-3.5 w-3.5 text-transfer" />
            <span>{t('context.downloadZip')}</span>
          </button>
        </>
      )}

      {!isTrashed && menu.target.kind === 'file' && (
        <>
          <button
            type="button"
            onClick={() => {
              onPreviewFile(menu.target.node as FileNode);
              onClose();
            }}
            className={itemClass}
          >
            <Eye className="h-3.5 w-3.5 text-accent" />
            <span>{t('context.preview')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onDownloadFile(menu.target.node as FileNode);
              onClose();
            }}
            className={itemClass}
          >
            <Download className="h-3.5 w-3.5 text-transfer" />
            <span>{t('context.download')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onSendToBot(menu.target.node as FileNode);
              onClose();
            }}
            className={itemClass}
          >
            <Send className="h-3.5 w-3.5 text-sky-400" />
            <span>{t('context.sendToBot')}</span>
          </button>
        </>
      )}

      {!isTrashed && (
        <>
          <div className="my-1 border-t border-subtle" />
          <button
            type="button"
            onClick={() => {
              onRename(menu.target);
              onClose();
            }}
            className={itemClass}
          >
            <Pencil className="h-3.5 w-3.5 text-muted" />
            <span>{t('context.rename')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onMove(menu.target);
              onClose();
            }}
            className={itemClass}
          >
            <FolderInput className="h-3.5 w-3.5 text-muted" />
            <span>{t('context.move')}</span>
          </button>
        </>
      )}

      {!isTrashed && menu.target.kind === 'file' && (
        <>
          <button
            type="button"
            onClick={() => {
              onEditTags(menu.target.node as FileNode);
              onClose();
            }}
            className={itemClass}
          >
            <Tag className="h-3.5 w-3.5 text-muted" />
            <span>{t('context.tags')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onUploadVersion(menu.target.node as FileNode);
              onClose();
            }}
            className={itemClass}
          >
            <History className="h-3.5 w-3.5 text-muted" />
            <span>{t('context.uploadVersion')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onToggleStar(menu.target.node as FileNode);
              onClose();
            }}
            className={itemClass}
          >
            <Star
              className={`h-3.5 w-3.5 ${
                (menu.target.node as FileNode).starred
                  ? 'fill-amber-400 text-amber-400'
                  : 'text-muted'
              }`}
            />
            <span>
              {(menu.target.node as FileNode).starred
                ? t('context.unstar')
                : t('context.star')}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              onInfo(menu.target.node as FileNode);
              onClose();
            }}
            className={itemClass}
          >
            <Info className="h-3.5 w-3.5 text-muted" />
            <span>{t('context.info')}</span>
          </button>
        </>
      )}

      <div className="my-1 border-t border-subtle" />

      {isTrashed ? (
        <>
          <button
            type="button"
            onClick={() => {
              onRestore(menu.target);
              onClose();
            }}
            className={itemClass}
          >
            <RotateCcw className="h-3.5 w-3.5 text-emerald-400" />
            <span>{t('context.restore')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onDeleteForever(menu.target);
              onClose();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-xs font-medium text-rose-400 transition-colors hover:bg-rose-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t('context.deleteForever')}</span>
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => {
            onTrash(menu.target);
            onClose();
          }}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-xs font-medium text-rose-400 transition-colors hover:bg-rose-500/10"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>{t('context.trash')}</span>
        </button>
      )}
    </div>
  );
}
