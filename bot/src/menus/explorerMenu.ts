import { InlineKeyboard, type Context } from 'grammy';
import {
  getFolderPathString,
  type FileNode,
  type FolderNode,
  type ManifestStore,
} from '../core/manifestStore.js';
import type { AdminSessionState } from '../core/sessionState.js';
import {
  BOT_FOLDER_COLORS,
  getFolderColorEmoji,
} from '../core/sessionState.js';
import { escapeHtml, fmt, formatBytes, getDict } from '../i18n/index.js';
import { getSmartFileIcon, renderPanel } from './panelHelper.js';

const ITEMS_PER_PAGE = 6;

type ExplorerItem =
  | { kind: 'folder'; node: FolderNode }
  | { kind: 'file'; node: FileNode };

export async function showExplorerMenu(
  ctx: Context,
  session: AdminSessionState,
  store: ManifestStore,
  forceNewMessage = false
): Promise<void> {
  const dict = getDict(session.lang);
  const manifest = await store.getManifest();

  let headerText = '';
  let items: ExplorerItem[] = [];
  let currentFolder: FolderNode | undefined;

  if (session.viewMode === 'starred') {
    headerText = dict.explorer.starredHeader;
    items = manifest.files
      .filter((f) => !f.trashed && f.starred)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((node) => ({ kind: 'file', node }));
  } else if (session.viewMode === 'recent') {
    headerText = dict.explorer.recentHeader;
    items = manifest.files
      .filter((f) => !f.trashed)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 10)
      .map((node) => ({ kind: 'file', node }));
  } else if (session.viewMode === 'trash') {
    headerText = dict.explorer.trashHeader;
    const trashedFolders = manifest.folders
      .filter((f) => f.trashed)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((node) => ({ kind: 'folder' as const, node }));
    const trashedFiles = manifest.files
      .filter((f) => f.trashed)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((node) => ({ kind: 'file' as const, node }));
    items = [...trashedFolders, ...trashedFiles];
  } else {
    currentFolder = session.currentFolderId
      ? manifest.folders.find((f) => f.id === session.currentFolderId && !f.trashed)
      : undefined;

    if (session.currentFolderId && !currentFolder) {
      session.currentFolderId = null;
    }

    const pathStr = getFolderPathString(
      manifest.folders,
      session.currentFolderId,
      dict.explorer.rootName
    );
    headerText = fmt(dict.explorer.header, { path: escapeHtml(pathStr) });

    const childFolders = manifest.folders
      .filter((f) => !f.trashed && f.parentId === session.currentFolderId)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map((node) => ({ kind: 'folder' as const, node }));

    const childFiles = manifest.files
      .filter((f) => !f.trashed && f.folderId === session.currentFolderId)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((node) => ({ kind: 'file' as const, node }));

    items = [...childFolders, ...childFiles];
  }

  const totalPages = Math.max(1, Math.ceil(items.length / ITEMS_PER_PAGE));
  if (session.page >= totalPages) session.page = totalPages - 1;
  if (session.page < 0) session.page = 0;

  const start = session.page * ITEMS_PER_PAGE;
  const pageItems = items.slice(start, start + ITEMS_PER_PAGE);

  const lines = [headerText, ''];
  if (items.length === 0) {
    lines.push(
      session.viewMode === 'folder'
        ? dict.explorer.emptyFolder
        : dict.explorer.emptyView
    );
  } else {
    for (const item of pageItems) {
      if (item.kind === 'folder') {
        const icon = getFolderColorEmoji(item.node.color);
        lines.push(`${icon} <b>${escapeHtml(item.node.name)}</b>`);
      } else {
        const icon = getSmartFileIcon(item.node);
        const sizeLabel = formatBytes(item.node.size, session.lang);
        const star = item.node.starred ? ' ⭐' : '';
        const tagsStr =
          item.node.tags && item.node.tags.length > 0
            ? ` <code>#${item.node.tags.slice(0, 2).join(' #')}</code>`
            : '';
        lines.push(
          `${icon} ${escapeHtml(item.node.name)} — <code>${sizeLabel}</code>${star}${tagsStr}`
        );
      }
    }
  }

  const kb = new InlineKeyboard();

  for (const item of pageItems) {
    if (item.kind === 'folder') {
      const folderIcon = getFolderColorEmoji(item.node.color);
      if (session.viewMode === 'trash') {
        kb.text(`${folderIcon} ${item.node.name} (♻️)`, `f:rest:${item.node.id}`)
          .text('🔥', `f:del:${item.node.id}`)
          .row();
      } else {
        kb.text(`${folderIcon} ${item.node.name}`, `e:dir:${item.node.id}`).row();
      }
    } else {
      const icon = getSmartFileIcon(item.node);
      const label = `${icon} ${item.node.name} (${formatBytes(item.node.size, session.lang)})`;
      kb.text(label.slice(0, 56), `f:view:${item.node.id}`).row();
    }
  }

  if (totalPages > 1) {
    if (session.page > 0) {
      kb.text(dict.explorer.btnPrev, `e:page:${session.page - 1}`);
    }
    kb.text(
      fmt(dict.explorer.pageInfo, { page: session.page + 1, total: totalPages }),
      'e:noop'
    );
    if (session.page < totalPages - 1) {
      kb.text(dict.explorer.btnNext, `e:page:${session.page + 1}`);
    }
    kb.row();
  }

  if (session.viewMode === 'folder') {
    kb.text(dict.explorer.btnNewFolder, 'e:mkdir');
    if (currentFolder) {
      kb.text(dict.explorer.btnParent, 'e:up');
    }
    kb.row();

    if (currentFolder) {
      kb.text(dict.explorer.btnFolderRename, 'e:rn_cur')
        .text(dict.explorer.btnFolderColor, 'e:col')
        .row()
        .text(dict.explorer.btnFolderMove, 'e:mv_cur')
        .text(dict.explorer.btnFolderTrash, 'e:tr_cur')
        .row();
    }
  } else if (session.viewMode === 'trash' && items.length > 0) {
    kb.text(dict.explorer.btnEmptyTrash, 'e:empty_trash').row();
  }

  kb.text(dict.explorer.btnHome, 'm:home');

  await renderPanel(ctx, session, lines.join('\n'), kb, forceNewMessage);
}

export async function showFolderColorMenu(
  ctx: Context,
  session: AdminSessionState,
  store: ManifestStore,
  folderId: string
): Promise<void> {
  const dict = getDict(session.lang);
  const manifest = await store.getManifest();
  const folder = manifest.folders.find((f) => f.id === folderId && !f.trashed);
  if (!folder) {
    await showExplorerMenu(ctx, session, store);
    return;
  }

  const text = fmt(dict.explorer.colorTitle, { name: escapeHtml(folder.name) });
  const kb = new InlineKeyboard();

  BOT_FOLDER_COLORS.forEach((c, idx) => {
    const label = `${c.emoji} ${session.lang === 'fa' ? c.labelFa : c.labelEn}`;
    kb.text(label, `col:${c.id}`);
    if (idx % 2 === 1) kb.row();
  });

  kb.row().text(dict.move.btnCancel, `e:dir:${folder.id}`);
  await renderPanel(ctx, session, text, kb);
}
