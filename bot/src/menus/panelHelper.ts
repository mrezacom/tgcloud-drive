import { InputFile, type Context, type InlineKeyboard } from 'grammy';
import type { FileNode } from '../core/manifestStore.js';
import type { AdminSessionState } from '../core/sessionState.js';

export function getSmartFileIcon(file: FileNode): string {
  const lock = file.isEncrypted ? '🔒' : '';
  const mime = (file.mimeType || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';

  if (mime.startsWith('image/')) return `${lock}🖼`;
  if (mime.startsWith('video/') || ['mp4', 'mkv', 'webm', 'mov', 'avi'].includes(ext)) {
    return `${lock}🎬`;
  }
  if (mime.startsWith('audio/') || ['mp3', 'flac', 'wav', 'ogg', 'm4a', 'opus'].includes(ext)) {
    return `${lock}🎵`;
  }
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'].includes(ext)) {
    return `${lock}📦`;
  }
  return `${lock}📄`;
}

async function tryDeletePreviousPanel(
  ctx: Context,
  session: AdminSessionState
): Promise<void> {
  const msgId = ctx.callbackQuery?.message?.message_id ?? session.panelMessageId;
  if (!msgId || !ctx.chat) return;
  try {
    await ctx.api.deleteMessage(ctx.chat.id, msgId);
  } catch {
    // Ignore if already deleted or older than 48h
  }
}

export async function renderPanel(
  ctx: Context,
  session: AdminSessionState,
  text: string,
  replyMarkup: InlineKeyboard,
  forceNewMessage = false
): Promise<void> {
  if (!forceNewMessage && !session.panelIsPhoto && ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageText(text, {
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
        link_preview_options: { is_disabled: true },
      });
      session.panelMessageId = ctx.callbackQuery.message.message_id;
      session.panelIsPhoto = false;
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('message is not modified')) {
        return;
      }
      // Fall through to send a fresh panel message
    }
  }

  if (!forceNewMessage && !session.panelIsPhoto && session.panelMessageId && ctx.chat) {
    try {
      await ctx.api.editMessageText(ctx.chat.id, session.panelMessageId, text, {
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
        link_preview_options: { is_disabled: true },
      });
      session.panelIsPhoto = false;
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('message is not modified')) {
        return;
      }
    }
  }

  if (!forceNewMessage && session.panelIsPhoto) {
    await tryDeletePreviousPanel(ctx, session);
  }

  const sent = await ctx.reply(text, {
    parse_mode: 'HTML',
    reply_markup: replyMarkup,
    link_preview_options: { is_disabled: true },
  });
  session.panelMessageId = sent.message_id;
  session.panelIsPhoto = false;
}

export async function renderPhotoPanel(
  ctx: Context,
  session: AdminSessionState,
  photoPath: string | null,
  caption: string,
  replyMarkup: InlineKeyboard,
  forceNewMessage = false
): Promise<void> {
  if (!photoPath || caption.length > 1000) {
    await renderPanel(ctx, session, caption, replyMarkup, forceNewMessage);
    return;
  }

  if (!forceNewMessage && session.panelIsPhoto && ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageCaption({
        caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
      session.panelMessageId = ctx.callbackQuery.message.message_id;
      session.panelIsPhoto = true;
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('message is not modified')) {
        return;
      }
    }
  }

  if (!forceNewMessage && session.panelIsPhoto && session.panelMessageId && ctx.chat) {
    try {
      await ctx.api.editMessageCaption(ctx.chat.id, session.panelMessageId, {
        caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
      session.panelIsPhoto = true;
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('message is not modified')) {
        return;
      }
    }
  }

  if (!forceNewMessage) {
    await tryDeletePreviousPanel(ctx, session);
  }

  try {
    const sent = await ctx.replyWithPhoto(new InputFile(photoPath), {
      caption,
      parse_mode: 'HTML',
      reply_markup: replyMarkup,
    });
    session.panelMessageId = sent.message_id;
    session.panelIsPhoto = true;
  } catch {
    await renderPanel(ctx, session, caption, replyMarkup, forceNewMessage);
  }
}
