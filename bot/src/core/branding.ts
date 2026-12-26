import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GrammyError, type Bot } from 'grammy';
import type { LanguageCode } from 'grammy/types';
import {
  DEFAULT_BRAND_ABOUT,
  DEFAULT_BRAND_NAME,
  DEFAULT_BRAND_SHORT,
} from '../env.js';
import type { BotLang } from '../i18n/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function resolveBrandLogoPath(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'assets', 'logo.png'),
    path.resolve(process.cwd(), '..', 'assets', 'logo.png'),
    path.resolve(__dirname, '..', '..', '..', 'assets', 'logo.png'),
    path.resolve(__dirname, '..', '..', '..', '..', 'assets', 'logo.png'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export const TELEGRAM_BRAND_LIMITS = {
  name: 64,
  description: 512,
  shortDescription: 120,
} as const;

export interface BrandingOptions {
  name?: string;
  description?: string;
  shortDescription?: string;
  languageCode?: LanguageCode;
}

export interface BrandingResult {
  ok: boolean;
  updated: string[];
  errors: string[];
}

function sanitizeErrorText(raw: string): string {
  // Ensure bot tokens are never leaked if an HTTP client embeds URL details
  return raw.replace(/bot\d{5,}:[A-Za-z0-9_-]{20,}/g, 'bot<redacted>');
}

function formatTelegramError(field: string, err: unknown): string {
  if (err instanceof GrammyError) {
    if (err.error_code === 429) {
      const retryAfter =
        typeof err.parameters?.retry_after === 'number'
          ? err.parameters.retry_after
          : null;
      return retryAfter
        ? `${field}: rate limited by Telegram (429 FloodWait, retry in ${retryAfter}s)`
        : `${field}: rate limited by Telegram (429 FloodWait)`;
    }
    return sanitizeErrorText(`${field}: Telegram error ${err.error_code} (${err.description})`);
  }
  const msg = err instanceof Error ? err.message : String(err);
  return sanitizeErrorText(`${field}: ${msg}`);
}

export function normalizeBrandValue(
  raw: string | undefined,
  fallback: string,
  maxLength: number
): string {
  const trimmed = raw?.trim();
  const value = trimmed && trimmed.length > 0 ? trimmed : fallback;
  const chars = Array.from(value);
  return chars.length > maxLength ? chars.slice(0, maxLength).join('') : value;
}

export function getBotAvatarGuidance(lang: BotLang): string {
  if (lang === 'fa') {
    return (
      '🖼 <b>تصویر پروفایل ربات:</b> API رسمی تلگرام متدی برای تغییر آواتار ربات با توکن ندارد ' +
      '(فقط از طریق <code>@BotFather</code> ممکن است).\n' +
      'برای تنظیم لوگوی رسمی <b>The Cut Cloud</b>:\n' +
      '۱) وارد <code>@BotFather</code> شوید و دستور <code>/setuserpic</code> را بزنید\n' +
      '۲) این ربات را انتخاب کرده و فایل <code>assets/logo.png</code> (۱۰۲۴×۱۰۲۴) را ارسال کنید.'
    );
  }

  return (
    '🖼 <b>Bot Profile Avatar:</b> The Telegram Bot API does not expose a method to set ' +
    'a bot profile photo via token.\n' +
    'To apply the official <b>The Cut Cloud</b> emblem:\n' +
    '1) Open <code>@BotFather</code> and run <code>/setuserpic</code>\n' +
    '2) Select your bot and upload <code>assets/logo.png</code> (1024×1024).'
  );
}

export async function applyBotBranding(
  bot: Pick<Bot, 'api'>,
  options?: BrandingOptions
): Promise<BrandingResult> {
  const name = normalizeBrandValue(
    options?.name,
    DEFAULT_BRAND_NAME,
    TELEGRAM_BRAND_LIMITS.name
  );
  const description = normalizeBrandValue(
    options?.description,
    DEFAULT_BRAND_ABOUT,
    TELEGRAM_BRAND_LIMITS.description
  );
  const shortDescription = normalizeBrandValue(
    options?.shortDescription,
    DEFAULT_BRAND_SHORT,
    TELEGRAM_BRAND_LIMITS.shortDescription
  );

  const langOpt = options?.languageCode ? { language_code: options.languageCode } : undefined;
  const updated: string[] = [];
  const errors: string[] = [];

  try {
    await bot.api.setMyName(name, langOpt);
    updated.push('name');
  } catch (err) {
    errors.push(formatTelegramError('name', err));
  }

  try {
    await bot.api.setMyDescription(description, langOpt);
    updated.push('description');
  } catch (err) {
    errors.push(formatTelegramError('description', err));
  }

  try {
    await bot.api.setMyShortDescription(shortDescription, langOpt);
    updated.push('shortDescription');
  } catch (err) {
    errors.push(formatTelegramError('shortDescription', err));
  }

  return {
    ok: errors.length === 0,
    updated,
    errors,
  };
}
