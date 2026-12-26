import { InlineKeyboard, type Context } from 'grammy';
import { getFolderPathString, type ManifestStore } from '../core/manifestStore.js';
import type { AdminSessionState } from '../core/sessionState.js';
import { escapeHtml, fmt, getDict } from '../i18n/index.js';
import { renderPanel } from './panelHelper.js';

export async function showSettingsMenu(
  ctx: Context,
  session: AdminSessionState,
  store: ManifestStore,
  diagnosticBanner?: string
): Promise<void> {
  const dict = getDict(session.lang);
  const manifest = await store.getManifest();
  const quickTargetPath = getFolderPathString(
    manifest.folders,
    session.quickUploadFolderId,
    dict.explorer.rootName
  );

  const digestCfg = manifest.digestSettings;
  const intervalLabel =
    digestCfg?.interval === 'monthly'
      ? dict.settings.digestMonthly
      : dict.settings.digestWeekly;
  const digestStatus = digestCfg?.enabled ? intervalLabel : dict.settings.digestOff;

  const lines = [
    dict.settings.title,
    '',
    dict.settings.langLine,
    fmt(dict.settings.quickUploadLine, {
      status: session.quickUploadEnabled ? dict.main.on : dict.main.off,
    }),
    fmt(dict.settings.quickFolderLine, {
      path: escapeHtml(quickTargetPath),
    }),
    fmt(dict.settings.digestLine, {
      status: digestStatus,
    }),
    fmt(dict.settings.vaultLine, {
      vault: escapeHtml(store.getVaultChannelId()),
    }),
  ];

  if (diagnosticBanner) {
    lines.push('', diagnosticBanner);
  }

  lines.push('', dict.main.developedBy);

  const kb = new InlineKeyboard()
    .text(dict.settings.btnToggleLang, 'set:lang')
    .text(dict.settings.btnToggleQuickUpload, 'set:qu')
    .row()
    .text(dict.settings.btnSetQuickCurrent, 'set:qu_cur')
    .text(dict.settings.btnSetQuickRoot, 'set:qu_root')
    .row()
    .text(dict.settings.btnDigestToggle, 'set:dig_t')
    .text(fmt(dict.settings.btnDigestInterval, { interval: intervalLabel }), 'set:dig_i')
    .row()
    .text(dict.settings.btnSendDigestNow, 'set:dig_n')
    .text(dict.settings.btnForceSync, 'set:push')
    .row()
    .text(dict.settings.btnApplyBranding, 'set:brand')
    .text(dict.settings.btnCheckVault, 'set:check')
    .row()
    .text(dict.explorer.btnHome, 'm:home');

  await renderPanel(ctx, session, lines.join('\n'), kb);
}

export async function checkVaultChannelHealth(
  ctx: Context,
  session: AdminSessionState,
  store: ManifestStore
): Promise<string> {
  const dict = getDict(session.lang);
  const vaultId = store.getVaultChannelId();
  try {
    const chat = await ctx.api.getChat(vaultId);
    const me = await ctx.api.getMe();
    const member = await ctx.api.getChatMember(vaultId, me.id);
    const title = 'title' in chat && chat.title ? chat.title : vaultId;
    const isAdmin = member.status === 'administrator' || member.status === 'creator';
    const canPin =
      member.status === 'creator' ||
      (member.status === 'administrator' && Boolean(member.can_pin_messages));
    const canDelete =
      member.status === 'creator' ||
      (member.status === 'administrator' && Boolean(member.can_delete_messages));

    return fmt(dict.settings.vaultHealthy, {
      title: escapeHtml(title),
      status: isAdmin ? member.status : `${member.status} (NOT ADMIN)`,
      pin: canPin ? '✅' : '❌',
      del: canDelete ? '✅' : '❌',
    });
  } catch (err) {
    return fmt(dict.settings.vaultError, {
      error: escapeHtml(err instanceof Error ? err.message : String(err)),
    });
  }
}
