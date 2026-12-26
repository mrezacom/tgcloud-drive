import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Lock,
  RotateCw,
  Settings,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { enqueueFileDownload, fetchFilePreviewBlob } from '../../core/telegram/downloader';
import { useI18n } from '../../i18n';
import { useDriveStore } from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { FileNode } from '../../types/drive';
import { categorizeFile, formatBytes } from '../../utils/format';
import { CodePdfViewer } from './CodePdfViewer';
import { VideoPlayer } from './VideoPlayer';

interface PreviewModalProps {
  file: FileNode | null;
  siblingFiles: FileNode[];
  onClose: () => void;
  onSelectFile: (fileId: string) => void;
}

function ImagePreview({ file }: { file: FileNode }) {
  const { t } = useI18n();
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    let active = true;
    let url: string | null = null;
    setLoading(true);
    setErrorMsg(null);
    setZoom(1);
    setRotation(0);

    fetchFilePreviewBlob(file)
      .then((blob) => {
        if (!active) return;
        url = URL.createObjectURL(blob);
        setImgUrl(url);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : 'Failed loading image');
        setLoading(false);
      });

    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);

  if (loading) {
    return (
      <div className="flex flex-col items-center gap-3 text-zinc-300">
        <Loader2 className="h-8 w-8 animate-spin text-accent" />
        <span className="text-xs">{t('preview.loading')}</span>
      </div>
    );
  }

  if (errorMsg || !imgUrl) {
    return (
      <div className="max-w-md rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-center text-xs text-rose-300">
        {errorMsg || t('preview.unsupported')}
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center">
      <div className="flex max-h-[75vh] max-w-[85vw] items-center justify-center overflow-auto">
        <img
          src={imgUrl}
          alt={file.name}
          style={{
            transform: `scale(${zoom}) rotate(${rotation}deg)`,
          }}
          className="max-h-[74vh] max-w-[82vw] rounded-xl object-contain shadow-2xl transition-transform duration-200"
        />
      </div>

      {/* Image controls */}
      <div className="mt-4 inline-flex items-center gap-1 rounded-xl border border-white/10 bg-zinc-900/90 p-1 text-zinc-200 backdrop-blur-md">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.25, z - 0.25))}
          title={t('preview.zoomOut')}
          className="rounded-lg p-2 hover:bg-white/10"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <span className="min-w-12 text-center font-mono text-xs tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(4, z + 0.25))}
          title={t('preview.zoomIn')}
          className="rounded-lg p-2 hover:bg-white/10"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <div className="mx-1 h-4 w-px bg-white/15" />
        <button
          type="button"
          onClick={() => setRotation((r) => (r + 90) % 360)}
          title={t('preview.rotate')}
          className="rounded-lg p-2 hover:bg-white/10"
        >
          <RotateCw className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setZoom(1);
            setRotation(0);
          }}
          className="rounded-lg px-2.5 py-1 text-xs hover:bg-white/10"
        >
          {t('preview.resetView')}
        </button>
      </div>
    </div>
  );
}

export function PreviewModal({
  file,
  siblingFiles,
  onClose,
  onSelectFile,
}: PreviewModalProps) {
  const { t, language } = useI18n();
  const e2eePassphrase = useSettingsStore((s) => s.e2eePassphrase);
  const openSettings = useDriveStore((s) => s.openSettings);

  const currentIdx = file ? siblingFiles.findIndex((f) => f.id === file.id) : -1;
  const prevFile = currentIdx > 0 ? siblingFiles[currentIdx - 1] ?? null : null;
  const nextFile =
    currentIdx >= 0 && currentIdx < siblingFiles.length - 1
      ? siblingFiles[currentIdx + 1] ?? null
      : null;

  useEffect(() => {
    if (!file) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        const target = language === 'fa' ? nextFile : prevFile;
        if (target) onSelectFile(target.id);
      } else if (e.key === 'ArrowRight') {
        const target = language === 'fa' ? prevFile : nextFile;
        if (target) onSelectFile(target.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [file, language, prevFile, nextFile, onClose, onSelectFile]);

  if (!file) return null;

  const category = categorizeFile(file.mimeType, file.name);
  const isLockedEncrypted = file.isEncrypted && !e2eePassphrase;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/90 text-white backdrop-blur-md">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          {file.isEncrypted && (
            <Lock className="h-4 w-4 shrink-0 text-emerald-400" />
          )}
          <div className="min-w-0">
            <h3 className="truncate text-sm font-medium">{file.name}</h3>
            <p className="font-mono text-[11px] text-zinc-400 tabular-nums">
              {formatBytes(file.size, language)} · {file.mimeType}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void enqueueFileDownload(file)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-medium text-white hover:opacity-95"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t('preview.download')}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('preview.close')}
            className="rounded-xl border border-white/10 bg-white/5 p-2 text-zinc-300 hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Viewer Stage */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-4 sm:p-8">
        {prevFile && (
          <button
            type="button"
            onClick={() => onSelectFile(prevFile.id)}
            aria-label={t('preview.previous')}
            className="absolute start-3 top-1/2 z-10 -translate-y-1/2 rounded-full border border-white/10 bg-black/60 p-2.5 text-white backdrop-blur-md transition-colors hover:bg-white/20"
          >
            <ChevronLeft className="h-5 w-5 rtl:rotate-180" />
          </button>
        )}

        {nextFile && (
          <button
            type="button"
            onClick={() => onSelectFile(nextFile.id)}
            aria-label={t('preview.next')}
            className="absolute end-3 top-1/2 z-10 -translate-y-1/2 rounded-full border border-white/10 bg-black/60 p-2.5 text-white backdrop-blur-md transition-colors hover:bg-white/20"
          >
            <ChevronRight className="h-5 w-5 rtl:rotate-180" />
          </button>
        )}

        {isLockedEncrypted ? (
          <div className="flex max-w-sm flex-col items-center rounded-2xl border border-emerald-500/30 bg-zinc-900/90 p-7 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
              <Lock className="h-6 w-6" />
            </div>
            <h4 className="text-sm font-semibold">{t('preview.encryptedLockTitle')}</h4>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              {t('preview.encryptedLockDesc')}
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                openSettings('security');
              }}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-medium text-white"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>{t('topbar.settings')}</span>
            </button>
          </div>
        ) : category === 'image' ? (
          <ImagePreview file={file} />
        ) : category === 'video' ? (
          <VideoPlayer file={file} kind="video" />
        ) : category === 'audio' ? (
          <VideoPlayer file={file} kind="audio" />
        ) : category === 'pdf' ? (
          <CodePdfViewer file={file} mode="pdf" />
        ) : category === 'code' ? (
          <CodePdfViewer file={file} mode="code" />
        ) : (
          <div className="flex max-w-sm flex-col items-center rounded-2xl border border-white/10 bg-zinc-900/90 p-7 text-center">
            <p className="text-sm font-medium text-zinc-200">{file.name}</p>
            <p className="mt-2 text-xs text-zinc-400">{t('preview.unsupported')}</p>
            <button
              type="button"
              onClick={() => void enqueueFileDownload(file)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-medium text-white"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('preview.download')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
