import { Api } from 'telegram';
import type { FileNode } from '../../types/drive';
import { categorizeFile } from '../../utils/format';
import { db } from '../db/indexedDb';
import { getTelegramClient, resolvePeerEntity } from './client';

const memoryUrlCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<string | null>>();

export function revokeAllThumbnailUrls(): void {
  for (const url of memoryUrlCache.values()) {
    URL.revokeObjectURL(url);
  }
  memoryUrlCache.clear();
}

export async function getOrFetchThumbnailUrl(
  fileNode: FileNode
): Promise<string | null> {
  if (fileNode.isEncrypted) return null;

  const cat = categorizeFile(fileNode.mimeType, fileNode.name);
  if (cat !== 'image' && cat !== 'video') {
    return null;
  }

  const cachedUrl = memoryUrlCache.get(fileNode.id);
  if (cachedUrl) return cachedUrl;

  const existingInFlight = inFlightRequests.get(fileNode.id);
  if (existingInFlight) return existingInFlight;

  const promise = (async (): Promise<string | null> => {
    try {
      const dbRecord = await db.thumbnails.get(fileNode.id);
      if (dbRecord && dbRecord.blob.size > 0) {
        const url = URL.createObjectURL(dbRecord.blob);
        memoryUrlCache.set(fileNode.id, url);
        return url;
      }

      const client = getTelegramClient();
      if (!client || !client.connected) return null;

      const peer = await resolvePeerEntity(fileNode.chatId);
      const msgs = await client.getMessages(peer, { ids: [fileNode.messageId] });
      const msg = msgs[0];
      if (!(msg instanceof Api.Message) || !msg.media) return null;

      let thumbIndex: number | undefined;
      if (
        msg.media instanceof Api.MessageMediaDocument &&
        msg.media.document instanceof Api.Document
      ) {
        const thumbs = msg.media.document.thumbs ?? [];
        if (thumbs.length === 0) return null;
        thumbIndex = Math.max(0, thumbs.length - 1);
      } else if (
        msg.media instanceof Api.MessageMediaPhoto &&
        msg.media.photo instanceof Api.Photo
      ) {
        const sizes = msg.media.photo.sizes ?? [];
        if (sizes.length === 0) return null;
        // Prefer small/medium thumbnail ("m" or index 1) over full-res photo
        const mIndex = sizes.findIndex((s) => s.type === 'm');
        thumbIndex = mIndex >= 0 ? mIndex : Math.min(1, sizes.length - 1);
      } else {
        return null;
      }

      const downloaded = await client.downloadMedia(msg, { thumb: thumbIndex });
      if (!downloaded || typeof downloaded === 'string') return null;

      const bytes = new Uint8Array(downloaded as Uint8Array);
      if (bytes.byteLength === 0) return null;

      const blob = new Blob([bytes], { type: 'image/jpeg' });
      await db.thumbnails.put({
        fileId: fileNode.id,
        blob,
        mimeType: 'image/jpeg',
        updatedAt: Date.now(),
      });

      const url = URL.createObjectURL(blob);
      memoryUrlCache.set(fileNode.id, url);
      return url;
    } catch {
      return null;
    } finally {
      inFlightRequests.delete(fileNode.id);
    }
  })();

  inFlightRequests.set(fileNode.id, promise);
  return promise;
}
