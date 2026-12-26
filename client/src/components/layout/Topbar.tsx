import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownUp,
  ChevronDown,
  ChevronRight,
  CopyCheck,
  FolderPlus,
  FolderUp,
  Languages,
  LayoutGrid,
  List,
  Menu,
  Moon,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  Upload,
} from 'lucide-react';
import { syncManifestNow } from '../../core/db/manifestSync';
import {
  enqueueDirectoryInputFiles,
  enqueueFilesUpload,
} from '../../core/telegram/uploader';
import { useI18n } from '../../i18n';
import {
  hasActiveSearchFilters,
  useDriveStore,
} from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { SortField } from '../../types/drive';
import { getFolderBreadcrumbs } from '../../utils/format';
import { CutCloudLogo } from '../brand/CutCloudLogo';

interface TopbarProps {
  onOpenMobileSidebar: () => void;
  onNewFolder: () => void;
  onDropMoveToFolder: (ids: string[], targetFolderId: string | null) => void;
}

export function Topbar({
  onOpenMobileSidebar,
  onNewFolder,
  onDropMoveToFolder,
}: TopbarProps) {
  const { t, language } = useI18n();
  const theme = useSettingsStore((s) => s.theme);
  const toggleTheme = useSettingsStore((s) => s.toggleTheme);
  const toggleLanguage = useSettingsStore((s) => s.toggleLanguage);
  const filters = useDriveStore((s) => s.filters);
  const filterBarOpen = useDriveStore((s) => s.filterBarOpen);
  const setFilterBarOpen = useDriveStore((s) => s.setFilterBarOpen);
  const setDuplicateScannerOpen = useDriveStore((s) => s.setDuplicateScannerOpen);
  const filtersActive = hasActiveSearchFilters(filters);

  const folders = useDriveStore((s) => s.folders);
  const currentFolderId = useDriveStore((s) => s.currentFolderId);
  const quickFilter = useDriveStore((s) => s.quickFilter);
  const viewMode = useDriveStore((s) => s.viewMode);
  const sort = useDriveStore((s) => s.sort);
  const syncStatus = useDriveStore((s) => s.syncStatus);
  const setCurrentFolder = useDriveStore((s) => s.setCurrentFolder);
  const setViewMode = useDriveStore((s) => s.setViewMode);
  const setSort = useDriveStore((s) => s.setSort);
  const setCommandPaletteOpen = useDriveStore((s) => s.setCommandPaletteOpen);
  const openSettings = useDriveStore((s) => s.openSettings);

  const [uploadMenuOpen, setUploadMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [dropCrumbId, setDropCrumbId] = useState<string | null | undefined>(undefined);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dirInputRef = useRef<HTMLInputElement | null>(null);
  const uploadMenuRef = useRef<HTMLDivElement | null>(null);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (uploadMenuRef.current && !uploadMenuRef.current.contains(e.target as Node)) {
        setUploadMenuOpen(false);
      }
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, []);

  const breadcrumbs =
    quickFilter === 'all' ? getFolderBreadcrumbs(folders, currentFolderId) : [];

  const filterTitleMap: Record<string, string> = {
    all: t('nav.rootDrive'),
    recent: t('nav.recent'),
    photos: t('nav.photos'),
    videos: t('nav.videos'),
    audio: t('nav.audio'),
    documents: t('nav.documents'),
    starred: t('nav.starred'),
    trash: t('nav.trash'),
  };

  const sortFields: Array<{ field: SortField; label: string }> = [
    { field: 'name', label: t('topbar.sortName') },
    { field: 'size', label: t('topbar.sortSize') },
    { field: 'updatedAt', label: t('topbar.sortDate') },
    { field: 'mimeType', label: t('topbar.sortType') },
  ];

  const activeSortLabel =
    sortFields.find((s) => s.field === sort.field)?.label ?? t('topbar.sortBy');

  const handleSortField = (field: SortField) => {
    if (sort.field === field) {
      setSort({
        field,
        direction: sort.direction === 'asc' ? 'desc' : 'asc',
      });
    } else {
      setSort({ field, direction: field === 'name' || field === 'mimeType' ? 'asc' : 'desc' });
    }
    setSortMenuOpen(false);
  };

  return (
    <header className="relative z-30 flex flex-wrap items-center justify-between gap-3 border-b border-subtle bg-surface/90 px-4 py-3 backdrop-blur-md">
      {/* Start side: mobile menu + breadcrumbs */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          className="rounded-lg p-1.5 text-muted hover:bg-card hover:text-ink lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0B0F17] text-[#F8FAFC] ring-1 ring-white/10 lg:hidden">
          <CutCloudLogo className="h-4 w-4" />
        </div>

        <nav className="flex min-w-0 items-center gap-1 text-sm">
          <button
            type="button"
            onClick={() => setCurrentFolder(null)}
            onDragOver={(e) => {
              if (
                quickFilter === 'all' &&
                e.dataTransfer.types.includes('application/x-tgcloud-ids')
              ) {
                e.preventDefault();
                setDropCrumbId(null);
              }
            }}
            onDragLeave={() => setDropCrumbId(undefined)}
            onDrop={(e) => {
              setDropCrumbId(undefined);
              const raw = e.dataTransfer.getData('application/x-tgcloud-ids');
              if (!raw) return;
              e.preventDefault();
              try {
                onDropMoveToFolder(JSON.parse(raw) as string[], null);
              } catch {
                // ignore
              }
            }}
            className={`truncate rounded-lg px-2 py-1 font-medium transition-colors ${
              dropCrumbId === null
                ? 'bg-accent/20 text-accent'
                : currentFolderId === null
                ? 'text-ink'
                : 'text-muted hover:bg-card hover:text-ink'
            }`}
          >
            {filterTitleMap[quickFilter] ?? t('nav.rootDrive')}
          </button>

          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <div key={crumb.id} className="flex min-w-0 items-center gap-1">
                <ChevronRight className="h-4 w-4 shrink-0 text-muted rtl:rotate-180" />
                <button
                  type="button"
                  onClick={() => setCurrentFolder(crumb.id)}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('application/x-tgcloud-ids')) {
                      e.preventDefault();
                      setDropCrumbId(crumb.id);
                    }
                  }}
                  onDragLeave={() => setDropCrumbId(undefined)}
                  onDrop={(e) => {
                    setDropCrumbId(undefined);
                    const raw = e.dataTransfer.getData('application/x-tgcloud-ids');
                    if (!raw) return;
                    e.preventDefault();
                    try {
                      onDropMoveToFolder(JSON.parse(raw) as string[], crumb.id);
                    } catch {
                      // ignore
                    }
                  }}
                  className={`max-w-[11rem] truncate rounded-lg px-2 py-1 font-medium transition-colors ${
                    dropCrumbId === crumb.id
                      ? 'bg-accent/20 text-accent'
                      : isLast
                      ? 'text-ink'
                      : 'text-muted hover:bg-card hover:text-ink'
                  }`}
                >
                  {crumb.name}
                </button>
              </div>
            );
          })}
        </nav>
      </div>

      {/* End side: search trigger, view/sort, actions, toggles */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Command Palette Trigger */}
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="flex items-center gap-2 rounded-xl border border-subtle bg-card/60 px-3 py-1.5 text-xs text-muted transition-colors hover:border-accent/50 hover:text-ink"
        >
          <Search className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t('topbar.searchPlaceholder')}</span>
          <kbd
            dir="ltr"
            className="hidden rounded border border-subtle bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted md:inline"
          >
            Ctrl+K
          </kbd>
        </button>

        {/* Sync Now */}
        <button
          type="button"
          onClick={() => void syncManifestNow()}
          title={t('topbar.syncNow')}
          className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-subtle bg-card/60 text-muted transition-colors hover:border-accent/50 hover:text-ink"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${
              syncStatus === 'syncing'
                ? 'animate-spin text-transfer'
                : syncStatus === 'error'
                ? 'text-rose-400'
                : ''
            }`}
          />
        </button>

        {/* Sort Menu */}
        <div ref={sortMenuRef} className="relative">
          <button
            type="button"
            aria-expanded={sortMenuOpen}
            aria-haspopup="menu"
            onClick={() => setSortMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-card/60 px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent/50"
          >
            <ArrowDownUp className="h-3.5 w-3.5 text-accent" />
            <span className="hidden md:inline">{activeSortLabel}</span>
            <span className="font-mono text-[10px] text-muted">
              {sort.direction === 'asc' ? '↑' : '↓'}
            </span>
          </button>

          {sortMenuOpen && (
            <div
              role="menu"
              className="absolute end-0 top-full z-50 mt-1.5 w-48 rounded-xl border border-subtle bg-surface p-1.5 shadow-2xl"
            >
              {sortFields.map((item) => {
                const active = sort.field === item.field;
                return (
                  <button
                    key={item.field}
                    type="button"
                    role="menuitem"
                    onClick={() => handleSortField(item.field)}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                      active
                        ? 'bg-accent/15 font-medium text-accent'
                        : 'text-ink hover:bg-card'
                    }`}
                  >
                    <span>{item.label}</span>
                    {active && (
                      <span className="font-mono text-[10px]">
                        {sort.direction === 'asc' ? '↑' : '↓'}
                      </span>
                    )}
                  </button>
                );
              })}

              <div className="my-1 border-t border-subtle" />

              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setSort({ field: sort.field, direction: 'asc' });
                    setSortMenuOpen(false);
                  }}
                  className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                    sort.direction === 'asc'
                      ? 'bg-accent text-white'
                      : 'text-muted hover:bg-card hover:text-ink'
                  }`}
                >
                  {t('topbar.sortAsc')} ↑
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSort({ field: sort.field, direction: 'desc' });
                    setSortMenuOpen(false);
                  }}
                  className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                    sort.direction === 'desc'
                      ? 'bg-accent text-white'
                      : 'text-muted hover:bg-card hover:text-ink'
                  }`}
                >
                  {t('topbar.sortDesc')} ↓
                </button>
              </div>
            </div>
          )}
        </div>

        {/* View Toggle */}
        <div className="inline-flex rounded-xl border border-subtle bg-card/60 p-0.5">
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            title={t('topbar.gridView')}
            className={`rounded-lg p-1.5 transition-colors ${
              viewMode === 'grid' ? 'bg-surface text-accent shadow-xs' : 'text-muted hover:text-ink'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            title={t('topbar.listView')}
            className={`rounded-lg p-1.5 transition-colors ${
              viewMode === 'list' ? 'bg-surface text-accent shadow-xs' : 'text-muted hover:text-ink'
            }`}
          >
            <List className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* New Folder */}
        {quickFilter !== 'trash' && (
          <button
            type="button"
            onClick={onNewFolder}
            className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-card/60 px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent/50"
          >
            <FolderPlus className="h-3.5 w-3.5 text-accent" />
            <span className="hidden sm:inline">{t('topbar.newFolder')}</span>
          </button>
        )}

        {/* Upload Split Dropdown */}
        {quickFilter !== 'trash' && (
          <div ref={uploadMenuRef} className="relative">
            <div className="inline-flex overflow-hidden rounded-xl bg-accent text-white shadow-sm">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium hover:bg-white/10"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{t('topbar.upload')}</span>
              </button>
              <button
                type="button"
                onClick={() => setUploadMenuOpen((v) => !v)}
                className="border-s border-white/20 px-1.5 py-1.5 hover:bg-white/10"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>

            {uploadMenuOpen && (
              <div className="absolute end-0 top-full z-50 mt-1.5 w-44 rounded-xl border border-subtle bg-surface p-1.5 shadow-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setUploadMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-ink hover:bg-card"
                >
                  <Upload className="h-3.5 w-3.5 text-accent" />
                  <span>{t('topbar.uploadFiles')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUploadMenuOpen(false);
                    dirInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-ink hover:bg-card"
                >
                  <FolderUp className="h-3.5 w-3.5 text-transfer" />
                  <span>{t('topbar.uploadFolder')}</span>
                </button>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  enqueueFilesUpload(Array.from(e.target.files), currentFolderId);
                }
                e.target.value = '';
              }}
            />
            <input
              ref={dirInputRef}
              type="file"
              multiple
              {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  void enqueueDirectoryInputFiles(e.target.files, currentFolderId);
                }
                e.target.value = '';
              }}
            />
          </div>
        )}

        {/* Filters & Duplicates */}
        <button
          type="button"
          onClick={() => setFilterBarOpen(!filterBarOpen)}
          title={t('topbar.filters')}
          className={`relative inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors ${
            filterBarOpen || filtersActive
              ? 'border-accent/60 bg-accent/15 text-accent'
              : 'border-subtle bg-card/60 text-muted hover:border-accent/50 hover:text-ink'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">{t('topbar.filters')}</span>
          {filtersActive && (
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setDuplicateScannerOpen(true)}
          title={t('topbar.duplicates')}
          className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-subtle bg-card/60 text-muted hover:border-accent/50 hover:text-ink"
        >
          <CopyCheck className="h-3.5 w-3.5" />
        </button>

        {/* Language, Theme, Settings */}
        <button
          type="button"
          onClick={toggleLanguage}
          title={t('topbar.langToggle')}
          className="inline-flex h-8 items-center gap-1 rounded-xl border border-subtle bg-card/60 px-2.5 text-xs font-medium text-ink hover:border-accent/50"
        >
          <Languages className="h-3.5 w-3.5 text-accent" />
          <span>{language === 'fa' ? 'EN' : 'FA'}</span>
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          title={t('topbar.themeToggle')}
          className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-subtle bg-card/60 text-muted hover:border-accent/50 hover:text-ink"
        >
          {theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => openSettings('network')}
          title={t('topbar.settings')}
          className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-subtle bg-card/60 text-muted hover:border-accent/50 hover:text-ink"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
