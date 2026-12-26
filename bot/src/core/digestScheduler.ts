import { InlineKeyboard, type Api } from 'grammy';
import type { BotEnv } from '../env.js';
import { fmt, formatBytes, getDict, type BotLang } from '../i18n/index.js';
import {
  getStorageStats,
  type DigestSettings,
  type ManifestStore,
  type VaultManifest,
} from './manifestStore.js';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const CHECK_INTERVAL_MS = 60 * 60 * 1000; // Hourly lightweight poll

export function isDigestDue(settings: DigestSettings | undefined, now = Date.now()): boolean {
  if (!settings || !settings.enabled) return false;
  if (!settings.lastSentAt) return true;
  const intervalMs = settings.interval === 'monthly' ? 30 * ONE_DAY_MS : 7 * ONE_DAY_MS;
  return now - settings.lastSentAt >= intervalMs;
}

export function buildDigestReport(
  manifest: VaultManifest,
  lang: BotLang,
  sinceTs: number | null
): { text: string; keyboard: InlineKeyboard } {
  const dict = getDict(lang);
  const stats = getStorageStats(manifest);
  const cutoff = sinceTs ?? Date.now() - 7 * ONE_DAY_MS;
  const newFilesCount = manifest.files.filter(
    (f) => !f.trashed && f.createdAt > cutoff
  ).length;
  const trashedItems = stats.trashedFilesCount + stats.trashedFoldersCount;

  const lines = [
    dict.digest.header,
    '',
    fmt(dict.digest.storageLine, {
      files: stats.activeFilesCount,
      folders: stats.activeFoldersCount,
      size: formatBytes(stats.totalBytes, lang),
    }),
    fmt(dict.digest.newFilesLine, { count: newFilesCount }),
    trashedItems > 0
      ? fmt(dict.digest.trashNotice, {
          count: trashedItems,
          size: formatBytes(stats.trashedBytes, lang),
        })
      : dict.digest.trashClean,
    '',
    dict.main.developedBy,
  ];

  const kb = new InlineKeyboard()
    .text(dict.main.btnMyFiles, 'm:files')
    .text(dict.main.btnTrash, 'm:trash')
    .row()
    .text(dict.explorer.btnHome, 'm:home');

  return { text: lines.join('\n'), keyboard: kb };
}

export async function sendDigestToAdmins(
  api: Api,
  env: BotEnv,
  store: ManifestStore,
  lang: BotLang,
  targetChatId?: number
): Promise<number> {
  const manifest = await store.getManifest(true);
  const { text, keyboard } = buildDigestReport(
    manifest,
    lang,
    manifest.digestSettings?.lastSentAt ?? null
  );

  const recipients = targetChatId ? [targetChatId] : Array.from(env.botAdminIds);
  let sentCount = 0;

  for (const chatId of recipients) {
    try {
      await api.sendMessage(chatId, text, {
        parse_mode: 'HTML',
        reply_markup: keyboard,
      });
      sentCount++;
    } catch (err) {
      console.warn(
        `[tgcloud-bot] Could not deliver digest to admin ${chatId}:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  if (sentCount > 0) {
    await store.setDigestSettings({ lastSentAt: Date.now() });
  }

  return sentCount;
}

export function startDigestScheduler(
  api: Api,
  env: BotEnv,
  store: ManifestStore
): {
  stop: () => void;
  checkAndSendIfDue: () => Promise<boolean>;
} {
  let runningCheck = false;

  const checkAndSendIfDue = async (): Promise<boolean> => {
    if (runningCheck) return false;
    runningCheck = true;
    try {
      const manifest = await store.getManifest();
      if (!isDigestDue(manifest.digestSettings, Date.now())) {
        return false;
      }
      const delivered = await sendDigestToAdmins(api, env, store, env.botDefaultLang);
      return delivered > 0;
    } catch (err) {
      console.warn(
        '[tgcloud-bot] Periodic digest check skipped:',
        err instanceof Error ? err.message : err
      );
      return false;
    } finally {
      runningCheck = false;
    }
  };

  // Run initial check 30s after startup so initial manifest pull completes cleanly
  const initialTimer = setTimeout(() => {
    void checkAndSendIfDue();
  }, 30_000);
  if (typeof initialTimer.unref === 'function') initialTimer.unref();

  const timer = setInterval(() => {
    void checkAndSendIfDue();
  }, CHECK_INTERVAL_MS);
  if (typeof timer.unref === 'function') timer.unref();

  return {
    stop: () => {
      clearTimeout(initialTimer);
      clearInterval(timer);
    },
    checkAndSendIfDue,
  };
}
