import { useEffect, useMemo, useState } from 'react';
import {
  CopyCheck,
  Folder,
  FolderPlus,
  Languages,
  Moon,
  RefreshCw,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { syncManifestNow } from '../../core/db/manifestSync';
import { useI18n } from '../../i18n';
import { useDriveStore } from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { formatBytes } from '../../utils/format';
import { FileCategoryIcon } from '../drive/FileGrid';

interface CommandPaletteProps {
  onNewFolder: () => void;
}

interface PaletteItem {
  id: string;
  group: 'action' | 'folder' | 'file';
  title: string;
  subtitle?: string;
  searchExtra?: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

export function CommandPalette({ onNewFolder }: CommandPaletteProps) {
  const { t, language } = useI18n();
  const isOpen = useDriveStore((s) => s.isCommandPaletteOpen);
  const setOpen = useDriveStore((s) => s.setCommandPaletteOpen);
  const folders = useDriveStore((s) => s.folders);
  const files = useDriveStore((s) => s.files);
  const setCurrentFolder = useDriveStore((s) => s.setCurrentFolder);
  const openPreview = useDriveStore((s) => s.openPreview);
  const openSettings = useDriveStore((s) => s.openSettings);
  const setDuplicateScannerOpen = useDriveStore((s) => s.setDuplicateScannerOpen);
  const toggleTheme = useSettingsStore((s) => s.toggleTheme);
  const toggleLanguage = useSettingsStore((s) => s.toggleLanguage);

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [isOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();

    const actions: PaletteItem[] = [
      {
        id: 'act-new-folder',
        group: 'action',
        title: t('palette.actionNewFolder'),
        icon: <FolderPlus className="h-4 w-4 text-accent" />,
        onSelect: () => {
          setOpen(false);
          onNewFolder();
        },
      },
      {
        id: 'act-sync',
        group: 'action',
        title: t('palette.actionSync'),
        icon: <RefreshCw className="h-4 w-4 text-transfer" />,
        onSelect: () => {
          setOpen(false);
          void syncManifestNow();
        },
      },
      {
        id: 'act-duplicates',
        group: 'action',
        title: t('palette.actionDuplicates'),
        icon: <CopyCheck className="h-4 w-4 text-amber-400" />,
        onSelect: () => {
          setOpen(false);
          setDuplicateScannerOpen(true);
        },
      },
      {
        id: 'act-settings',
        group: 'action',
        title: t('palette.actionSettings'),
        icon: <Settings className="h-4 w-4 text-muted" />,
        onSelect: () => {
          setOpen(false);
          openSettings('network');
        },
      },
      {
        id: 'act-theme',
        group: 'action',
        title: t('palette.actionToggleTheme'),
        icon: <Moon className="h-4 w-4 text-muted" />,
        onSelect: () => {
          setOpen(false);
          toggleTheme();
        },
      },
      {
        id: 'act-lang',
        group: 'action',
        title: t('palette.actionToggleLang'),
        icon: <Languages className="h-4 w-4 text-muted" />,
        onSelect: () => {
          setOpen(false);
          toggleLanguage();
        },
      },
    ];

    const folderItems: PaletteItem[] = folders
      .filter((f) => !f.trashed)
      .map((f) => ({
        id: `fld-${f.id}`,
        group: 'folder' as const,
        title: f.name,
        subtitle: t('drive.folder'),
        icon: <Folder className="h-4 w-4 text-accent" />,
        onSelect: () => {
          setCurrentFolder(f.id);
          setOpen(false);
        },
      }));

    const fileItems: PaletteItem[] = files
      .filter((f) => !f.trashed)
      .map((f) => ({
        id: `fil-${f.id}`,
        group: 'file' as const,
        title: f.name,
        subtitle: formatBytes(f.size, language),
        searchExtra: (f.tags ?? []).join(' '),
        icon: (
          <FileCategoryIcon
            mimeType={f.mimeType}
            fileName={f.name}
            className="h-4 w-4"
          />
        ),
        onSelect: () => {
          setCurrentFolder(f.folderId);
          openPreview(f.id);
          setOpen(false);
        },
      }));

    const all = [...folderItems, ...fileItems, ...actions];
    if (!q) return [...actions.slice(0, 3), ...folderItems.slice(0, 4), ...fileItems.slice(0, 6)];

    return all
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          (item.searchExtra?.toLowerCase().includes(q) ?? false)
      )
      .slice(0, 20);
  }, [
    query,
    folders,
    files,
    t,
    language,
    setOpen,
    onNewFolder,
    openSettings,
    setDuplicateScannerOpen,
    toggleTheme,
    toggleLanguage,
    setCurrentFolder,
    openPreview,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (items.length > 0 ? (i + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) =>
        items.length > 0 ? (i - 1 + items.length) % items.length : 0
      );
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex]!.onSelect();
    }
  };

  return (
    <div
      onClick={() => setOpen(false)}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-20 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-subtle bg-surface shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-subtle px-4 py-3.5">
          <Search className="h-4 w-4 text-accent" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('palette.placeholder')}
            autoFocus
            className="flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted"
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg p-1 text-muted hover:bg-card hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted">
              {t('palette.noResults')}
            </div>
          ) : (
            <div className="space-y-0.5">
              {items.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onSelect}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-start text-xs transition-colors ${
                    idx === activeIndex
                      ? 'bg-accent/15 text-ink'
                      : 'text-muted hover:bg-card hover:text-ink'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {item.icon}
                    <span className="truncate font-medium text-ink">
                      {item.title}
                    </span>
                  </div>
                  {item.subtitle && (
                    <span className="shrink-0 font-mono text-[11px] text-muted tabular-nums">
                      {item.subtitle}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
