import { useEffect, useState } from 'react';
import { Check, Copy, Loader2 } from 'lucide-react';
import { ensureStreamServiceWorker, isStreamServiceWorkerReady } from '../../core/sw/streamBridge';
import { fetchFilePreviewBlob } from '../../core/telegram/downloader';
import { useI18n } from '../../i18n';
import type { FileNode } from '../../types/drive';

interface CodePdfViewerProps {
  file: FileNode;
  mode: 'pdf' | 'code';
}

const MAX_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024; // 2 MB cap for DOM responsiveness

export function CodePdfViewer({ file, mode }: CodePdfViewerProps) {
  const { t } = useI18n();
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setLoading(true);
    setErrorMsg(null);
    setPdfUrl(null);
    setTextContent(null);

    const load = async () => {
      try {
        if (mode === 'pdf') {
          await ensureStreamServiceWorker();
          const swOk = await isStreamServiceWorkerReady();
          if (!active) return;

          if (swOk) {
            setPdfUrl(`/sw-stream/${encodeURIComponent(file.id)}`);
            setLoading(false);
            return;
          }

          const blob = await fetchFilePreviewBlob(file);
          if (!active) return;
          objectUrl = URL.createObjectURL(blob);
          setPdfUrl(objectUrl);
          setLoading(false);
          return;
        }

        // Text / Code / Markdown / JSON
        if (file.size > MAX_TEXT_PREVIEW_BYTES) {
          setErrorMsg(
            `File is larger than 2 MB (${Math.round(file.size / 1024 / 1024)} MB). Download it to view in a local editor.`
          );
          setLoading(false);
          return;
        }

        const blob = await fetchFilePreviewBlob(file);
        if (!active) return;
        let text = await blob.text();
        if (file.name.toLowerCase().endsWith('.json')) {
          try {
            text = JSON.stringify(JSON.parse(text), null, 2);
          } catch {
            // show raw text if invalid JSON
          }
        }
        setTextContent(text);
        setLoading(false);
      } catch (err) {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : 'Failed loading file preview');
        setLoading(false);
      }
    };

    void load();

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file, mode]);

  const handleCopy = async () => {
    if (!textContent) return;
    try {
      await navigator.clipboard.writeText(textContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center gap-3 text-zinc-300">
        <Loader2 className="h-8 w-8 animate-spin text-accent" />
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

  if (mode === 'pdf' && pdfUrl) {
    return (
      <iframe
        src={pdfUrl}
        title={file.name}
        className="h-[80vh] w-full max-w-5xl rounded-2xl border border-subtle bg-white shadow-2xl"
      />
    );
  }

  const lines = (textContent ?? '').split('\n');

  return (
    <div className="flex h-[78vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-subtle bg-surface shadow-2xl">
      <div className="flex items-center justify-between border-b border-subtle bg-card/60 px-4 py-2.5">
        <span className="truncate font-mono text-xs text-muted" dir="ltr">
          {file.name} · {lines.length} lines
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:border-accent/50"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5 text-muted" />
          )}
          <span>{copied ? t('modals.copied') : t('preview.copyText')}</span>
        </button>
      </div>

      <div
        dir="ltr"
        className="flex-1 overflow-auto bg-canvas/90 p-4 font-mono text-xs leading-relaxed text-ink"
      >
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, idx) => (
              <tr key={idx} className="hover:bg-card/40">
                <td className="w-10 select-none pe-4 text-end text-muted/60">
                  {idx + 1}
                </td>
                <td className="whitespace-pre-wrap break-words">{line || ' '}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
