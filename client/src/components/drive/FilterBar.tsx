import { useMemo, useState } from 'react';
import { BookmarkPlus, Search, Tag, Trash2, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  hasActiveSearchFilters,
  useDriveStore,
} from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { FileTypeFilter } from '../../types/drive';

export function FilterBar({ matchCount }: { matchCount: number }) {
  const { t } = useI18n();
  const filterBarOpen = useDriveStore((s) => s.filterBarOpen);
  const filters = useDriveStore((s) => s.filters);
  const files = useDriveStore((s) => s.files);
  const setFilters = useDriveStore((s) => s.setFilters);
  const resetFilters = useDriveStore((s) => s.resetFilters);

  const filterPresets = useSettingsStore((s) => s.filterPresets);
  const addFilterPreset = useSettingsStore((s) => s.addFilterPreset);
  const removeFilterPreset = useSettingsStore((s) => s.removeFilterPreset);

  const [presetName, setPresetName] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);

  const allTags = useMemo(() => {
    const tagSet = new Set<string>();
    for (const f of files) {
      if (f.trashed) continue;
      for (const tag of f.tags ?? []) {
        tagSet.add(tag);
      }
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
  }, [files]);

  const active = hasActiveSearchFilters(filters);

  if (!filterBarOpen && !active) return null;

  const typeOptions: Array<{ id: FileTypeFilter; label: string }> = [
    { id: 'image', label: t('filters.typeImage') },
    { id: 'video', label: t('filters.typeVideo') },
    { id: 'audio', label: t('filters.typeAudio') },
    { id: 'document', label: t('filters.typeDocument') },
    { id: 'archive', label: t('filters.typeArchive') },
    { id: 'encrypted', label: t('filters.typeEncrypted') },
  ];

  const toggleType = (type: FileTypeFilter) => {
    const exists = filters.types.includes(type);
    setFilters({
      types: exists
        ? filters.types.filter((x) => x !== type)
        : [...filters.types, type],
    });
  };

  const toggleTag = (tag: string) => {
    const exists = filters.tags.includes(tag);
    setFilters({
      tags: exists
        ? filters.tags.filter((x) => x !== tag)
        : [...filters.tags, tag],
    });
  };

  const handleSavePreset = (e: React.FormEvent) => {
    e.preventDefault();
    if (!presetName.trim()) return;
    addFilterPreset({
      id: crypto.randomUUID(),
      name: presetName.trim(),
      filters: { ...filters },
    });
    setPresetName('');
    setSavingPreset(false);
  };

  return (
    <div className="border-b border-subtle bg-surface/80 px-4 py-3 text-xs backdrop-blur-md">
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Free-text query */}
        <div className="relative min-w-[14rem] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={filters.query}
            onChange={(e) => setFilters({ query: e.target.value })}
            placeholder={t('filters.searchInputPlaceholder')}
            className="w-full rounded-xl border border-subtle bg-card py-1.5 ps-8 pe-3 text-xs text-ink outline-none focus:border-accent"
          />
        </div>

        {/* File type pills */}
        <div className="flex flex-wrap items-center gap-1">
          {typeOptions.map((opt) => {
            const selected = filters.types.includes(opt.id);
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => toggleType(opt.id)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  selected
                    ? 'border-accent bg-accent/20 text-accent'
                    : 'border-subtle bg-card/60 text-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Size range (MB) */}
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            min="0"
            step="1"
            dir="ltr"
            value={filters.minMB}
            onChange={(e) => setFilters({ minMB: e.target.value })}
            placeholder={t('filters.sizeMin')}
            className="w-20 rounded-lg border border-subtle bg-card px-2 py-1 font-mono text-[11px] text-ink outline-none focus:border-accent"
          />
          <span className="text-muted">–</span>
          <input
            type="number"
            min="0"
            step="1"
            dir="ltr"
            value={filters.maxMB}
            onChange={(e) => setFilters({ maxMB: e.target.value })}
            placeholder={t('filters.sizeMax')}
            className="w-20 rounded-lg border border-subtle bg-card px-2 py-1 font-mono text-[11px] text-ink outline-none focus:border-accent"
          />
        </div>

        {/* Date range */}
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            dir="ltr"
            value={filters.dateFrom}
            onChange={(e) => setFilters({ dateFrom: e.target.value })}
            title={t('filters.dateFrom')}
            className="rounded-lg border border-subtle bg-card px-2 py-1 font-mono text-[11px] text-ink outline-none focus:border-accent"
          />
          <span className="text-muted">→</span>
          <input
            type="date"
            dir="ltr"
            value={filters.dateTo}
            onChange={(e) => setFilters({ dateTo: e.target.value })}
            title={t('filters.dateTo')}
            className="rounded-lg border border-subtle bg-card px-2 py-1 font-mono text-[11px] text-ink outline-none focus:border-accent"
          />
        </div>

        {active && (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-400 hover:bg-rose-500/20"
          >
            <X className="h-3 w-3" />
            <span>{t('filters.clearAll')}</span>
          </button>
        )}
      </div>

      {/* Tags + Presets Row */}
      {(allTags.length > 0 || filterPresets.length > 0 || active) && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-subtle/60 pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {allTags.length > 0 && (
              <>
                <Tag className="h-3.5 w-3.5 text-muted" />
                {allTags.map((tag) => {
                  const selected = filters.tags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                        selected
                          ? 'border-accent bg-accent text-white'
                          : 'border-subtle bg-card text-muted hover:text-ink'
                      }`}
                    >
                      #{tag}
                    </button>
                  );
                })}
                {filters.tags.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setFilters({
                        tagMatchMode: filters.tagMatchMode === 'AND' ? 'OR' : 'AND',
                      })
                    }
                    className="rounded-lg border border-subtle bg-surface px-2 py-0.5 font-mono text-[10px] text-accent"
                  >
                    {filters.tagMatchMode === 'AND'
                      ? t('filters.tagModeAnd')
                      : t('filters.tagModeOr')}
                  </button>
                )}
              </>
            )}

            {filterPresets.map((preset) => (
              <div
                key={preset.id}
                className="inline-flex items-center overflow-hidden rounded-lg border border-subtle bg-card"
              >
                <button
                  type="button"
                  onClick={() => setFilters({ ...preset.filters })}
                  className="px-2 py-0.5 text-[11px] text-ink hover:text-accent"
                >
                  ★ {preset.name}
                </button>
                <button
                  type="button"
                  onClick={() => removeFilterPreset(preset.id)}
                  className="px-1.5 py-0.5 text-muted hover:text-rose-400"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {active && (
              <span className="text-[11px] text-accent">
                {t('filters.activeResults', { count: matchCount })}
              </span>
            )}
            {active && !savingPreset && (
              <button
                type="button"
                onClick={() => setSavingPreset(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-card px-2 py-1 text-[11px] text-ink hover:border-accent/50"
              >
                <BookmarkPlus className="h-3 w-3 text-accent" />
                <span>{t('filters.savePreset')}</span>
              </button>
            )}
            {savingPreset && (
              <form onSubmit={handleSavePreset} className="flex items-center gap-1">
                <input
                  type="text"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder={t('filters.presetNamePrompt')}
                  autoFocus
                  className="w-32 rounded-lg border border-subtle bg-card px-2 py-0.5 text-[11px] text-ink outline-none focus:border-accent"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-accent px-2 py-0.5 text-[11px] text-white"
                >
                  {t('modals.save')}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
