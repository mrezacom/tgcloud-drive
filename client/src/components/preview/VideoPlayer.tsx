import { useEffect, useState } from 'react';
import { Loader2, Radio } from 'lucide-react';
import { ensureStreamServiceWorker, isStreamServiceWorkerReady } from '../../core/sw/streamBridge';
import { fetchFilePreviewBlob } from '../../core/telegram/downloader';
import { useI18n } from '../../i18n';
import type { FileNode } from '../../types/drive';

interface VideoPlayerProps {
  file: FileNode;
  kind: 'video' | 'audio';
}

export function VideoPlayer({ file, kind }: VideoPlayerProps) {
  const { t } = useI18n();
  const [mediaSrc, setMediaSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdBlobUrl: string | null = null;
    setLoading(true);
    setErrorMsg(null);
    setMediaSrc(null);

    const prepare = async () => {
      try {
        await ensureStreamServiceWorker();
        const swOk = await isStreamServiceWorkerReady();

        if (!active) return;

        if (swOk) {
          setIsStreaming(true);
          setMediaSrc(`/sw-stream/${encodeURIComponent(file.id)}`);
          setLoading(false);
          return;
        }

        // Fallback if Service Worker isn't active (e.g. non-secure HTTP LAN access)
        if (file.size <= 64 * 1024 * 1024) {
          const blob = await fetchFilePreviewBlob(file);
          if (!active) return;
          createdBlobUrl = URL.createObjectURL(blob);
          setIsStreaming(false);
          setMediaSrc(createdBlobUrl);
          setLoading(false);
        } else {
          setErrorMsg(
            'Range streaming requires HTTPS or localhost so the Service Worker can intercept media chunks.'
          );
          setLoading(false);
        }
      } catch (err) {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : 'Failed preparing stream');
        setLoading(false);
      }
    };

    void prepare();

    return () => {
      active = false;
      if (createdBlobUrl) {
        URL.revokeObjectURL(createdBlobUrl);
      }
    };
  }, [file]);

  if (loading) {
    return (
      <div className="flex flex-col items-center gap-3 text-zinc-300">
        <Loader2 className="h-8 w-8 animate-spin text-transfer" />
        <span className="text-xs">{t('preview.loading')}</span>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="max-w-md rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-center text-xs text-rose-300">
        {errorMsg}
      </div>
    );
  }

  return (
    <div className="flex w-full max-w-5xl flex-col items-center gap-3">
      {isStreaming && (
        <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-medium text-emerald-300">
          <Radio className="h-3.5 w-3.5 animate-pulse" />
          <span>{t('preview.streamingRange')}</span>
        </div>
      )}

      {kind === 'video' && mediaSrc ? (
        <video
          key={mediaSrc}
          src={mediaSrc}
          controls
          autoPlay
          playsInline
          className="max-h-[75vh] w-full rounded-2xl bg-black shadow-2xl outline-none"
          onError={() =>
            setErrorMsg('Browser could not decode this video format or stream.')
          }
        />
      ) : mediaSrc ? (
        <div className="w-full max-w-xl rounded-2xl border border-subtle bg-surface/90 p-6 shadow-2xl">
          <p className="mb-4 truncate text-center text-sm font-medium text-ink">
            {file.name}
          </p>
          <audio
            key={mediaSrc}
            src={mediaSrc}
            controls
            autoPlay
            className="w-full"
          />
        </div>
      ) : null}
    </div>
  );
}
