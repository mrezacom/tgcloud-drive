import { run, sequentialize } from '@grammyjs/runner';
import { Bot, InlineKeyboard } from 'grammy';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { ManifestStore } from './core/manifestStore.js';
import { getAdminSession, setDefaultBotLang } from './core/sessionState.js';
import { buildSocks5hProxyUrl, loadBotEnv } from './env.js';
import { handlePendingTextInput } from './handlers/textInputHandler.js';
import {
  handleIncomingMediaUpload,
  handleUploadCallback,
} from './handlers/uploadHandler.js';
import { escapeHtml, fmt, getDict } from './i18n/index.js';
import { createAuthGuard } from './middleware/authGuard.js';
import { showExplorerMenu } from './menus/explorerMenu.js';
import { showFileDetailMenu, showMovePickerMenu } from './menus/fileDetailMenu.js';
import { showMainMenu } from './menus/mainMenu.js';
import { promptSearchMenu } from './menus/searchMenu.js';
import { checkVaultChannelHealth, showSettingsMenu } from './menus/settingsMenu.js';

function idleUntilShutdown(reason: string): void {
  console.log(`[tgcloud-bot] ${reason}`);
  const keepalive = setInterval(() => {
    // Keep container alive without crash-looping until configured & restarted
  }, 60_000);

  const shutdown = () => {
    clearInterval(keepalive);
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

async function bootstrap(): Promise<void> {
  const env = loadBotEnv();
  setDefaultBotLang(env.botDefaultLang);

  if (!env.botEnabled) {
    idleUntilShutdown('Bot panel is disabled (BOT_ENABLED=false). Idling gracefully.');
    return;
  }

  const missing: string[] = [];
  if (!env.tgBotToken) missing.push('TG_BOT_TOKEN');
  if (!env.tgVaultChannelId) missing.push('TG_VAULT_CHANNEL_ID');
  if (env.botAdminIds.size === 0) missing.push('BOT_ADMIN_IDS');

  if (missing.length > 0 || !env.tgBotToken) {
    idleUntilShutdown(
      `Missing required bot configuration (${missing.join(', ')}). ` +
        `Set them in .env and restart the container to activate the Telegram Bot Panel.`
    );
    return;
  }

  const socksAgent = env.socks5Enabled
    ? new SocksProxyAgent(buildSocks5hProxyUrl(env))
    : undefined;

  const bot = new Bot(env.tgBotToken, {
    client: socksAgent
      ? {
          baseFetchConfig: {
            agent: socksAgent,
            compress: true,
          },
        }
      : undefined,
  });

  const store = new ManifestStore(bot.api, env, socksAgent);

  // Serialize updates per chat so concurrent clicks or forwarded albums stay deterministic
  bot.use(sequentialize((ctx) => ctx.chat?.id.toString()));
  bot.use(createAuthGuard(env.botAdminIds));

  // Commands
  bot.command(['start', 'menu'], async (ctx) => {
    const session = getAdminSession(ctx.from!.id);
    session.pendingAction = null;
    await showMainMenu(ctx, session, store, env, true);
  });

  bot.command('search', async (ctx) => {
    const session = getAdminSession(ctx.from!.id);
    await promptSearchMenu(ctx, session);
  });

  bot.command('settings', async (ctx) => {
    const session = getAdminSession(ctx.from!.id);
    session.pendingAction = null;
    await showSettingsMenu(ctx, session, store);
  });

  // Callback query router
  bot.on('callback_query:data', async (ctx) => {
    const data = ctx.callbackQuery.data;
    const session = getAdminSession(ctx.from!.id);
    const dict = getDict(session.lang);

    try {
      if (data === 'e:noop') {
        await ctx.answerCallbackQuery();
        return;
      }

      if (await handleUploadCallback(ctx, session, store, data)) {
        return;
      }

      // Main Menu routes
      if (data === 'm:home') {
        session.pendingAction = null;
        await showMainMenu(ctx, session, store, env);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'm:files') {
        session.viewMode = 'folder';
        session.currentFolderId = null;
        session.page = 0;
        await showExplorerMenu(ctx, session, store);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'm:starred') {
        session.viewMode = 'starred';
        session.page = 0;
        await showExplorerMenu(ctx, session, store);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'm:recent') {
        session.viewMode = 'recent';
        session.page = 0;
        await showExplorerMenu(ctx, session, store);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'm:trash') {
        session.viewMode = 'trash';
        session.page = 0;
        await showExplorerMenu(ctx, session, store);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'm:search') {
        await promptSearchMenu(ctx, session);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'm:sync') {
        await store.forceSyncFromRemote();
        await showMainMenu(ctx, session, store, env);
        await ctx.answerCallbackQuery({ text: dict.main.syncSuccessToast });
        return;
      }

      if (data === 'm:settings') {
        await showSettingsMenu(ctx, session, store);
        await ctx.answerCallbackQuery();
        return;
      }

      // Explorer routes
      if (data.startsWith('e:dir:')) {
        const target = data.slice('e:dir:'.length);
        session.viewMode = 'folder';
        session.currentFolderId = target === 'root' ? null : target;
        session.page = 0;
        await showExplorerMenu(ctx, session, store);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data.startsWith('e:page:')) {
        const nextPage = Number.parseInt(data.slice('e:page:'.length), 10);
        session.page = Number.isFinite(nextPage) && nextPage >= 0 ? nextPage : 0;
        await showExplorerMenu(ctx, session, store);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'e:up') {
        const manifest = await store.getManifest();
        const cur = session.currentFolderId
          ? manifest.folders.find((f) => f.id === session.currentFolderId)
          : undefined;
        session.currentFolderId = cur?.parentId ?? null;
        session.page = 0;
        await showExplorerMenu(ctx, session, store);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'e:mkdir') {
        session.pendingAction = {
          type: 'mkdir',
          parentFolderId: session.currentFolderId,
          panelMessageId: ctx.callbackQuery.message?.message_id,
        };
        const kb = new InlineKeyboard().text(dict.prompts.btnCancelInput, 'in:cancel');
        await ctx.editMessageText(dict.prompts.enterFolderName, {
          parse_mode: 'HTML',
          reply_markup: kb,
        });
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'e:rn_cur' && session.currentFolderId) {
        const manifest = await store.getManifest();
        const cur = manifest.folders.find((f) => f.id === session.currentFolderId);
        if (!cur) {
          await ctx.answerCallbackQuery({ text: dict.errors.notFound });
          return;
        }
        session.pendingAction = {
          type: 'rename',
          nodeId: cur.id,
          panelMessageId: ctx.callbackQuery.message?.message_id,
        };
        const kb = new InlineKeyboard().text(dict.prompts.btnCancelInput, 'in:cancel');
        await ctx.editMessageText(
          fmt(dict.prompts.enterRename, { name: escapeHtml(cur.name) }),
          { parse_mode: 'HTML', reply_markup: kb }
        );
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'e:mv_cur' && session.currentFolderId) {
        await showMovePickerMenu(ctx, session, store, session.currentFolderId);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'e:tr_cur' && session.currentFolderId) {
        const manifest = await store.getManifest();
        const cur = manifest.folders.find((f) => f.id === session.currentFolderId);
        await store.trashNode(session.currentFolderId);
        session.currentFolderId = cur?.parentId ?? null;
        session.page = 0;
        await showExplorerMenu(ctx, session, store);
        await ctx.answerCallbackQuery({ text: dict.file.trashedToast });
        return;
      }

      if (data === 'e:empty_trash') {
        await store.emptyTrashPermanently();
        session.page = 0;
        await showExplorerMenu(ctx, session, store);
        await ctx.answerCallbackQuery({ text: dict.file.deletedForever });
        return;
      }

      // File routes
      if (data.startsWith('f:view:')) {
        const fileId = data.slice('f:view:'.length);
        await showFileDetailMenu(ctx, session, store, fileId);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data.startsWith('f:dl:')) {
        const fileId = data.slice('f:dl:'.length);
        const manifest = await store.getManifest();
        const file = manifest.files.find((f) => f.id === fileId);
        if (!file) {
          await ctx.answerCallbackQuery({ text: dict.file.notFound, show_alert: true });
          return;
        }
        try {
          await ctx.api.copyMessage(ctx.chat!.id, store.getVaultChannelId(), file.messageId);
          await ctx.answerCallbackQuery({ text: dict.file.downloadSent });
        } catch (err) {
          await ctx.answerCallbackQuery({
            text: fmt(dict.file.downloadError, {
              error: err instanceof Error ? err.message : 'Error',
            }).slice(0, 190),
            show_alert: true,
          });
        }
        return;
      }

      if (data.startsWith('f:rn:')) {
        const fileId = data.slice('f:rn:'.length);
        const manifest = await store.getManifest();
        const file = manifest.files.find((f) => f.id === fileId);
        if (!file) {
          await ctx.answerCallbackQuery({ text: dict.file.notFound });
          return;
        }
        session.pendingAction = {
          type: 'rename',
          nodeId: file.id,
          panelMessageId: ctx.callbackQuery.message?.message_id,
        };
        const kb = new InlineKeyboard().text(dict.prompts.btnCancelInput, 'in:cancel');
        await ctx.editMessageText(
          fmt(dict.prompts.enterRename, { name: escapeHtml(file.name) }),
          { parse_mode: 'HTML', reply_markup: kb }
        );
        await ctx.answerCallbackQuery();
        return;
      }

      if (data.startsWith('f:mv:')) {
        const nodeId = data.slice('f:mv:'.length);
        await showMovePickerMenu(ctx, session, store, nodeId);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data.startsWith('f:star:')) {
        const fileId = data.slice('f:star:'.length);
        await store.toggleStar(fileId);
        await showFileDetailMenu(ctx, session, store, fileId);
        await ctx.answerCallbackQuery({ text: dict.file.starredToast });
        return;
      }

      if (data.startsWith('f:trash:')) {
        const fileId = data.slice('f:trash:'.length);
        await store.trashNode(fileId);
        await showExplorerMenu(ctx, session, store);
        await ctx.answerCallbackQuery({ text: dict.file.trashedToast });
        return;
      }

      if (data.startsWith('f:rest:')) {
        const nodeId = data.slice('f:rest:'.length);
        await store.restoreNode(nodeId);
        await showExplorerMenu(ctx, session, store);
        await ctx.answerCallbackQuery({ text: dict.file.restoredToast });
        return;
      }

      if (data.startsWith('f:del:')) {
        const nodeId = data.slice('f:del:'.length);
        await store.deleteNodePermanently(nodeId);
        await showExplorerMenu(ctx, session, store);
        await ctx.answerCallbackQuery({ text: dict.file.deletedForever });
        return;
      }

      // Move routes
      if (data.startsWith('mv:to:')) {
        const target = data.slice('mv:to:'.length);
        const movingId = session.pendingMoveNodeId;
        session.pendingMoveNodeId = null;
        if (!movingId) {
          await showExplorerMenu(ctx, session, store);
          await ctx.answerCallbackQuery();
          return;
        }
        const targetFolderId = target === 'root' ? null : target;
        await store.moveNode(movingId, targetFolderId);

        const manifest = await store.getManifest();
        if (manifest.files.some((f) => f.id === movingId)) {
          await showFileDetailMenu(ctx, session, store, movingId);
        } else {
          session.currentFolderId = movingId;
          await showExplorerMenu(ctx, session, store);
        }
        await ctx.answerCallbackQuery({ text: dict.move.movedToast });
        return;
      }

      if (data === 'mv:cancel') {
        const movingId = session.pendingMoveNodeId;
        session.pendingMoveNodeId = null;
        const manifest = await store.getManifest();
        if (movingId && manifest.files.some((f) => f.id === movingId)) {
          await showFileDetailMenu(ctx, session, store, movingId);
        } else {
          await showExplorerMenu(ctx, session, store);
        }
        await ctx.answerCallbackQuery();
        return;
      }

      // Settings routes
      if (data === 'set:lang') {
        session.lang = session.lang === 'fa' ? 'en' : 'fa';
        await showSettingsMenu(ctx, session, store);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'set:qu') {
        session.quickUploadEnabled = !session.quickUploadEnabled;
        await showSettingsMenu(ctx, session, store);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'set:qu_cur') {
        session.quickUploadFolderId = session.currentFolderId;
        await showSettingsMenu(ctx, session, store);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'set:qu_root') {
        session.quickUploadFolderId = null;
        await showSettingsMenu(ctx, session, store);
        await ctx.answerCallbackQuery();
        return;
      }

      if (data === 'set:push') {
        await store.forcePushManifest();
        await showSettingsMenu(ctx, session, store, `✅ ${dict.main.syncSuccessToast}`);
        await ctx.answerCallbackQuery({ text: dict.main.syncSuccessToast });
        return;
      }

      if (data === 'set:check') {
        const report = await checkVaultChannelHealth(ctx, session, store);
        await showSettingsMenu(ctx, session, store, report);
        await ctx.answerCallbackQuery();
        return;
      }

      // Cancel text input
      if (data === 'in:cancel') {
        session.pendingAction = null;
        await showExplorerMenu(ctx, session, store);
        await ctx.answerCallbackQuery({ text: dict.prompts.cancelled });
        return;
      }

      await ctx.answerCallbackQuery();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await ctx.answerCallbackQuery({
        text: fmt(dict.errors.generic, { error: msg }).slice(0, 190),
        show_alert: true,
      });
    }
  });

  // Incoming / forwarded media upload handler
  bot.on(
    [
      'message:document',
      'message:photo',
      'message:video',
      'message:audio',
      'message:voice',
      'message:animation',
      'message:video_note',
    ],
    async (ctx) => {
      const session = getAdminSession(ctx.from!.id);
      await handleIncomingMediaUpload(ctx, session, store);
    }
  );

  // Text input handler (rename / mkdir / search)
  bot.on('message:text', async (ctx) => {
    const session = getAdminSession(ctx.from!.id);
    const consumed = await handlePendingTextInput(ctx, session, store);
    if (!consumed && !ctx.message.text.startsWith('/')) {
      await showMainMenu(ctx, session, store, env, true);
    }
  });

  bot.catch((err) => {
    console.error('[tgcloud-bot] Update processing error:', err.error);
  });

  // Warm initial manifest cache non-fatally
  try {
    await store.getManifest(true);
    console.log('[tgcloud-bot] Initialized manifest from TG_VAULT_CHANNEL_ID.');
  } catch (err) {
    console.warn(
      '[tgcloud-bot] Could not fetch initial pinned manifest (will retry on interaction):',
      err instanceof Error ? err.message : err
    );
  }

  const proxyStatus = env.socks5Enabled
    ? `via socks5h://${env.socks5Host}:${env.socks5Port}`
    : 'direct HTTPS';
  console.log(`[tgcloud-bot] Starting runner (${proxyStatus})...`);

  const runner = run(bot);

  const stopGracefully = async () => {
    console.log('[tgcloud-bot] Shutting down...');
    if (runner.isRunning()) {
      await runner.stop();
    }
    process.exit(0);
  };

  process.once('SIGINT', () => void stopGracefully());
  process.once('SIGTERM', () => void stopGracefully());
}

bootstrap().catch((err) => {
  console.error('[tgcloud-bot] Fatal startup error:', err);
  process.exit(1);
});
