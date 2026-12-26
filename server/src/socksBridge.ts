import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import type { ServerEnv } from './env.js';

export const TELEGRAM_WS_ALLOWLIST =
  /^wss:\/\/[a-z0-9-]+\.web\.telegram\.org(:443)?\/apiws(_test)?$/i;

const HIGH_WATER_MARK_BYTES = 1024 * 1024; // 1 MiB
const LOW_WATER_MARK_BYTES = 256 * 1024;   // 256 KiB
const KEEPALIVE_INTERVAL_MS = 25_000;
const UPSTREAM_HANDSHAKE_TIMEOUT_MS = 15_000;

export type TargetValidationResult =
  | { valid: true; url: string }
  | { valid: false; reason: string };

export function validateTelegramWsTarget(rawTarget: string | null): TargetValidationResult {
  if (!rawTarget || !rawTarget.trim()) {
    return { valid: false, reason: 'Missing target query parameter.' };
  }

  const trimmed = rawTarget.trim();
  if (!TELEGRAM_WS_ALLOWLIST.test(trimmed)) {
    return {
      valid: false,
      reason: 'Target URL is not on the Telegram WebSocket allowlist (*.web.telegram.org/apiws).',
    };
  }

  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== 'wss:' ||
      parsed.username !== '' ||
      parsed.password !== '' ||
      parsed.search !== '' ||
      parsed.hash !== '' ||
      !parsed.hostname.toLowerCase().endsWith('.web.telegram.org')
    ) {
      return { valid: false, reason: 'Malformed or disallowed target URL.' };
    }
    return { valid: true, url: trimmed };
  } catch {
    return { valid: false, reason: 'Target URL could not be parsed.' };
  }
}

export function buildSocks5hProxyUrl(env: ServerEnv): string {
  const host = env.socks5Host.includes(':') && !env.socks5Host.startsWith('[')
    ? `[${env.socks5Host}]`
    : env.socks5Host;

  let auth = '';
  if (env.socks5User !== null) {
    const user = encodeURIComponent(env.socks5User);
    const pass = encodeURIComponent(env.socks5Pass ?? '');
    auth = `${user}:${pass}@`;
  }

  // socks5h:// forces remote DNS resolution through the SOCKS5 proxy
  return `socks5h://${auth}${host}:${env.socks5Port}`;
}

function rejectUpgrade(socket: Duplex, statusCode: number, statusText: string, message: string): void {
  if (socket.destroyed) return;
  socket.write(
    `HTTP/1.1 ${statusCode} ${statusText}\r\n` +
      `Content-Type: text/plain; charset=utf-8\r\n` +
      `Connection: close\r\n\r\n` +
      `${message}`
  );
  socket.destroy();
}

function safeClose(ws: WebSocket, code?: number, reason?: Buffer): void {
  if (ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
    return;
  }
  const isValidCode =
    typeof code === 'number' &&
    (code === 1000 || (code >= 3000 && code <= 4999));

  try {
    if (isValidCode) {
      ws.close(code, reason?.toString('utf8').slice(0, 120));
    } else {
      ws.close();
    }
  } catch {
    ws.terminate();
  }
}

function getUnderlyingSocket(ws: WebSocket): Duplex | undefined {
  return (ws as unknown as { _socket?: Duplex })._socket;
}

function forwardFrame(source: WebSocket, dest: WebSocket, data: RawData, isBinary: boolean): void {
  if (dest.readyState !== WebSocket.OPEN) {
    return;
  }

  const shouldPause = dest.bufferedAmount > HIGH_WATER_MARK_BYTES;
  const sourceSocket = getUnderlyingSocket(source);
  if (shouldPause && sourceSocket && !sourceSocket.isPaused()) {
    sourceSocket.pause();
  }

  dest.send(data, { binary: isBinary }, (err) => {
    if (err) {
      safeClose(source, 1011);
      dest.terminate();
      return;
    }
    if (sourceSocket && sourceSocket.isPaused() && dest.bufferedAmount <= LOW_WATER_MARK_BYTES) {
      sourceSocket.resume();
    }
  });
}

function bridgeWebSockets(clientWs: WebSocket, upstreamWs: WebSocket): void {
  let clientAlive = true;
  let upstreamAlive = true;
  let cleanedUp = false;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    clearInterval(keepaliveTimer);
  };

  const keepaliveTimer = setInterval(() => {
    if (!clientAlive || !upstreamAlive) {
      cleanup();
      clientWs.terminate();
      upstreamWs.terminate();
      return;
    }

    clientAlive = false;
    upstreamAlive = false;

    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.ping();
    }
    if (upstreamWs.readyState === WebSocket.OPEN) {
      upstreamWs.ping();
    }
  }, KEEPALIVE_INTERVAL_MS);

  clientWs.on('pong', () => {
    clientAlive = true;
  });

  upstreamWs.on('pong', () => {
    upstreamAlive = true;
  });

  clientWs.on('message', (data, isBinary) => {
    forwardFrame(clientWs, upstreamWs, data, isBinary);
  });

  upstreamWs.on('message', (data, isBinary) => {
    forwardFrame(upstreamWs, clientWs, data, isBinary);
  });

  clientWs.on('close', (code, reason) => {
    cleanup();
    safeClose(upstreamWs, code, reason);
  });

  upstreamWs.on('close', (code, reason) => {
    cleanup();
    safeClose(clientWs, code, reason);
  });

  clientWs.on('error', () => {
    cleanup();
    upstreamWs.terminate();
  });

  upstreamWs.on('error', () => {
    cleanup();
    clientWs.terminate();
  });
}

export function attachSocksBridge(httpServer: http.Server, env: ServerEnv): WebSocketServer {
  const wss = new WebSocketServer({
    noServer: true,
    handleProtocols: (protocols) => {
      if (protocols.has('binary')) return 'binary';
      const first = protocols.values().next();
      return first.done ? false : first.value;
    },
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const parsedReqUrl = new URL(req.url ?? '/', 'http://localhost');
    if (parsedReqUrl.pathname !== '/tg-ws') {
      rejectUpgrade(socket, 404, 'Not Found', 'Unknown WebSocket endpoint.');
      return;
    }

    if (env.wsBridgeAllowedOrigins.length > 0) {
      const reqOrigin = (req.headers.origin ?? '').trim().toLowerCase().replace(/\/+$/, '');
      if (!reqOrigin || !env.wsBridgeAllowedOrigins.includes(reqOrigin)) {
        rejectUpgrade(
          socket,
          403,
          'Forbidden',
          'Origin is not permitted by WS_BRIDGE_ALLOWED_ORIGINS.'
        );
        return;
      }
    }

    const targetParam = parsedReqUrl.searchParams.get('target');
    const validation = validateTelegramWsTarget(targetParam);
    if (!validation.valid) {
      rejectUpgrade(socket, 403, 'Forbidden', validation.reason);
      return;
    }

    if (!env.socks5Enabled) {
      rejectUpgrade(
        socket,
        503,
        'Service Unavailable',
        'SOCKS5 Bridge Mode is disabled (SOCKS5_ENABLED=false).'
      );
      return;
    }

    const protocolHeader = req.headers['sec-websocket-protocol'];
    const protocols = typeof protocolHeader === 'string'
      ? protocolHeader
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean)
      : [];

    const agent = new SocksProxyAgent(buildSocks5hProxyUrl(env));
    const upstreamWs = new WebSocket(validation.url, protocols, {
      agent,
      handshakeTimeout: UPSTREAM_HANDSHAKE_TIMEOUT_MS,
    });

    let settled = false;

    const onClientAbort = () => {
      if (!settled) {
        settled = true;
        upstreamWs.terminate();
      }
    };

    socket.once('close', onClientAbort);
    socket.once('error', onClientAbort);

    upstreamWs.once('open', () => {
      if (settled || socket.destroyed) {
        upstreamWs.terminate();
        return;
      }
      settled = true;
      socket.removeListener('close', onClientAbort);
      socket.removeListener('error', onClientAbort);

      wss.handleUpgrade(req, socket, head, (clientWs) => {
        bridgeWebSockets(clientWs, upstreamWs);
      });
    });

    upstreamWs.once('error', (err) => {
      if (settled) return;
      settled = true;
      socket.removeListener('close', onClientAbort);
      socket.removeListener('error', onClientAbort);
      rejectUpgrade(
        socket,
        502,
        'Bad Gateway',
        `SOCKS5 upstream handshake failed: ${err.message}`
      );
    });

    upstreamWs.once('unexpected-response', (_req, res) => {
      if (settled) return;
      settled = true;
      socket.removeListener('close', onClientAbort);
      socket.removeListener('error', onClientAbort);
      res.resume();
      rejectUpgrade(
        socket,
        502,
        'Bad Gateway',
        `Upstream Telegram WebSocket rejected upgrade with HTTP ${res.statusCode ?? 502}.`
      );
    });
  });

  return wss;
}
