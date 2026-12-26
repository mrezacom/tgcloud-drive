import { Api } from 'telegram';
import { useDriveStore } from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { VaultChannelInfo } from '../../types/drive';
import { getTelegramClient, registerPeerEntity, withFloodWaitRetry } from './client';

export const VAULT_CHANNEL_TITLE = 'TGCloud Vault';
export const VAULT_CHANNEL_TAG = '[TGCLOUD_VAULT_V1]';

export async function discoverAndEnsureVault(): Promise<{
  channels: VaultChannelInfo[];
  active: VaultChannelInfo;
}> {
  const client = getTelegramClient();
  if (!client) {
    throw new Error('Telegram client is not connected.');
  }

  const dialogs = await withFloodWaitRetry(() => client.getDialogs({ limit: 100 }));
  const channels: VaultChannelInfo[] = [
    {
      id: 'me',
      title: 'Saved Messages',
      isSavedMessages: true,
      isCreator: true,
    },
  ];

  let taggedVault: VaultChannelInfo | null = null;

  for (const dialog of dialogs) {
    if (dialog.id === undefined) continue;
    const chatId = dialog.id.toString();
    registerPeerEntity(chatId, dialog.inputEntity);

    const entity = dialog.entity;
    if (entity instanceof Api.Channel) {
      const canPost = Boolean(entity.creator || entity.adminRights?.postMessages);
      if (!canPost) continue;

      const isPrivate = !entity.username;
      const info: VaultChannelInfo = {
        id: chatId,
        title: dialog.title || entity.title || 'Channel',
        isSavedMessages: false,
        isCreator: Boolean(entity.creator),
        accessHash: entity.accessHash?.toString(),
      };
      channels.push(info);

      if (
        !taggedVault &&
        entity.creator &&
        isPrivate &&
        (info.title === VAULT_CHANNEL_TITLE || info.title.toLowerCase().includes('tgcloud'))
      ) {
        try {
          const full = await client.invoke(
            new Api.channels.GetFullChannel({ channel: dialog.inputEntity })
          );
          if (full.fullChat.about?.includes(VAULT_CHANNEL_TAG)) {
            taggedVault = info;
          }
        } catch {
          // fallback if GetFullChannel fails
          if (info.title === VAULT_CHANNEL_TITLE) {
            taggedVault = info;
          }
        }
      }
    }
  }

  const preferredChatId = useSettingsStore.getState().vaultChatId;
  let active: VaultChannelInfo | null = null;

  if (preferredChatId) {
    active = channels.find((c) => c.id === preferredChatId) ?? null;
  }

  if (!active && taggedVault) {
    active = taggedVault;
  }

  if (!active) {
    // Auto-create private broadcast channel "TGCloud Vault" with [TGCLOUD_VAULT_V1]
    const updates = await withFloodWaitRetry(() =>
      client.invoke(
        new Api.channels.CreateChannel({
          broadcast: true,
          title: VAULT_CHANNEL_TITLE,
          about: `Self-hosted personal encrypted cloud storage vault ${VAULT_CHANNEL_TAG}`,
        })
      )
    );

    let createdChannel: Api.Channel | undefined;
    if ('chats' in updates && Array.isArray(updates.chats)) {
      createdChannel = updates.chats.find(
        (c): c is Api.Channel => c instanceof Api.Channel
      );
    }

    if (createdChannel) {
      // GramJS normalizes channel dialog IDs with -100 prefix in dialogs; compute inputPeer directly
      const inputPeer = new Api.InputPeerChannel({
        channelId: createdChannel.id,
        accessHash: createdChannel.accessHash ?? createdChannel.id,
      });
      const prefixedId = `-100${createdChannel.id.toString()}`;
      registerPeerEntity(prefixedId, inputPeer);

      active = {
        id: prefixedId,
        title: createdChannel.title || VAULT_CHANNEL_TITLE,
        isSavedMessages: false,
        isCreator: true,
        accessHash: createdChannel.accessHash?.toString(),
      };
      channels.splice(1, 0, active);
    } else {
      active = channels[0]!;
    }
  }

  useSettingsStore.getState().setVaultChatId(active.id);
  useDriveStore.getState().setVaultChannels(channels, active);
  return { channels, active };
}
