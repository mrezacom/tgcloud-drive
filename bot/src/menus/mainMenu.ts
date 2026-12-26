import { InlineKeyboard, type Context } from 'grammy';
import { resolveBrandLogoPath } from '../core/branding.js';
import { getStorageStats, type ManifestStore } from '../core/manifestStore.js';
import type { AdminSessionState } from '../core/sessionState.js';
import type { BotEnv } from '../env.js';
import { escapeHtml, fmt, formatBytes, formatTimestamp, getDict } from '../i18n/index.js';
import { renderPhotoPanel } from './panelHelper.js';

export async function showMainMenu(
  ctx: Context,
  session: AdminSessionState,
  store: ManifestStore,
  env: BotEnv,
  forceNewMessage = false
): Promise<void> {
  const dict = getDict(session.lang);
  const manifest = await store.getManifest();
  const stats = getStorageStats(manifest);
  const lastSynced = store.getLastSyncedAt();

  const text = [
    dict.main.title,
    '',
    fmt(dict.main.vaultLine, { vault: escapeHtml(store.getVaultChannelId()) }),
    fmt(dict.main.statsLine, {
      files: stats.activeFilesCount,
      folders: stats.activeFoldersCount,
      size: formatBytes(stats.totalBytes, session.lang),
    }),
    fmt(dict.main.quickUploadStatus, {
      status: session.quickUploadEnabled ? dict.main.on : dict.main.off,
    }),
    fmt(dict.main.lastSync, {
      time: lastSynced
        ? formatTimestamp(lastSynced, session.lang)
        : dict.main.neverSynced,
    }),
    '',
    dict.main.developedBy,
  ].join('\n');

  const kb = new InlineKeyboard()
    .text(dict.main.btnMyFiles, 'm:files')
    .text(dict.main.btnSearch, 'm:search')
    .row()
    .text(dict.main.btnStarred, 'm:starred')
    .text(dict.main.btnRecent, 'm:recent')
    .row()
    .text(dict.main.btnTrash, 'm:trash')
    .text(dict.main.btnSync, 'm:sync')
    .row()
    .text(dict.main.btnSettings, 'm:settings');

  if (env.webappUrl) {
    kb.row().webApp(dict.main.btnWebApp, env.webappUrl);
  }

  const logoPath = resolveBrandLogoPath();
  await renderPhotoPanel(ctx, session, logoPath, text, kb, forceNewMessage);
}
