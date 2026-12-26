import type { Context, MiddlewareFn } from 'grammy';

export function createAuthGuard(adminIds: Set<number>): MiddlewareFn<Context> {
  const notifiedUnauthorized = new Set<number>();

  return async (ctx, next) => {
    // Ignore channel_post / group / non-private updates completely
    if (!ctx.chat || ctx.chat.type !== 'private') {
      return;
    }

    const userId = ctx.from?.id;
    if (!userId || !adminIds.has(userId)) {
      if (
        userId &&
        ctx.message?.text?.startsWith('/start') &&
        !notifiedUnauthorized.has(userId)
      ) {
        notifiedUnauthorized.add(userId);
        try {
          await ctx.reply('⛔ Unauthorized.');
        } catch {
          // ignore delivery error
        }
      }
      return;
    }

    await next();
  };
}
