import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type Request, type Response } from 'express';
import { SocksClient, type SocksClientOptions } from 'socks';
import { loadServerEnv, type ServerEnv } from './env.js';
import { attachSocksBridge } from './socksBridge.js';

export interface ProxyHealthResponse {
  ok: boolean;
  proxyReachable: boolean;
  telegramReachable: boolean;
  latencyMs: number | null;
  host: string;
  port: number;
  error: string | null;
}

const TELEGRAM_TEST_HOST = 'pluto.web.telegram.org';
const TELEGRAM_TEST_PORT = 443;

function checkTcpConnect(host: string, port: number, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let done = false;

    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      socket.destroy();
      if (err) reject(err);
      else resolve();
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish());
    socket.once('timeout', () => finish(Object.assign(new Error('TCP connection timed out'), { code: 'ETIMEDOUT' })));
    socket.once('error', (err) => finish(err));
  });
}

function checkTlsOverSocket(socket: net.Socket, servername: string, timeoutMs = 5000): Promise<void> {
  return new Promise((resolve, reject) => {
    let done = false;
    const tlsSocket = tls.connect({
      socket,
      servername,
      rejectUnauthorized: true,
    });

    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      tlsSocket.destroy();
      reject(Object.assign(new Error('TLS handshake timed out over SOCKS5 tunnel'), { code: 'ETIMEDOUT' }));
    }, timeoutMs);

    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      tlsSocket.destroy();
      if (err) reject(err);
      else resolve();
    };

    tlsSocket.once('secureConnect', () => finish());
    tlsSocket.once('error', (err) => finish(err));
  });
}

function formatProxyDiagnosticError(err: unknown, host: string, port: number, phase: 'tcp' | 'tunnel'): string {
  const errorObj = err as NodeJS.ErrnoException | undefined;
  const code = errorObj?.code ?? '';
  const msg = errorObj?.message ?? String(err);

  if (code === 'ECONNREFUSED' || msg.includes('ECONNREFUSED')) {
    return (
      `Connection refused at ${host}:${port}. ` +
      `Ensure your SOCKS5 proxy (V2RayN / Nekoray / sing-box / Clash) is running, ` +
      `listening on port ${port}, and has "Allow LAN" enabled.`
    );
  }

  if (code === 'ENOTFOUND' || msg.includes('ENOTFOUND')) {
    return (
      `Could not resolve SOCKS5 host "${host}". ` +
      `Check SOCKS5_HOST in .env (use your proxy service name, host LAN IP, or "127.0.0.1").`
    );
  }

  if (code === 'ETIMEDOUT' || msg.toLowerCase().includes('timed out')) {
    return phase === 'tcp'
      ? `Timed out connecting to SOCKS5 proxy at ${host}:${port}. Check Windows/host firewall rules for port ${port}.`
      : `SOCKS5 proxy at ${host}:${port} is reachable, but connecting to ${TELEGRAM_TEST_HOST}:${TELEGRAM_TEST_PORT} timed out.`;
  }

  if (msg.toLowerCase().includes('authentication') || msg.toLowerCase().includes('auth')) {
    return `SOCKS5 authentication failed for ${host}:${port}. Verify SOCKS5_USER and SOCKS5_PASS in .env.`;
  }

  return phase === 'tcp'
    ? `Unable to reach SOCKS5 proxy at ${host}:${port}: ${msg}`
    : `SOCKS5 tunnel to Telegram (${TELEGRAM_TEST_HOST}:${TELEGRAM_TEST_PORT}) failed: ${msg}`;
}

export async function runProxyHealthCheck(env: ServerEnv): Promise<ProxyHealthResponse> {
  if (!env.socks5Enabled) {
    return {
      ok: false,
      proxyReachable: false,
      telegramReachable: false,
      latencyMs: null,
      host: env.socks5Host,
      port: env.socks5Port,
      error: 'SOCKS5 proxy bridge is disabled on the server (SOCKS5_ENABLED=false).',
    };
  }

  const startedAt = performance.now();

  try {
    await checkTcpConnect(env.socks5Host, env.socks5Port, 4000);
  } catch (err) {
    return {
      ok: false,
      proxyReachable: false,
      telegramReachable: false,
      latencyMs: null,
      host: env.socks5Host,
      port: env.socks5Port,
      error: formatProxyDiagnosticError(err, env.socks5Host, env.socks5Port, 'tcp'),
    };
  }

  try {
    const socksOptions: SocksClientOptions = {
      proxy: {
        host: env.socks5Host,
        port: env.socks5Port,
        type: 5,
        ...(env.socks5User !== null
          ? { userId: env.socks5User, password: env.socks5Pass ?? '' }
          : {}),
      },
      command: 'connect',
      destination: {
        host: TELEGRAM_TEST_HOST,
        port: TELEGRAM_TEST_PORT,
      },
      timeout: 6000,
    };

    const { socket } = await SocksClient.createConnection(socksOptions);
    await checkTlsOverSocket(socket, TELEGRAM_TEST_HOST, 5000);
    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));

    return {
      ok: true,
      proxyReachable: true,
      telegramReachable: true,
      latencyMs,
      host: env.socks5Host,
      port: env.socks5Port,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      proxyReachable: true,
      telegramReachable: false,
      latencyMs: null,
      host: env.socks5Host,
      port: env.socks5Port,
      error: formatProxyDiagnosticError(err, env.socks5Host, env.socks5Port, 'tunnel'),
    };
  }
}

export function createApp(env: ServerEnv) {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors());

  app.use((_req, res, next) => {
    res.setHeader('Service-Worker-Allowed', '/');
    next();
  });

  app.get('/api/config', (_req: Request, res: Response) => {
    const socks5Configured = env.socks5Enabled && Boolean(env.socks5Host) && env.socks5Port > 0;
    res.json({
      defaultApiId: env.tgApiId,
      defaultApiHash: env.tgApiHash,
      socks5Configured,
      defaultBridgeMode: socks5Configured,
      socks5Host: env.socks5Host,
      socks5Port: env.socks5Port,
      botUsername: env.botUsername,
    });
  });

  app.get('/api/health/proxy', async (_req: Request, res: Response) => {
    const health = await runProxyHealthCheck(env);
    res.status(200).json(health);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, status: 'up' });
  });

  const indexHtmlPath = path.join(env.clientDistDir, 'index.html');
  app.use(
    express.static(env.clientDistDir, {
      index: false,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw-stream.js')) {
          res.setHeader('Service-Worker-Allowed', '/');
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    })
  );

  app.get('*', (req: Request, res: Response) => {
    if (req.path.startsWith('/api/') || req.path === '/tg-ws') {
      res.status(404).json({ error: 'Not found' });
      return;
    }

    if (fs.existsSync(indexHtmlPath)) {
      res.setHeader('Service-Worker-Allowed', '/');
      res.sendFile(indexHtmlPath);
      return;
    }

    res.status(503).json({
      error: 'Client bundle not built yet. Run `npm run build -w client` or use Vite dev server.',
    });
  });

  return app;
}

export function startServer() {
  const env = loadServerEnv();
  const app = createApp(env);
  const httpServer = http.createServer(app);
  attachSocksBridge(httpServer, env);

  httpServer.listen(env.port, '0.0.0.0', () => {
    const modeLabel = env.socks5Enabled
      ? `SOCKS5 Bridge -> ${env.socks5Host}:${env.socks5Port}`
      : 'SOCKS5 Bridge disabled';
    console.log(`[tgcloud-server] Listening on http://0.0.0.0:${env.port} (${modeLabel})`);
  });

  return { app, httpServer, env };
}

const isEntrypoint =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  startServer();
}
