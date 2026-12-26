import {
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lock,
  Pause,
  Play,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { cancelDownload, pauseDownload, resumeDownload } from '../../core/telegram/downloader';
import { cancelUpload, pauseUpload, resumeUpload } from '../../core/telegram/uploader';
import { cancelZipArchiveJob } from '../../core/zip/folderArchiver';
import { useI18n } from '../../i18n';
import { useTransferStore } from '../../store/useTransferStore';
import { formatBytes, formatDuration, formatSpeed } from '../../utils/format';

export function TransferDrawer() {
  const { t, language } = useI18n();
  const tasks = useTransferStore((s) => s.tasks);
  const drawerOpen = useTransferStore((s) => s.drawerOpen);
  const drawerCollapsed = useTransferStore((s) => s.drawerCollapsed);
  const setDrawerOpen = useTransferStore((s) => s.setDrawerOpen);
  const setDrawerCollapsed = useTransferStore((s) => s.setDrawerCollapsed);
  const clearCompleted = useTransferStore((s) => s.clearCompleted);
  const removeTask = useTransferStore((s) => s.removeTask);

  if (!drawerOpen || tasks.length === 0) return null;

  const activeTasks = tasks.filter(
    (task) =>
      task.status === 'active' || task.status === 'queued' || task.status === 'paused'
  );
  const totalBytes = tasks.reduce((acc, task) => acc + task.size, 0);
  const doneBytes = tasks.reduce((acc, task) => acc + task.transferredBytes, 0);
  const aggregatePercent =
    totalBytes > 0 ? Math.min(100, Math.round((doneBytes / totalBytes) * 100)) : 100;

  const handlePause = (id: string, dir: 'upload' | 'download') => {
    if (dir === 'upload') pauseUpload(id);
    else pauseDownload(id);
  };

  const handleResume = (id: string, dir: 'upload' | 'download') => {
    if (dir === 'upload') resumeUpload(id);
    else resumeDownload(id);
  };

  const handleCancel = (id: string, dir: 'upload' | 'download', mimeType?: string) => {
    if (dir === 'upload') cancelUpload(id);
    else if (mimeType === 'application/zip') {
      cancelZipArchiveJob(id);
      cancelDownload(id);
    } else {
      cancelDownload(id);
    }
  };

  return (
    <div className="fixed bottom-4 end-4 z-40 w-[23rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-subtle bg-surface/95 shadow-2xl backdrop-blur-xl">
      {/* Header */}
      <div
        onClick={() => setDrawerCollapsed(!drawerCollapsed)}
        className="flex cursor-pointer items-center justify-between gap-2 border-b border-subtle bg-card/70 px-4 py-3"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              activeTasks.length > 0 ? 'animate-pulse bg-transfer' : 'bg-emerald-400'
            }`}
          />
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-ink">
              {activeTasks.length > 0
                ? t('transfers.activeCount', { count: activeTasks.length })
                : t('transfers.completedAll')}
            </div>
            {drawerCollapsed && activeTasks.length > 0 && (
              <div className="mt-1 h-1 w-32 overflow-hidden rounded-full bg-surface">
                <div
                  className="h-full bg-transfer transition-all duration-300"
                  style={{ width: `${aggregatePercent}%` }}
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1">
          {tasks.some(
            (x) =>
              x.status === 'completed' ||
              x.status === 'error' ||
              x.status === 'cancelled'
          ) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                clearCompleted();
              }}
              title={t('transfers.clearCompleted')}
              className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-ink"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDrawerCollapsed(!drawerCollapsed);
            }}
            className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-ink"
          >
            {drawerCollapsed ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
          {activeTasks.length === 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setDrawerOpen(false);
              }}
              className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Task List */}
      {!drawerCollapsed && (
        <div className="max-h-80 divide-y divide-subtle overflow-y-auto">
          {tasks.map((task) => {
            const isActive = task.status === 'active';
            const isPaused = task.status === 'paused';
            const isQueued = task.status === 'queued';
            const isDone = task.status === 'completed';
            const isErr = task.status === 'error' || task.status === 'cancelled';

            return (
              <div key={task.id} className="space-y-1.5 px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    {task.direction === 'upload' ? (
                      <ArrowUpCircle className="h-4 w-4 shrink-0 text-accent" />
                    ) : (
                      <ArrowDownCircle className="h-4 w-4 shrink-0 text-transfer" />
                    )}
                    <span className="truncate text-xs font-medium text-ink">
                      {task.fileName}
                    </span>
                    {task.isEncrypted && (
                      <Lock className="h-3 w-3 shrink-0 text-emerald-400" />
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {isActive && (
                      <button
                        type="button"
                        onClick={() => handlePause(task.id, task.direction)}
                        title={t('transfers.pause')}
                        className="rounded p-1 text-muted hover:bg-card hover:text-ink"
                      >
                        <Pause className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {isPaused && (
                      <button
                        type="button"
                        onClick={() => handleResume(task.id, task.direction)}
                        title={t('transfers.resume')}
                        className="rounded p-1 text-accent hover:bg-card"
                      >
                        <Play className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {(isActive || isPaused || isQueued) && (
                      <button
                        type="button"
                        onClick={() => handleCancel(task.id, task.direction, task.mimeType)}
                        title={t('transfers.cancel')}
                        className="rounded p-1 text-muted hover:bg-rose-500/10 hover:text-rose-400"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {(isDone || isErr) && (
                      <button
                        type="button"
                        onClick={() => removeTask(task.id)}
                        className="rounded p-1 text-muted hover:bg-card hover:text-ink"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress bar */}
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-card">
                  <div
                    className={`h-full transition-all duration-200 ${
                      isDone
                        ? 'bg-emerald-500'
                        : isErr
                        ? 'bg-rose-500'
                        : isPaused
                        ? 'bg-amber-400'
                        : 'bg-transfer'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, task.progress))}%` }}
                  />
                </div>

                {/* Status telemetry row */}
                <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-muted tabular-nums">
                  <span className="truncate">
                    {formatBytes(task.transferredBytes, language)} /{' '}
                    {formatBytes(task.size, language)}
                  </span>

                  <div className="flex items-center gap-2">
                    {isActive && (
                      <>
                        <span className="text-transfer">
                          {formatSpeed(task.speedBytesPerSec, language)}
                        </span>
                        {task.etaSeconds !== null && (
                          <span>
                            {t('transfers.eta', {
                              time: formatDuration(task.etaSeconds),
                            })}
                          </span>
                        )}
                      </>
                    )}
                    {isQueued && <span>{t('transfers.queued')}</span>}
                    {isPaused && (
                      <span className="text-amber-400">{t('transfers.paused')}</span>
                    )}
                    {isDone && (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" />
                        {t('transfers.completed')}
                      </span>
                    )}
                    {isErr && (
                      <span className="inline-flex items-center gap-1 text-rose-400">
                        <XCircle className="h-3 w-3" />
                        {task.status === 'cancelled'
                          ? t('transfers.cancelled')
                          : t('transfers.error')}
                      </span>
                    )}
                  </div>
                </div>

                {task.error && (
                  <p className="text-[11px] leading-snug text-rose-400">
                    {task.error}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
