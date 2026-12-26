import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  Folder,
  Globe,
  HardDrive,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  Music,
  RefreshCw,
  Settings,
  Star,
  Trash2,
  Video,
  Waypoints,
  X,
} from 'lucide-react';
import { pingTelegramDc } from '../../core/telegram/client';
import { CutCloudLogo } from '../brand/CutCloudLogo';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';
import { useDriveStore } from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { FolderNode, QuickFilter } from '../../types/drive';
import { formatBytes, getFolderColorStyle } from '../../utils/format';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onDropMoveToFolder: (ids: string[], targetFolderId: string | null) => void;
}

function SidebarFolderTree({
  folders,
  parentId,
  depth,
  currentFolderId,
  quickFilter,
  onSelectFolder,
  onDropMoveToFolder,
}: {
  folders: FolderNode[];
  parentId: string | null;
  depth: number;
  currentFolderId: string | null;
  quickFilter: QuickFilter;
  onSelectFolder: (folderId: string) => void;
  onDropMoveToFolder: (ids: string[], targetFolderId: string | null) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const children = folders
    .filter((f) => !f.trashed && f.parentId === parentId)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  if (children.length === 0) return null;

  return (
    <div className="space-y-0.5">
      {children.map((folder) => {
        const hasKids = folders.some((f) => !f.trashed && f.parentId === folder.id);
        const isOpen = expanded.has(folder.id);
        const isActive = quickFilter === 'all' && currentFolderId === folder.id;
        const isDropTarget = dragOverId === folder.id;

        return (
          <div key={folder.id}>
            <div
              onClick={() => onSelectFolder(folder.id)}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('application/x-tgcloud-ids')) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDragOverId(folder.id);
                }
              }}
              onDragLeave={() => {
                if (dragOverId === folder.id) setDragOverId(null);
              }}
              onDrop={(e) => {
                setDragOverId(null);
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
              style={{ paddingInlineStart: `${depth * 14 + 10}px` }}
              className={`group flex cursor-pointer items-center gap-1.5 rounded-lg py-1.5 pe-2.5 text-xs transition-colors ${
                isDropTarget
                  ? 'bg-accent/20 text-accent ring-1 ring-accent/50'
                  : isActive
                  ? 'bg-accent/15 font-medium text-accent'
                  : 'text-muted hover:bg-card hover:text-ink'
              }`}
            >
              {hasKids ? (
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
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronRight className="h-3 w-3 rtl:rotate-180" />
                  )}
                </button>
              ) : (
                <span className="w-4 shrink-0" />
              )}
              <Folder
                className={`h-3.5 w-3.5 shrink-0 ${getFolderColorStyle(folder.color).textClass}`}
              />
              <span className="truncate">{folder.name}</span>
            </div>

            {isOpen && hasKids && (
              <SidebarFolderTree
                folders={folders}
                parentId={folder.id}
                depth={depth + 1}
                currentFolderId={currentFolderId}
                quickFilter={quickFilter}
                onSelectFolder={onSelectFolder}
                onDropMoveToFolder={onDropMoveToFolder}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function Sidebar({
  mobileOpen,
  onCloseMobile,
  onDropMoveToFolder,
}: SidebarProps) {
  const { t, language } = useI18n();
  const connectionMode = useSettingsStore((s) => s.connectionMode);
  const dcId = useAuthStore((s) => s.dcId);
  const dcPingMs = useAuthStore((s) => s.dcPingMs);
  const user = useAuthStore((s) => s.user);

  const folders = useDriveStore((s) => s.folders);
  const files = useDriveStore((s) => s.files);
  const currentFolderId = useDriveStore((s) => s.currentFolderId);
  const quickFilter = useDriveStore((s) => s.quickFilter);
  const activeVault = useDriveStore((s) => s.activeVault);
  const setCurrentFolder = useDriveStore((s) => s.setCurrentFolder);
  const setQuickFilter = useDriveStore((s) => s.setQuickFilter);
  const openSettings = useDriveStore((s) => s.openSettings);

  const [pinging, setPinging] = useState(false);
  const [rootDragOver, setRootDragOver] = useState(false);

  const activeFiles = files.filter((f) => !f.trashed);
  const activeFolders = folders.filter((f) => !f.trashed);
  const totalBytes = activeFiles.reduce((acc, f) => acc + f.size, 0);

  const navItems: Array<{
    key: QuickFilter;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'all', label: t('nav.allFiles'), icon: HardDrive },
    { key: 'recent', label: t('nav.recent'), icon: Clock },
    { key: 'photos', label: t('nav.photos'), icon: ImageIcon },
    { key: 'videos', label: t('nav.videos'), icon: Video },
    { key: 'audio', label: t('nav.audio'), icon: Music },
    { key: 'documents', label: t('nav.documents'), icon: FileText },
    { key: 'starred', label: t('nav.starred'), icon: Star },
    { key: 'trash', label: t('nav.trash'), icon: Trash2 },
  ];

  const handlePing = async () => {
    setPinging(true);
    try {
      await pingTelegramDc();
    } finally {
      setPinging(false);
    }
  };

  const sidebarContent = (
    <div className="flex h-full w-64 flex-col border-e border-subtle bg-surface/95">
      {/* Brand + User */}
      <div className="flex items-center justify-between border-b border-subtle px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0B0F17] text-[#F8FAFC] ring-1 ring-white/10 shadow-sm">
            <CutCloudLogo className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold tracking-tight text-ink">
              {t('app.name')}
            </div>
            {user && (
              <div className="truncate text-[11px] text-muted">
                {user.firstName} {user.lastName ?? ''}
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-lg p-1 text-muted hover:bg-card hover:text-ink lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Live Connection Status Badge */}
      <div className="px-3 pt-3">
        <div className="flex items-center justify-between rounded-xl border border-subtle bg-card/60 px-3 py-2 text-[11px]">
          <button
            type="button"
            onClick={() => openSettings('network')}
            className="flex min-w-0 items-center gap-1.5 text-start font-medium text-ink hover:text-accent"
          >
            {connectionMode === 'bridge' ? (
              <Waypoints className="h-3.5 w-3.5 shrink-0 text-transfer" />
            ) : (
              <Globe className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            )}
            <span className="truncate">
              {connectionMode === 'bridge' ? t('proxy.bridge') : t('proxy.direct')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handlePing()}
            title="Ping Telegram DC"
            className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] text-muted hover:text-ink tabular-nums"
          >
            {dcId ? `DC${dcId}` : 'DC?'}
            {dcPingMs !== null ? ` · ${dcPingMs}ms` : ''}
            <RefreshCw className={`h-2.5 w-2.5 ${pinging ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Scrollable Navigation + Recursive Folder Tree */}
      <div className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        <nav className="space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              quickFilter === item.key &&
              (item.key !== 'all' || currentFolderId === null);

            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  if (item.key === 'all') setCurrentFolder(null);
                  else setQuickFilter(item.key);
                  onCloseMobile();
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium transition-colors ${
                  active
                    ? 'bg-accent/15 text-accent'
                    : 'text-muted hover:bg-card hover:text-ink'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Folder Tree */}
        <div>
          <div className="mb-1.5 flex items-center justify-between px-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
            <span>{t('nav.folders')}</span>
          </div>

          <div
            onClick={() => {
              setCurrentFolder(null);
              onCloseMobile();
            }}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes('application/x-tgcloud-ids')) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setRootDragOver(true);
              }
            }}
            onDragLeave={() => setRootDragOver(false)}
            onDrop={(e) => {
              setRootDragOver(false);
              const raw = e.dataTransfer.getData('application/x-tgcloud-ids');
              if (!raw) return;
              e.preventDefault();
              try {
                onDropMoveToFolder(JSON.parse(raw) as string[], null);
              } catch {
                // ignore
              }
            }}
            className={`mb-0.5 flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              rootDragOver
                ? 'bg-accent/20 text-accent ring-1 ring-accent/50'
                : quickFilter === 'all' && currentFolderId === null
                ? 'bg-accent/15 text-accent'
                : 'text-muted hover:bg-card hover:text-ink'
            }`}
          >
            <HardDrive className="h-3.5 w-3.5 text-accent" />
            <span>{t('nav.rootDrive')}</span>
          </div>

          <SidebarFolderTree
            folders={folders}
            parentId={null}
            depth={1}
            currentFolderId={currentFolderId}
            quickFilter={quickFilter}
            onSelectFolder={(id) => {
              setCurrentFolder(id);
              onCloseMobile();
            }}
            onDropMoveToFolder={onDropMoveToFolder}
          />
        </div>
      </div>

      {/* Vault Channel & Storage Analytics */}
      <div className="space-y-2.5 border-t border-subtle p-3">
        {activeVault && (
          <button
            type="button"
            onClick={() => openSettings('vault')}
            className="flex w-full items-center justify-between rounded-xl border border-subtle bg-card/50 px-3 py-2 text-start text-xs hover:border-accent/40"
          >
            <div className="min-w-0">
              <div className="text-[10px] text-muted">{t('nav.vaultChannel')}</div>
              <div className="truncate font-medium text-ink">
                {activeVault.isSavedMessages
                  ? t('settings.savedMessages')
                  : activeVault.title}
              </div>
            </div>
            <Settings className="h-3.5 w-3.5 shrink-0 text-muted" />
          </button>
        )}

        <div className="rounded-xl border border-subtle bg-card/60 p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted">{t('nav.storageSummary')}</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
              <InfinityIcon className="h-3 w-3" />
            </span>
          </div>
          <div className="mt-1.5 font-mono text-base font-semibold text-ink tabular-nums">
            {formatBytes(totalBytes, language)}
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-muted">
            <span>{t('nav.filesCount', { count: activeFiles.length })}</span>
            <span>{t('nav.foldersCount', { count: activeFolders.length })}</span>
          </div>
          <div className="mt-1.5 text-[10px] font-medium text-accent">
            {t('app.unlimited')}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden h-full shrink-0 lg:block">{sidebarContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
