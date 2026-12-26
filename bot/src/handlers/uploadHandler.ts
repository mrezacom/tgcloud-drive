import { InlineKeyboard, type Context } from 'grammy';
import {
  evaluateAutoSortRules,
  resolveAutoSortTargetFolder,
} from '../core/autoSort.js';
import { getFolderPathString, type ManifestStore } from '../core/manifestStore.js';
import {
  createShortToken,
  type AdminSessionState,
  type PendingUploadItem,
} from '../core/sessionState.js';
import { escapeHtml, fmt, formatBytes, getDict } from '../i18n/index.js';

interface ExtractedMediaMeta {
  name: string;
  size: number;
  mimeType: string;
}

function extractMediaMeta(ctx: Context): ExtractedMediaMeta | null {
  const msg = ctx.message;
  if (!msg) return null;

  if (msg.document) {
    return {
      name: msg.document.file_name || `document_${msg.message_id}`,
      size: msg.document.file_size ?? 0,
      mimeType: msg.document.mime_type || 'application/octet-stream',
    };
  }

  if (msg.video) {
    return {
      name: msg.video.file_name || `video_${msg.message_id}.mp4`,
      size: msg.video.file_size ?? 0,
      mimeType: msg.video.mime_type || 'video/mp4',
    };
  }

  if (msg.audio) {
    const titlePart = [msg.audio.performer, msg.audio.title].filter(Boolean).join(' - ');
    return {
      name:
        msg.audio.file_name ||
        (titlePart ? `${titlePart}.mp3` : `audio_${msg.message_id}.mp3`),
      size: msg.audio.file_size ?? 0,
      mimeType: msg.audio.mime_type || 'audio/mpeg',
    };
  }

  if (msg.voice) {
    return {
      name: `voice_${msg.message_id}.ogg`,
      size: msg.voice.file_size ?? 0,
      mimeType: msg.voice.mime_type || 'audio/ogg',
    };
  }

  if (msg.animation) {
    return {
      name: msg.animation.file_name || `animation_${msg.message_id}.mp4`,
      size: msg.animation.file_size ?? 0,
      mimeType: msg.animation.mime_type || 'video/mp4',
    };
  }

  if (msg.video_note) {
    return {
      name: `video_note_${msg.message_id}.mp4`,
      size: msg.video_note.file_size ?? 0,
      mimeType: 'video/mp4',
    };
  }

  if (msg.photo && msg.photo.length > 0) {
    const largest = msg.photo[msg.photo.length - 1]!;
    return {
      name: `photo_${msg.message_id}.jpg`,
      size: largest.file_size ?? 0,
      mimeType: 'image/jpeg',
    };
  }

  return null;
}

export async function finalizePendingUpload(
  ctx: Context,
  session: AdminSessionState,
  store: ManifestStore,
  item: PendingUploadItem,
  targetFolderId: string | null,
  editMessage = true
): Promise<void> {
  const dict = getDict(session.lang);
  const added = await store.addFile({
    name: item.name,
    folderId: targetFolderId,
    size: item.size,
    mimeType: item.mimeType,
    messageId: item.vaultMessageId,
  });

  const manifest = await store.getManifest();
  const folderPath = getFolderPathString(
    manifest.folders,
    targetFolderId,
    dict.explorer.rootName
  );

  const text = fmt(dict.upload.quickSaved, {
    name: escapeHtml(added.name),
    size: formatBytes(added.size, session.lang),
    path: escapeHtml(folderPath),
  });

  const kb = new InlineKeyboard()
    .text(dict.upload.btnViewFile, `f:view:${added.id}`)
    .text(dict.explorer.btnHome, 'm:home');

  if (editMessage && ctx.callbackQuery?.message) {
    await ctx.editMessageText(text, {
      parse_mode: 'HTML',
      reply_markup: kb,
    });
  } else {
    await ctx.reply(text, {
      parse_mode: 'HTML',
      reply_markup: kb,
    });
  }
}

export async function handleIncomingMediaUpload(
  ctx: Context,
  session: AdminSessionState,
  store: ManifestStore
): Promise<void> {
  const meta = extractMediaMeta(ctx);
  if (!meta || !ctx.chat || !ctx.message) return;

  const dict = getDict(session.lang);
  const vaultChannelId = store.getVaultChannelId();

  const copied = await ctx.api.copyMessage(
    vaultChannelId,
    ctx.chat.id,
    ctx.message.message_id,
    { disable_notification: true }
  );

  const pendingItem: PendingUploadItem = {
    id: createShortToken(),
    vaultMessageId: copied.message_id,
    name: meta.name,
    size: meta.size,
    mimeType: meta.mimeType,
    createdAt: Date.now(),
  };

  if (session.quickUploadEnabled) {
    const manifest = await store.getManifest();
    const resolvedFolderId = await resolveAutoSortTargetFolder(
      manifest,
      store,
      {
        name: pendingItem.name,
        mimeType: pendingItem.mimeType,
        size: pendingItem.size,
        isEncrypted: false,
      },
      session.quickUploadFolderId
    );
    await finalizePendingUpload(
      ctx,
      session,
      store,
      pendingItem,
      resolvedFolderId,
      false
    );
    return;
  }

  session.pendingUploads.set(pendingItem.id, pendingItem);

  const manifest = await store.getManifest();
  const matchedRule = evaluateAutoSortRules(
    {
      name: pendingItem.name,
      mimeType: pendingItem.mimeType,
      size: pendingItem.size,
      isEncrypted: false,
    },
    manifest.autoSortRules ?? []
  );
  const currentFolder = session.currentFolderId
    ? manifest.folders.find((f) => f.id === session.currentFolderId && !f.trashed)
    : undefined;

  const kb = new InlineKeyboard();
  if (matchedRule) {
    const labelName =
      (matchedRule.targetFolderId
        ? manifest.folders.find((f) => f.id === matchedRule.targetFolderId)?.name
        : matchedRule.targetFolderName) ?? matchedRule.name;
    kb.text(
      fmt(dict.upload.btnAutoSortMatch, { folder: labelName.slice(0, 22) }),
      `up:as:${pendingItem.id}`
    ).row();
  }
  kb.text(dict.upload.btnSaveRoot, `up:root:${pendingItem.id}`);

  if (currentFolder) {
    kb.text(
      fmt(dict.upload.btnSaveCurrent, { name: currentFolder.name.slice(0, 18) }),
      `up:cur:${pendingItem.id}`
    );
  }
  kb.row();

  const otherFolders = manifest.folders
    .filter((f) => !f.trashed && f.id !== session.currentFolderId)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 4);

  for (const folder of otherFolders) {
    kb.text(`📁 ${folder.name.slice(0, 26)}`, `up:pick:${pendingItem.id}:${folder.id}`).row();
  }

  kb.text(dict.upload.btnNewFolder, `up:mkdir:${pendingItem.id}`)
    .text(dict.upload.btnCancelUpload, `up:cancel:${pendingItem.id}`);

  const promptText = fmt(dict.upload.promptFolder, {
    name: escapeHtml(meta.name),
    size: formatBytes(meta.size, session.lang),
  });

  await ctx.reply(promptText, {
    parse_mode: 'HTML',
    reply_markup: kb,
  });
}

export async function handleUploadCallback(
  ctx: Context,
  session: AdminSessionState,
  store: ManifestStore,
  data: string
): Promise<boolean> {
  if (!data.startsWith('up:')) return false;

  const dict = getDict(session.lang);
  const parts = data.split(':');
  const action = parts[1];
  const pendingId = parts[2];

  if (!pendingId) return true;

  const item = session.pendingUploads.get(pendingId);
  if (!item) {
    await ctx.answerCallbackQuery({ text: dict.upload.expired, show_alert: true });
    return true;
  }

  if (action === 'root') {
    session.pendingUploads.delete(pendingId);
    await finalizePendingUpload(ctx, session, store, item, null, true);
    await ctx.answerCallbackQuery();
    return true;
  }

  if (action === 'as') {
    session.pendingUploads.delete(pendingId);
    const manifest = await store.getManifest();
    const targetId = await resolveAutoSortTargetFolder(
      manifest,
      store,
      {
        name: item.name,
        mimeType: item.mimeType,
        size: item.size,
        isEncrypted: false,
      },
      null
    );
    await finalizePendingUpload(ctx, session, store, item, targetId, true);
    await ctx.answerCallbackQuery();
    return true;
  }

  if (action === 'cur') {
    session.pendingUploads.delete(pendingId);
    await finalizePendingUpload(
      ctx,
      session,
      store,
      item,
      session.currentFolderId,
      true
    );
    await ctx.answerCallbackQuery();
    return true;
  }

  if (action === 'pick') {
    const folderId = parts[3] ?? null;
    session.pendingUploads.delete(pendingId);
    await finalizePendingUpload(ctx, session, store, item, folderId, true);
    await ctx.answerCallbackQuery();
    return true;
  }

  if (action === 'mkdir') {
    session.pendingAction = {
      type: 'mkdir_upload',
      pendingUploadId: pendingId,
      pickerMessageId: ctx.callbackQuery?.message?.message_id,
    };
    const kb = new InlineKeyboard().text(dict.prompts.btnCancelInput, 'in:cancel');
    await ctx.editMessageText(dict.prompts.enterFolderName, {
      parse_mode: 'HTML',
      reply_markup: kb,
    });
    await ctx.answerCallbackQuery();
    return true;
  }

  if (action === 'cancel') {
    session.pendingUploads.delete(pendingId);
    try {
      await ctx.api.deleteMessage(store.getVaultChannelId(), item.vaultMessageId);
    } catch {
      // ignore if already removed
    }
    await ctx.editMessageText(dict.upload.cancelled, { parse_mode: 'HTML' });
    await ctx.answerCallbackQuery();
    return true;
  }

  return false;
}
