export interface StreamOpenContext {
  mode: 'stream' | 'download';
  id: string;
  rangeHeader: string | null;
  search: string;
  signal: AbortSignal;
}

export interface StreamChunkSource {
  status: number;
  statusText?: string;
  headers: Record<string, string>;
  empty?: boolean;
  nextChunk: () => Promise<Uint8Array | null>;
  onCancel?: () => void;
}

export type StreamRequestHandler = (
  ctx: StreamOpenContext
) => Promise<StreamChunkSource>;

interface BridgeRequestMessage {
  type: 'TGCLOUD_STREAM_OPEN';
  mode: 'stream' | 'download';
  id: string;
  rangeHeader: string | null;
  search: string;
}

let registeredHandler: StreamRequestHandler | null = null;
let listenerAttached = false;
let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function setStreamRequestHandler(handler: StreamRequestHandler): void {
  registeredHandler = handler;
}

export async function ensureStreamServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  attachServiceWorkerBridgeListener();

  if (!registrationPromise) {
    registrationPromise = navigator.serviceWorker
      .register('/sw-stream.js', { scope: '/' })
      .then(async (reg) => {
        await navigator.serviceWorker.ready;
        return reg;
      })
      .catch((err) => {
        console.warn('[tgcloud] Service Worker registration failed:', err);
        registrationPromise = null;
        return null;
      });
  }

  return registrationPromise;
}

export async function isStreamServiceWorkerReady(): Promise<boolean> {
  const reg = await ensureStreamServiceWorker();
  if (!reg) return false;
  try {
    const res = await fetch('/sw-ping', { cache: 'no-store' });
    return res.ok;
  } catch {
    return false;
  }
}

export function attachServiceWorkerBridgeListener(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || listenerAttached) {
    return;
  }
  listenerAttached = true;

  navigator.serviceWorker.addEventListener('message', async (event: MessageEvent) => {
    const data = event.data as BridgeRequestMessage | undefined;
    if (!data || data.type !== 'TGCLOUD_STREAM_OPEN') return;

    const port = event.ports[0];
    if (!port) return;

    if (!registeredHandler) {
      port.postMessage({
        type: 'META',
        ok: false,
        status: 503,
        message: 'Stream handler not initialized yet.',
      });
      port.close();
      return;
    }

    const abortController = new AbortController();
    let source: StreamChunkSource | null = null;
    let finished = false;

    const cleanup = () => {
      if (finished) return;
      finished = true;
      abortController.abort();
      try {
        source?.onCancel?.();
      } catch {
        // ignore
      }
      try {
        port.close();
      } catch {
        // ignore
      }
    };

    try {
      source = await registeredHandler({
        mode: data.mode,
        id: data.id,
        rangeHeader: data.rangeHeader,
        search: data.search,
        signal: abortController.signal,
      });

      port.onmessage = async (portEvent: MessageEvent) => {
        const cmd = portEvent.data as { type?: string } | undefined;
        if (!cmd) return;

        if (cmd.type === 'CANCEL') {
          cleanup();
          return;
        }

        if (cmd.type === 'PULL' && source && !finished) {
          try {
            const chunk = await source.nextChunk();
            if (finished) return;
            if (!chunk || chunk.byteLength === 0) {
              port.postMessage({ type: 'END' });
              cleanup();
              return;
            }
            const buffer =
              chunk.byteOffset === 0 && chunk.byteLength === chunk.buffer.byteLength
                ? (chunk.buffer as ArrayBuffer)
                : chunk.slice().buffer;
            port.postMessage({ type: 'CHUNK', buffer }, [buffer]);
          } catch (err) {
            if (!finished) {
              port.postMessage({
                type: 'ERROR',
                message: err instanceof Error ? err.message : 'Failed reading chunk from Telegram',
              });
              cleanup();
            }
          }
        }
      };

      port.postMessage({
        type: 'META',
        ok: true,
        status: source.status,
        statusText: source.statusText,
        headers: source.headers,
        empty: source.empty ?? false,
      });

      if (source.empty) {
        cleanup();
      }
    } catch (err) {
      const status = (err as { status?: number })?.status ?? 500;
      const headers = (err as { headers?: Record<string, string> })?.headers;
      port.postMessage({
        type: 'META',
        ok: false,
        status,
        headers,
        message: err instanceof Error ? err.message : 'Failed to open stream',
      });
      cleanup();
    }
  });
}

export interface ParsedByteRange {
  start: number;
  end: number;
  isRangeRequest: boolean;
}

export function parseHttpRangeHeader(
  rangeHeader: string | null,
  totalSize: number
): ParsedByteRange | { unsatisfiable: true } {
  if (!rangeHeader || !rangeHeader.trim()) {
    return {
      start: 0,
      end: Math.max(0, totalSize - 1),
      isRangeRequest: false,
    };
  }

  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) {
    return {
      start: 0,
      end: Math.max(0, totalSize - 1),
      isRangeRequest: false,
    };
  }

  if (totalSize === 0) {
    return { unsatisfiable: true };
  }

  const startStr = match[1] ?? '';
  const endStr = match[2] ?? '';

  let start: number;
  let end: number;

  if (startStr === '' && endStr !== '') {
    // Suffix byte range: bytes=-500
    const suffixLength = Number.parseInt(endStr, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
      return { unsatisfiable: true };
    }
    start = Math.max(0, totalSize - suffixLength);
    end = totalSize - 1;
  } else if (startStr !== '' && endStr === '') {
    start = Number.parseInt(startStr, 10);
    end = totalSize - 1;
  } else if (startStr !== '' && endStr !== '') {
    start = Number.parseInt(startStr, 10);
    end = Math.min(Number.parseInt(endStr, 10), totalSize - 1);
  } else {
    return { unsatisfiable: true };
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || start > end) {
    return { unsatisfiable: true };
  }

  return { start, end, isRangeRequest: true };
}
