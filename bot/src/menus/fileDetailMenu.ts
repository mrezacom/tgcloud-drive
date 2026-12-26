import { InlineKeyboard, type Context } from 'grammy';
import {
  getFolderPathString,
  isDescendantOrSelf,
  type FolderNode,
  type ManifestStore,
} from '../core/manifestStore.js';
import type { AdminSessionState } from '../core/sessionState.js';
import { escapeHtml, fmt, formatBytes, formatTimestamp, getDict } from '../i18n/index.js';
import { getSmartFileIcon, renderPanel } from './panelHelper.js';

export async function showFileDetailMenu(
  ctx: Context,
  session: AdminSessionState,
  store: ManifestStore,
  fileId: string,
  forceNewMessage = false
): Promise<void> {
  const dict = getDict(session.lang);
  const manifest = await store.getManifest();
  const file = manifest.files.find((f) => f.id === fileId);

  if (!file) {
    const kb = new InlineKeyboard().text(dict.explorer.btnHome, 'm:home');
    await renderPanel(ctx, session, dict.file.notFound, kb, forceNewMessage);
    return;
  }

  const icon = getSmartFileIcon(file);
  const pathStr = getFolderPathString(
    manifest.folders,
    file.folderId,
    dict.explorer.rootName
  );

  const tagsFormatted =
    file.tags && file.tags.length > 0
      ? escapeHtml(file.tags.map((t) => `#${t}`).join(' '))
      : dict.file.tagsNone;
  const versionCount = file.versions?.length ?? 0;

  const lines = [
    `${icon} ${fmt(dict.file.title, { name: escapeHtml(file.name) })}`,
    '',
    fmt(dict.file.size, { size: formatBytes(file.size, session.lang) }),
    fmt(dict.file.mime, { mime: escapeHtml(file.mimeType || 'application/octet-stream') }),
    fmt(dict.file.tags, { tags: tagsFormatted }),
    fmt(dict.file.versions, { count: versionCount }),
    fmt(dict.file.path, { path: escapeHtml(pathStr) }),
    fmt(dict.file.date, { date: formatTimestamp(file.createdAt, session.lang) }),
  ];

  if (file.isEncrypted) {
    lines.push('', dict.file.e2eeWarning);
  }

  const kb = new InlineKeyboard();

  if (!file.trashed) {
    kb.text(dict.file.btnDownload, `f:dl:${file.id}`).row();
    kb.text(dict.file.btnRename, `f:rn:${file.id}`)
      .text(dict.file.btnMove, `f:mv:${file.id}`)
      .row();
    kb.text(dict.file.btnTags, `f:tag:${file.id}`)
      .text(fmt(dict.file.btnVersions, { count: versionCount }), `f:ver:${file.id}`)
      .row();
    kb.text(file.starred ? dict.file.btnUnstar : dict.file.btnStar, `f:star:${file.id}`)
      .text(dict.file.btnTrash, `f:trash:${file.id}`)
      .row();
  } else {
    kb.text(dict.file.btnRestore, `f:rest:${file.id}`)
      .text(dict.file.btnDeleteForever, `f:del:${file.id}`)
      .row();
  }

  kb.text(dict.file.btnBackFolder, `e:dir:${file.folderId ?? 'root'}`)
    .text(dict.explorer.btnHome, 'm:home');

  await renderPanel(ctx, session, lines.join('\n'), kb, forceNewMessage);
}

export async function showFileVersionsMenu(
  ctx: Context,
  session: AdminSessionState,
  store: ManifestStore,
  fileId: string
): Promise<void> {
  const dict = getDict(session.lang);
  const manifest = await store.getManifest();
  const file = manifest.files.find((f) => f.id === fileId);

  if (!file) {
    const kb = new InlineKeyboard().text(dict.explorer.btnHome, 'm:home');
    await renderPanel(ctx, session, dict.file.notFound, kb);
    return;
  }

  session.activeVersionFileId = file.id;
  const versions = file.versions ?? [];

  const lines = [
    fmt(dict.file.versionsTitle, { name: escapeHtml(file.name) }),
    '',
  ];

  const kb = new InlineKeyboard();
  if (versions.length === 0) {
    lines.push(dict.file.versionsEmpty);
  } else {
    versions.slice(0, 10).forEach((v, idx) => {
      const sizeStr = formatBytes(v.size, session.lang);
      const dateStr = formatTimestamp(v.createdAt, session.lang);
      lines.push(
        `v${versions.length - idx} · <code>${sizeStr}</code> · ${dateStr}`
      );
      kb.text(
        fmt(dict.file.versionDownload, { num: versions.length - idx, size: sizeStr }),
        `f:vdl:${idx}`
      )
        .text(
          fmt(dict.file.versionRestore, { num: versions.length - idx }),
          `f:vrs:${idx}`
        )
        .row();
    });
  }

  kb.text(dict.file.btnBackFile, `f:view:${file.id}`)
    .text(dict.explorer.btnHome, 'm:home');

  await renderPanel(ctx, session, lines.join('\n'), kb);
}

export async function showMovePickerMenu(
  ctx: Context,
  session: AdminSessionState,
  store: ManifestStore,
  nodeId: string
): Promise<void> {
  const dict = getDict(session.lang);
  const manifest = await store.getManifest();
  const node =
    manifest.files.find((f) => f.id === nodeId) ??
    manifest.folders.find((f) => f.id === nodeId);

  if (!node) {
    const kb = new InlineKeyboard().text(dict.explorer.btnHome, 'm:home');
    await renderPanel(ctx, session, dict.errors.notFound, kb);
    return;
  }

  session.pendingMoveNodeId = nodeId;
  const activeFolders: FolderNode[] = manifest.folders
    .filter((f) => !f.trashed && !isDescendantOrSelf(manifest.folders, f.id, nodeId))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    .slice(0, 18);

  const text = fmt(dict.move.title, { name: escapeHtml(node.name) });
  const kb = new InlineKeyboard().text(dict.move.btnRoot, 'mv:to:root').row();

  for (const folder of activeFolders) {
    const pathLabel = getFolderPathString(
      manifest.folders,
      folder.id,
      dict.explorer.rootName
    );
    kb.text(`📁 ${pathLabel.slice(0, 48)}`, `mv:to:${folder.id}`).row();
  }

  kb.text(dict.move.btnCancel, 'mv:cancel');
  await renderPanel(ctx, session, text, kb);
}
