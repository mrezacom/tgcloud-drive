import type { Context, InlineKeyboard } from 'grammy';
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

export async function renderPanel(
  ctx: Context,
  session: AdminSessionState,
  text: string,
  replyMarkup: InlineKeyboard,
  forceNewMessage = false
): Promise<void> {
  if (!forceNewMessage && ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageText(text, {
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
        link_preview_options: { is_disabled: true },
      });
      session.panelMessageId = ctx.callbackQuery.message.message_id;
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('message is not modified')) {
        return;
      }
      // Fall through to send a fresh panel message if edit is no longer possible
    }
  }

  if (!forceNewMessage && session.panelMessageId && ctx.chat) {
    try {
      await ctx.api.editMessageText(ctx.chat.id, session.panelMessageId, text, {
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
        link_preview_options: { is_disabled: true },
      });
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('message is not modified')) {
        return;
      }
    }
  }

  const sent = await ctx.reply(text, {
    parse_mode: 'HTML',
    reply_markup: replyMarkup,
    link_preview_options: { is_disabled: true },
  });
  session.panelMessageId = sent.message_id;
}
