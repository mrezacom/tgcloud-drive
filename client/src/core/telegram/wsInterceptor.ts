export const TELEGRAM_WS_URL_REGEX = /^wss:\/\/[a-z0-9-]+\.web\.telegram\.org/i;

const NativeWebSocket = typeof globalThis !== 'undefined' ? globalThis.WebSocket : undefined;

let bridgeModeEnabled = false;
let interceptorInstalled = false;

function readInitialBridgeMode(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    const raw = localStorage.getItem('tgcloud_settings');
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { state?: { connectionMode?: string }; connectionMode?: string };
    const mode = parsed?.state?.connectionMode ?? parsed?.connectionMode;
    return mode === 'bridge';
  } catch {
    return false;
  }
}

export function setBridgeMode(enabled: boolean): void {
  bridgeModeEnabled = enabled;
}

export function isBridgeModeEnabled(): boolean {
  return bridgeModeEnabled;
}

export function rewriteTelegramWsUrl(rawUrl: string): string {
  if (!bridgeModeEnabled || typeof window === 'undefined') {
    return rawUrl;
  }
  if (!TELEGRAM_WS_URL_REGEX.test(rawUrl)) {
    return rawUrl;
  }
  const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProtocol}//${window.location.host}/tg-ws?target=${encodeURIComponent(rawUrl)}`;
}

export function installWebSocketInterceptor(): void {
  if (typeof globalThis === 'undefined' || !NativeWebSocket || interceptorInstalled) {
    return;
  }

  class SelectiveTelegramWebSocket extends NativeWebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      const originalUrl = typeof url === 'string' ? url : url.toString();
      const targetUrl = rewriteTelegramWsUrl(originalUrl);
      if (protocols !== undefined) {
        super(targetUrl, protocols);
      } else {
        super(targetUrl);
      }
    }
  }

  Object.defineProperty(SelectiveTelegramWebSocket, 'name', {
    value: 'WebSocket',
  });

  globalThis.WebSocket = SelectiveTelegramWebSocket as unknown as typeof WebSocket;
  if (typeof window !== 'undefined') {
    window.WebSocket = SelectiveTelegramWebSocket as unknown as typeof WebSocket;
  }
  interceptorInstalled = true;
}

export function restoreWebSocketInterceptor(): void {
  if (typeof globalThis === 'undefined' || !NativeWebSocket || !interceptorInstalled) {
    return;
  }
  globalThis.WebSocket = NativeWebSocket;
  if (typeof window !== 'undefined') {
    window.WebSocket = NativeWebSocket;
  }
  interceptorInstalled = false;
}

// Install synchronously at module import time BEFORE GramJS/websocket captures WebSocket
bridgeModeEnabled = readInitialBridgeMode();
installWebSocketInterceptor();
