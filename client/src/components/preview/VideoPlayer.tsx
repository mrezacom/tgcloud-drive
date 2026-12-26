import { useEffect, useRef, useState } from 'react';
import { Gauge, Loader2, Radio } from 'lucide-react';
import {
  ensureStreamServiceWorker,
  isStreamServiceWorkerReady,
} from '../../core/sw/streamBridge';
import { fetchFilePreviewBlob } from '../../core/telegram/downloader';
import { useI18n } from '../../i18n';
import type { FileNode } from '../../types/drive';
import { formatDuration } from '../../utils/format';

interface VideoPlayerProps {
  file: FileNode;
  kind: 'video' | 'audio';
}

const PLAYBACK_STORAGE_KEY = 'tgcloud_playback_pos';
const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];

function readSavedPosition(fileId: string): number {
  try {
    const raw = localStorage.getItem(PLAYBACK_STORAGE_KEY);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, number>;
    const val = map[fileId];
    return typeof val === 'number' && Number.isFinite(val) && val > 5 ? val : 0;
  } catch {
    return 0;
  }
}

function writeSavedPosition(fileId: string, seconds: number): void {
  try {
    const raw = localStorage.getItem(PLAYBACK_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    if (seconds <= 3) {
      delete map[fileId];
    } else {
      map[fileId] = Math.floor(seconds);
    }
    const keys = Object.keys(map);
    if (keys.length > 200) {
      delete map[keys[0]!];
    }
    localStorage.setItem(PLAYBACK_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function VideoPlayer({ file, kind }: VideoPlayerProps) {
  const { t } = useI18n();
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const lastSaveRef = useRef<number>(0);

  const [mediaSrc, setMediaSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [resumedSec, setResumedSec] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    let createdBlobUrl: string | null = null;
    setLoading(true);
    setErrorMsg(null);
    setMediaSrc(null);
    setResumedSec(null);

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

  useEffect(() => {
    if (mediaRef.current) {
      mediaRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, mediaSrc]);

  const handleLoadedMetadata = () => {
    const el = mediaRef.current;
    if (!el) return;
    el.playbackRate = playbackRate;
    const saved = readSavedPosition(file.id);
    if (saved > 5 && (!Number.isFinite(el.duration) || saved < el.duration - 5)) {
      el.currentTime = saved;
      setResumedSec(saved);
    }
  };

  const handleTimeUpdate = () => {
    const el = mediaRef.current;
    if (!el) return;
    const now = Date.now();
    if (now - lastSaveRef.current >= 2000) {
      lastSaveRef.current = now;
      if (Number.isFinite(el.duration) && el.currentTime >= el.duration - 4) {
        writeSavedPosition(file.id, 0);
      } else {
        writeSavedPosition(file.id, el.currentTime);
      }
    }
  };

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
      {/* Status & Playback Speed Bar */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {isStreaming && (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-medium text-emerald-300">
            <Radio className="h-3.5 w-3.5 animate-pulse" />
            <span>{t('preview.streamingRange')}</span>
          </div>
        )}

        {resumedSec !== null && (
          <div className="inline-flex items-center rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 font-mono text-[11px] text-sky-300">
            {t('preview.resumedFrom', { time: formatDuration(resumedSec) })}
          </div>
        )}

        <div className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-zinc-900/90 px-2.5 py-1 text-[11px] text-zinc-300">
          <Gauge className="h-3.5 w-3.5 text-accent" />
          <span className="me-1 text-zinc-400">{t('preview.speed')}:</span>
          {PLAYBACK_RATES.map((rate) => (
            <button
              key={rate}
              type="button"
              onClick={() => setPlaybackRate(rate)}
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] transition-colors ${
                playbackRate === rate
                  ? 'bg-accent text-white'
                  : 'text-zinc-300 hover:bg-white/10'
              }`}
            >
              {rate}×
            </button>
          ))}
        </div>
      </div>

      {kind === 'video' && mediaSrc ? (
        <video
          ref={(el) => {
            mediaRef.current = el;
          }}
          key={mediaSrc}
          src={mediaSrc}
          controls
          autoPlay
          playsInline
          onLoadedMetadata={handleLoadedMetadata}
          onTimeUpdate={handleTimeUpdate}
          onEnded={() => writeSavedPosition(file.id, 0)}
          className="max-h-[73vh] w-full rounded-2xl bg-black shadow-2xl outline-none"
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
            ref={(el) => {
              mediaRef.current = el;
            }}
            key={mediaSrc}
            src={mediaSrc}
            controls
            autoPlay
            onLoadedMetadata={handleLoadedMetadata}
            onTimeUpdate={handleTimeUpdate}
            onEnded={() => writeSavedPosition(file.id, 0)}
            className="w-full"
          />
        </div>
      ) : null}
    </div>
  );
}
