import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadEnvFiles(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '..', '.env'),
    path.resolve(__dirname, '..', '..', '.env'),
    path.resolve(__dirname, '..', '..', '..', '.env'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      dotenv.config({ path: candidate, override: false });
    }
  }
}

loadEnvFiles();

function parseBoolean(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined || value.trim() === '') {
    return defaultValue;
  }
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  throw new Error(`Invalid boolean environment value: "${value}"`);
}

function parsePort(value: string | undefined, defaultPort: number, name: string): number {
  if (value === undefined || value.trim() === '') {
    return defaultPort;
  }
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid ${name} port value: "${value}". Must be between 1 and 65535.`);
  }
  return parsed;
}

function parseOptionalApiId(value: string | undefined): number | null {
  if (value === undefined || value.trim() === '') {
    return null;
  }
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid TG_API_ID: "${value}". Must be a positive integer.`);
  }
  return parsed;
}

function parseOptionalString(value: string | undefined): string | null {
  if (value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function resolveClientDistDir(): string {
  const candidates = [
    path.resolve(__dirname, '..', '..', 'client', 'dist'),
    path.resolve(process.cwd(), 'client', 'dist'),
    path.resolve(process.cwd(), '..', 'client', 'dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) {
      return dir;
    }
  }
  return candidates[0]!;
}

function parseOriginAllowlist(value: string | undefined): string[] {
  if (!value || !value.trim()) return [];
  return value
    .split(',')
    .map((s) => s.trim().toLowerCase().replace(/\/+$/, ''))
    .filter(Boolean);
}

function parseBotUsername(value: string | undefined): string | null {
  const raw = parseOptionalString(value);
  if (!raw) return null;
  return raw.replace(/^@+/, '');
}

export interface ServerEnv {
  port: number;
  tgApiId: number | null;
  tgApiHash: string | null;
  socks5Enabled: boolean;
  socks5Host: string;
  socks5Port: number;
  socks5User: string | null;
  socks5Pass: string | null;
  wsBridgeAllowedOrigins: string[];
  botUsername: string | null;
  clientDistDir: string;
}

export function loadServerEnv(): ServerEnv {
  const socks5Host = (process.env.SOCKS5_HOST ?? '127.0.0.1').trim() || '127.0.0.1';

  return {
    port: parsePort(process.env.PORT, 3000, 'PORT'),
    tgApiId: parseOptionalApiId(process.env.TG_API_ID),
    tgApiHash: parseOptionalString(process.env.TG_API_HASH),
    socks5Enabled: parseBoolean(process.env.SOCKS5_ENABLED, false),
    socks5Host,
    socks5Port: parsePort(process.env.SOCKS5_PORT, 10808, 'SOCKS5_PORT'),
    socks5User: parseOptionalString(process.env.SOCKS5_USER),
    socks5Pass: parseOptionalString(process.env.SOCKS5_PASS),
    wsBridgeAllowedOrigins: parseOriginAllowlist(process.env.WS_BRIDGE_ALLOWED_ORIGINS),
    botUsername: parseBotUsername(process.env.BOT_USERNAME),
    clientDistDir: resolveClientDistDir(),
  };
}
