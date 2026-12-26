import { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ChevronLeft,
  ChevronRight,
  ListTree,
  Loader2,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ensureStreamServiceWorker,
  isStreamServiceWorkerReady,
} from '../../core/sw/streamBridge';
import { fetchFilePreviewBlob } from '../../core/telegram/downloader';
import { useI18n } from '../../i18n';
import type { FileNode } from '../../types/drive';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfViewerProps {
  file: FileNode;
}

interface OutlineNode {
  title: string;
  dest: string | Array<unknown> | null;
  items?: OutlineNode[];
}

export function PdfViewer({ file }: PdfViewerProps) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [scale, setScale] = useState(1.25);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [outlineOpen, setOutlineOpen] = useState(false);
  const [outline, setOutline] = useState<OutlineNode[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [matchedPages, setMatchedPages] = useState<number[]>([]);

  useEffect(() => {
    let active = true;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    let loadedDoc: pdfjsLib.PDFDocumentProxy | null = null;

    setLoading(true);
    setErrorMsg(null);
    setPdfDoc(null);
    setPageNum(1);
    setNumPages(0);
    setOutline([]);
    setMatchedPages([]);
    setSearchQuery('');

    const loadPdf = async () => {
      try {
        await ensureStreamServiceWorker();
        const swReady = await isStreamServiceWorkerReady();
        if (!active) return;

        if (!file.isEncrypted && swReady) {
          loadingTask = pdfjsLib.getDocument({
            url: `/sw-stream/${encodeURIComponent(file.id)}`,
            disableAutoFetch: false,
            rangeChunkSize: 512 * 1024,
          });
        } else {
          const blob = await fetchFilePreviewBlob(file);
          if (!active) return;
          const data = new Uint8Array(await blob.arrayBuffer());
          loadingTask = pdfjsLib.getDocument({ data });
        }

        const doc = await loadingTask.promise;
        if (!active) {
          await doc.cleanup();
          await loadingTask.destroy();
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setLoading(false);

        try {
          const rawOutline = await doc.getOutline();
          if (active && Array.isArray(rawOutline)) {
            setOutline(rawOutline as unknown as OutlineNode[]);
          }
        } catch {
          // ignore if outline unavailable
        }
      } catch (err) {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : 'Failed loading PDF');
        setLoading(false);
      }
    };

    void loadPdf();

    return () => {
      active = false;
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // ignore
      }
      if (loadingTask) {
        void loadingTask.destroy();
      }
      if (loadedDoc) {
        void loadedDoc.cleanup();
      }
    };
  }, [file]);

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let active = true;

    const renderPage = async () => {
      try {
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
        }
        const page = await pdfDoc.getPage(pageNum);
        if (!active || !canvasRef.current) return;

        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const task = page.render({
          canvasContext: ctx,
          canvas,
          viewport,
        });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err) {
        if (
          err &&
          typeof err === 'object' &&
          'name' in err &&
          (err as { name: string }).name === 'RenderingCancelledException'
        ) {
          return;
        }
      }
    };

    void renderPage();

    return () => {
      active = false;
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // ignore
      }
    };
  }, [pdfDoc, pageNum, scale]);

  const handleSearch = useCallback(async () => {
    if (!pdfDoc) return;
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      setMatchedPages([]);
      return;
    }

    setSearching(true);
    try {
      const hits: number[] = [];
      for (let i = 1; i <= pdfDoc.numPages; i++) {
        const page = await pdfDoc.getPage(i);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .toLowerCase();
        if (text.includes(q)) {
          hits.push(i);
        }
      }
      setMatchedPages(hits);
      if (hits[0]) {
        setPageNum(hits[0]);
      }
    } finally {
      setSearching(false);
    }
  }, [pdfDoc, searchQuery]);

  const handleJumpOutline = async (dest: string | Array<unknown> | null) => {
    if (!pdfDoc || !dest) return;
    try {
      const resolvedDest =
        typeof dest === 'string' ? await pdfDoc.getDestination(dest) : dest;
      if (Array.isArray(resolvedDest) && resolvedDest[0]) {
        const pageIndex = await pdfDoc.getPageIndex(
          resolvedDest[0] as Parameters<typeof pdfDoc.getPageIndex>[0]
        );
        setPageNum(pageIndex + 1);
      }
    } catch {
      // ignore unsupported outline destinations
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

  return (
    <div className="flex h-[80vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 shadow-2xl">
      {/* PDF Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-zinc-950/80 px-4 py-2.5 text-xs text-zinc-200">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOutlineOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 transition-colors ${
              outlineOpen
                ? 'border-accent bg-accent/20 text-white'
                : 'border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10'
            }`}
          >
            <ListTree className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('preview.pdfOutline')}</span>
          </button>

          <div className="mx-1 h-4 w-px bg-white/10" />

          <button
            type="button"
            disabled={pageNum <= 1}
            onClick={() => setPageNum((p) => Math.max(1, p - 1))}
            className="rounded-lg p-1.5 hover:bg-white/10 disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
          </button>
          <span className="min-w-20 text-center font-mono text-[11px] tabular-nums">
            {t('preview.pdfPage', { page: pageNum, total: numPages })}
          </span>
          <button
            type="button"
            disabled={pageNum >= numPages}
            onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
            className="rounded-lg p-1.5 hover:bg-white/10 disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4 rtl:rotate-180" />
          </button>
        </div>

        {/* Search input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSearch();
          }}
          className="flex items-center gap-1.5"
        >
          <div className="relative">
            <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('preview.pdfSearchPlaceholder')}
              className="w-36 rounded-lg border border-white/10 bg-zinc-900 py-1 ps-8 pe-2 text-xs text-white outline-none focus:border-accent sm:w-48"
            />
          </div>
          {searching && <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />}
          {matchedPages.length > 0 && (
            <div className="flex items-center gap-1">
              <span className="text-[11px] text-emerald-400">
                {t('preview.pdfMatches', { count: matchedPages.length })}
              </span>
              {matchedPages.slice(0, 5).map((pg) => (
                <button
                  key={pg}
                  type="button"
                  onClick={() => setPageNum(pg)}
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                    pg === pageNum
                      ? 'bg-accent text-white'
                      : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                  }`}
                >
                  {pg}
                </button>
              ))}
            </div>
          )}
        </form>

        {/* Zoom Controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.6, Number((s - 0.2).toFixed(2))))}
            title={t('preview.zoomOut')}
            className="rounded-lg p-1.5 hover:bg-white/10"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="min-w-11 text-center font-mono text-[11px] tabular-nums">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(2.6, Number((s + 0.2).toFixed(2))))}
            title={t('preview.zoomIn')}
            className="rounded-lg p-1.5 hover:bg-white/10"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Content + Optional Outline Sidebar */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {outlineOpen && (
          <aside className="w-60 shrink-0 overflow-y-auto border-e border-white/10 bg-zinc-950/70 p-3 text-xs">
            {outline.length === 0 ? (
              <p className="py-4 text-center text-zinc-500">
                {t('preview.pdfNoOutline')}
              </p>
            ) : (
              <div className="space-y-1">
                {outline.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void handleJumpOutline(item.dest)}
                    className="block w-full truncate rounded-lg px-2.5 py-1.5 text-start text-zinc-300 hover:bg-white/10 hover:text-white"
                  >
                    {item.title}
                  </button>
                ))}
              </div>
            )}
          </aside>
        )}

        <div className="flex-1 overflow-auto bg-zinc-800/70 p-4 text-center">
          <canvas
            ref={canvasRef}
            className="mx-auto rounded-lg bg-white shadow-2xl"
          />
        </div>
      </div>
    </div>
  );
}
