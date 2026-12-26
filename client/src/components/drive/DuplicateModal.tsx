import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CopyCheck,
  History,
  Search,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import { trashNodes } from '../../core/db/manifestSync';
import { useDuplicatePromptStore } from '../../core/telegram/uploadFlow';
import { useI18n } from '../../i18n';
import { useDriveStore } from '../../store/useDriveStore';
import type { FileNode } from '../../types/drive';
import { formatBytes } from '../../utils/format';

export function PreUploadDuplicateModal() {
  const { t, language } = useI18n();
  const queue = useDuplicatePromptStore((s) => s.queue);
  const resolveHead = useDuplicatePromptStore((s) => s.resolveHead);
  const [applyToAll, setApplyToAll] = useState(false);

  const head = queue[0];
  if (!head) return null;

  const matchLabel =
    head.matchKind === 'sha256'
      ? t('duplicates.matchSha')
      : head.matchKind === 'same_name_folder'
      ? t('duplicates.matchNameFolder')
      : t('duplicates.matchNameSize');

  const handleResolve = (action: 'skip' | 'keep_both' | 'new_version') => {
    const batchFlag = applyToAll;
    setApplyToAll(false);
    resolveHead(action, batchFlag);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-subtle bg-surface p-5 shadow-2xl">
        <div className="mb-3 flex items-center gap-2.5 text-amber-400">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <h3 className="text-sm font-semibold text-ink">
            {t('duplicates.promptTitle')}
          </h3>
        </div>

        <p className="mb-4 text-xs text-muted">{matchLabel}</p>

        <div className="space-y-2.5 rounded-xl border border-subtle bg-card/50 p-3.5 text-xs">
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted">{t('duplicates.incomingFile')}:</span>
            <span className="truncate font-medium text-ink">
              {head.file.name} ({formatBytes(head.file.size, language)})
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted">{t('duplicates.existingFile')}:</span>
            <span className="truncate font-medium text-accent">
              {head.existingFile.name} ({formatBytes(head.existingFile.size, language)})
            </span>
          </div>
        </div>

        {queue.length > 1 && (
          <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={applyToAll}
              onChange={(e) => setApplyToAll(e.target.checked)}
              className="rounded accent-accent"
            />
            <span>{t('duplicates.applyAll')}</span>
          </label>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => handleResolve('skip')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-card px-3.5 py-2 text-xs font-medium text-ink hover:bg-card/80"
          >
            <SkipForward className="h-3.5 w-3.5 text-muted" />
            <span>{t('duplicates.skip')}</span>
          </button>
          <button
            type="button"
            onClick={() => handleResolve('keep_both')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-card px-3.5 py-2 text-xs font-medium text-ink hover:border-accent/50"
          >
            <CopyCheck className="h-3.5 w-3.5 text-transfer" />
            <span>{t('duplicates.keepBoth')}</span>
          </button>
          <button
            type="button"
            onClick={() => handleResolve('new_version')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-medium text-white hover:opacity-95"
          >
            <History className="h-3.5 w-3.5" />
            <span>{t('duplicates.newVersion')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface DuplicateGroup {
  key: string;
  reason: 'sha256' | 'name_size';
  files: FileNode[];
  wastedBytes: number;
}

export function DuplicateScannerModal() {
  const { t, language } = useI18n();
  const isOpen = useDriveStore((s) => s.isDuplicateScannerOpen);
  const setOpen = useDriveStore((s) => s.setDuplicateScannerOpen);
  const files = useDriveStore((s) => s.files);
  const [scanned, setScanned] = useState(true);

  const groups = useMemo<DuplicateGroup[]>(() => {
    const active = files.filter((f) => !f.trashed);
    const bySha = new Map<string, FileNode[]>();
    const assigned = new Set<string>();
    const result: DuplicateGroup[] = [];

    for (const f of active) {
      if (f.sha256) {
        const list = bySha.get(f.sha256) ?? [];
        list.push(f);
        bySha.set(f.sha256, list);
      }
    }

    for (const [sha, list] of bySha.entries()) {
      if (list.length > 1) {
        const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt);
        for (const f of sorted) assigned.add(f.id);
        result.push({
          key: `sha:${sha}`,
          reason: 'sha256',
          files: sorted,
          wastedBytes: sorted.slice(1).reduce((s, f) => s + f.size, 0),
        });
      }
    }

    const byNameSize = new Map<string, FileNode[]>();
    for (const f of active) {
      if (assigned.has(f.id)) continue;
      const k = `${f.name.toLowerCase()}::${f.size}`;
      const list = byNameSize.get(k) ?? [];
      list.push(f);
      byNameSize.set(k, list);
    }

    for (const [k, list] of byNameSize.entries()) {
      if (list.length > 1) {
        const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt);
        result.push({
          key: `ns:${k}`,
          reason: 'name_size',
          files: sorted,
          wastedBytes: sorted.slice(1).reduce((s, f) => s + f.size, 0),
        });
      }
    }

    return result;
  }, [files]);

  if (!isOpen) return null;

  const totalWasted = groups.reduce((acc, g) => acc + g.wastedBytes, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-subtle bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-subtle px-5 py-4">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-accent" />
            <h2 className="text-sm font-semibold text-ink">
              {t('duplicates.scannerTitle')}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg p-1 text-muted hover:bg-card hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-subtle bg-card/50 p-3.5 text-xs">
            <p className="text-muted">{t('duplicates.scannerDesc')}</p>
            <button
              type="button"
              onClick={() => setScanned(true)}
              className="rounded-xl bg-accent px-3 py-1.5 font-medium text-white"
            >
              {t('duplicates.scanNow')}
            </button>
          </div>

          {scanned && groups.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center text-xs text-emerald-400">
              <CheckCircle2 className="h-8 w-8" />
              <span>{t('duplicates.noDuplicates')}</span>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-300">
                {t('duplicates.wastedSpace', {
                  size: formatBytes(totalWasted, language),
                  groups: groups.length,
                })}
              </div>

              <div className="space-y-3">
                {groups.map((group) => (
                  <div
                    key={group.key}
                    className="rounded-xl border border-subtle bg-card/40 p-3.5 text-xs"
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-accent">
                        {group.reason === 'sha256' ? 'SHA-256' : 'Name + Size'} ·{' '}
                        {formatBytes(group.files[0]?.size ?? 0, language)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void trashNodes(group.files.slice(1).map((f) => f.id))
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1 text-[11px] font-medium text-rose-400 hover:bg-rose-500/25"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>{t('duplicates.keepNewest')}</span>
                      </button>
                    </div>

                    <div className="space-y-1">
                      {group.files.map((f, idx) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between rounded-lg bg-surface px-2.5 py-1.5"
                        >
                          <span className="truncate font-medium text-ink">
                            {idx === 0 ? '★ ' : ''}
                            {f.name}
                          </span>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => void trashNodes([f.id])}
                              className="text-[11px] text-rose-400 hover:underline"
                            >
                              {t('duplicates.trashExtra')}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
