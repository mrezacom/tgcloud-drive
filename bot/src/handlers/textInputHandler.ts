import type { Context } from 'grammy';
import type { ManifestStore } from '../core/manifestStore.js';
import type { AdminSessionState } from '../core/sessionState.js';
import { escapeHtml, fmt, getDict } from '../i18n/index.js';
import { showExplorerMenu } from '../menus/explorerMenu.js';
import { showFileDetailMenu } from '../menus/fileDetailMenu.js';
import { showSearchResults } from '../menus/searchMenu.js';
import { finalizePendingUpload } from './uploadHandler.js';

export async function handlePendingTextInput(
  ctx: Context,
  session: AdminSessionState,
  store: ManifestStore
): Promise<boolean> {
  const action = session.pendingAction;
  const rawText = ctx.message?.text?.trim();
  if (!action || !rawText) return false;

  // Allow slash commands to bypass pending text input cleanly
  if (rawText.startsWith('/')) {
    session.pendingAction = null;
    return false;
  }

  const dict = getDict(session.lang);
  session.pendingAction = null;

  if (action.type === 'mkdir') {
    const created = await store.createFolder(rawText, action.parentFolderId);
    session.currentFolderId = created.id;
    session.viewMode = 'folder';
    session.page = 0;
    await ctx.reply(
      fmt(dict.prompts.folderCreated, { name: escapeHtml(created.name) }),
      { parse_mode: 'HTML' }
    );
    await showExplorerMenu(ctx, session, store, true);
    return true;
  }

  if (action.type === 'mkdir_upload') {
    const pendingItem = session.pendingUploads.get(action.pendingUploadId);
    if (!pendingItem) {
      await ctx.reply(dict.upload.expired);
      return true;
    }
    session.pendingUploads.delete(action.pendingUploadId);
    const created = await store.createFolder(rawText, session.currentFolderId);
    await finalizePendingUpload(ctx, session, store, pendingItem, created.id, false);
    return true;
  }

  if (action.type === 'rename') {
    await store.renameNode(action.nodeId, rawText);
    await ctx.reply(
      fmt(dict.prompts.renamed, { name: escapeHtml(rawText) }),
      { parse_mode: 'HTML' }
    );
    const manifest = await store.getManifest();
    const isFile = manifest.files.some((f) => f.id === action.nodeId);
    if (isFile) {
      await showFileDetailMenu(ctx, session, store, action.nodeId, true);
    } else {
      await showExplorerMenu(ctx, session, store, true);
    }
    return true;
  }

  if (action.type === 'tags') {
    const parsedTags =
      rawText === '-' || rawText.toLowerCase() === 'clear'
        ? []
        : rawText.split(/[\s,]+/).filter(Boolean);
    const saved = await store.setFileTags(action.fileId, parsedTags);
    const tagsLabel = saved.length > 0 ? saved.map((t) => `#${t}`).join(' ') : dict.file.tagsNone;
    await ctx.reply(
      fmt(dict.prompts.tagsSaved, { tags: escapeHtml(tagsLabel) }),
      { parse_mode: 'HTML' }
    );
    await showFileDetailMenu(ctx, session, store, action.fileId, true);
    return true;
  }

  if (action.type === 'search') {
    await showSearchResults(ctx, session, store, rawText, true);
    return true;
  }

  return false;
}
