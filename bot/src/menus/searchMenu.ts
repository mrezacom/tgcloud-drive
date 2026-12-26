import { InlineKeyboard, type Context } from 'grammy';
import type { ManifestStore } from '../core/manifestStore.js';
import type { AdminSessionState } from '../core/sessionState.js';
import { escapeHtml, fmt, formatBytes, getDict } from '../i18n/index.js';
import { getSmartFileIcon, renderPanel } from './panelHelper.js';

export async function promptSearchMenu(
  ctx: Context,
  session: AdminSessionState
): Promise<void> {
  const dict = getDict(session.lang);
  session.pendingAction = {
    type: 'search',
    panelMessageId: ctx.callbackQuery?.message?.message_id ?? session.panelMessageId ?? undefined,
  };

  const kb = new InlineKeyboard()
    .text(dict.prompts.btnCancelInput, 'in:cancel')
    .text(dict.explorer.btnHome, 'm:home');

  await renderPanel(ctx, session, dict.search.prompt, kb);
}

export async function showSearchResults(
  ctx: Context,
  session: AdminSessionState,
  store: ManifestStore,
  query: string,
  forceNewMessage = false
): Promise<void> {
  const dict = getDict(session.lang);
  const manifest = await store.getManifest();
  const q = query.trim().toLowerCase();
  session.lastSearchQuery = query.trim();

  const matchingFolders = manifest.folders
    .filter((f) => !f.trashed && f.name.toLowerCase().includes(q))
    .slice(0, 8);

  const matchingFiles = manifest.files
    .filter(
      (f) =>
        !f.trashed &&
        (f.name.toLowerCase().includes(q) ||
          (f.tags ?? []).some((tag) => tag.toLowerCase().includes(q)))
    )
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 12);

  const totalMatches = matchingFolders.length + matchingFiles.length;
  const lines = [
    fmt(dict.search.resultsHeader, {
      query: escapeHtml(query.trim()),
      count: totalMatches,
    }),
    '',
  ];

  const kb = new InlineKeyboard();

  if (totalMatches === 0) {
    lines.push(dict.search.noResults);
  } else {
    for (const folder of matchingFolders) {
      lines.push(`📁 <b>${escapeHtml(folder.name)}</b>`);
      kb.text(`📁 ${folder.name}`, `e:dir:${folder.id}`).row();
    }
    for (const file of matchingFiles) {
      const icon = getSmartFileIcon(file);
      lines.push(
        `${icon} ${escapeHtml(file.name)} — <code>${formatBytes(file.size, session.lang)}</code>`
      );
      kb.text(
        `${icon} ${file.name} (${formatBytes(file.size, session.lang)})`.slice(0, 56),
        `f:view:${file.id}`
      ).row();
    }
  }

  kb.text(dict.search.btnNewSearch, 'm:search')
    .text(dict.explorer.btnHome, 'm:home');

  await renderPanel(ctx, session, lines.join('\n'), kb, forceNewMessage);
}
