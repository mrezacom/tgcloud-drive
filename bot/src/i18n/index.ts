import { en, type BotDictionary } from './en.js';
import { fa } from './fa.js';

export type BotLang = 'fa' | 'en';

export function getDict(lang: BotLang): BotDictionary {
  return lang === 'en' ? en : fa;
}

export function fmt(
  template: string,
  params: Record<string, string | number>
): string {
  let out = template;
  for (const [k, v] of Object.entries(params)) {
    out = out.replaceAll(`{{${k}}}`, String(v));
  }
  return out;
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatBytes(bytes: number, lang: BotLang): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return lang === 'fa' ? '0 بایت' : '0 B';
  }
  const units =
    lang === 'fa'
      ? ['بایت', 'KB', 'MB', 'GB', 'TB']
      : ['B', 'KB', 'MB', 'GB', 'TB'];
  const k = 1024;
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  const val = bytes / Math.pow(k, i);
  const num = i === 0 ? Math.round(val).toString() : val.toFixed(val >= 100 ? 0 : val >= 10 ? 1 : 2);
  return `${num} ${units[i]}`;
}

export function formatTimestamp(ts: number, lang: BotLang): string {
  if (!ts) return '—';
  try {
    return new Intl.DateTimeFormat(lang === 'fa' ? 'fa-IR' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toISOString();
  }
}
