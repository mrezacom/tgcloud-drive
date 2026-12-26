import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_BRAND_NAME = 'TGCloud Drive';
export const DEFAULT_BRAND_ABOUT =
  'BYO-Account Cloud Drive powered by your own Telegram account. Zero server file custody. Developed by Reza (with AI collaboration).';
export const DEFAULT_BRAND_SHORT =
  'Personal Telegram cloud drive • Developed by Reza (AI-assisted)';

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
  if (value === undefined || value.trim() === '') return defaultValue;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  throw new Error(`Invalid boolean environment value: "${value}"`);
}

function parsePort(value: string | undefined, defaultPort: number, name: string): number {
  if (value === undefined || value.trim() === '') return defaultPort;
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid ${name} port value: "${value}". Must be 1..65535.`);
  }
  return parsed;
}

function parseOptionalString(value: string | undefined): string | null {
  if (value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseBrandString(
  value: string | undefined,
  fallback: string,
  maxLength: number,
  envKey: string
): string {
  const trimmed = value?.trim();
  const resolved = trimmed && trimmed.length > 0 ? trimmed : fallback;
  const chars = Array.from(resolved);
  if (chars.length > maxLength) {
    console.warn(
      `[tgcloud-bot] ${envKey} exceeds Telegram limit (${chars.length} > ${maxLength} chars); truncating safely.`
    );
    return chars.slice(0, maxLength).join('');
  }
  return resolved;
}

function parseAdminIds(value: string | undefined): Set<number> {
  const ids = new Set<number>();
  if (!value || !value.trim()) return ids;
  for (const part of value.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const num = Number(trimmed);
    if (!Number.isSafeInteger(num) || num <= 0) {
      throw new Error(`Invalid BOT_ADMIN_IDS entry: "${trimmed}". Must be positive numeric Telegram user IDs.`);
    }
    ids.add(num);
  }
  return ids;
}

function parseLang(value: string | undefined): 'fa' | 'en' {
  const normalized = (value ?? 'fa').trim().toLowerCase();
  return normalized === 'en' ? 'en' : 'fa';
}

function parseWebappUrl(value: string | undefined): string | null {
  const raw = parseOptionalString(value);
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('WEBAPP_URL must use https:// or http://');
    }
    return parsed.toString();
  } catch {
    throw new Error(`Invalid WEBAPP_URL: "${raw}"`);
  }
}

export interface BotEnv {
  botEnabled: boolean;
  tgBotToken: string | null;
  tgVaultChannelId: string | null;
  botAdminIds: Set<number>;
  botDefaultLang: 'fa' | 'en';
  webappUrl: string | null;
  botAutoBrand: boolean;
  botBrandName: string;
  botBrandAbout: string;
  botBrandShort: string;
  socks5Enabled: boolean;
  socks5Host: string;
  socks5Port: number;
  socks5User: string | null;
  socks5Pass: string | null;
}

export function loadBotEnv(): BotEnv {
  const socks5Host =
    (process.env.SOCKS5_HOST ?? '127.0.0.1').trim() || '127.0.0.1';

  return {
    botEnabled: parseBoolean(process.env.BOT_ENABLED, true),
    tgBotToken: parseOptionalString(process.env.TG_BOT_TOKEN),
    tgVaultChannelId: parseOptionalString(process.env.TG_VAULT_CHANNEL_ID),
    botAdminIds: parseAdminIds(process.env.BOT_ADMIN_IDS),
    botDefaultLang: parseLang(process.env.BOT_DEFAULT_LANG),
    webappUrl: parseWebappUrl(process.env.WEBAPP_URL),
    botAutoBrand: parseBoolean(process.env.BOT_AUTO_BRAND, false),
    botBrandName: parseBrandString(
      process.env.BOT_BRAND_NAME,
      DEFAULT_BRAND_NAME,
      64,
      'BOT_BRAND_NAME'
    ),
    botBrandAbout: parseBrandString(
      process.env.BOT_BRAND_ABOUT,
      DEFAULT_BRAND_ABOUT,
      512,
      'BOT_BRAND_ABOUT'
    ),
    botBrandShort: parseBrandString(
      process.env.BOT_BRAND_SHORT,
      DEFAULT_BRAND_SHORT,
      120,
      'BOT_BRAND_SHORT'
    ),
    socks5Enabled: parseBoolean(process.env.SOCKS5_ENABLED, false),
    socks5Host,
    socks5Port: parsePort(process.env.SOCKS5_PORT, 10808, 'SOCKS5_PORT'),
    socks5User: parseOptionalString(process.env.SOCKS5_USER),
    socks5Pass: parseOptionalString(process.env.SOCKS5_PASS),
  };
}

export function buildSocks5hProxyUrl(env: BotEnv): string {
  const host =
    env.socks5Host.includes(':') && !env.socks5Host.startsWith('[')
      ? `[${env.socks5Host}]`
      : env.socks5Host;

  let auth = '';
  if (env.socks5User !== null) {
    const user = encodeURIComponent(env.socks5User);
    const pass = encodeURIComponent(env.socks5Pass ?? '');
    auth = `${user}:${pass}@`;
  }

  return `socks5h://${auth}${host}:${env.socks5Port}`;
}
