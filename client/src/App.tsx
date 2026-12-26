import { useCallback, useEffect, useState } from 'react';
import { Cloud, Loader2 } from 'lucide-react';
import { AuthScreen } from './components/auth/AuthScreen';
import { AppShell } from './components/layout/AppShell';
import { initializeVaultAndManifest } from './core/db/manifestSync';
import { restoreSessionOnBoot } from './core/telegram/client';
import { registerStreamBridgeHandlers } from './core/telegram/downloader';
import { useI18n } from './i18n';
import { useAuthStore } from './store/useAuthStore';

export function App() {
  const { t } = useI18n();
  const status = useAuthStore((s) => s.status);
  const [vaultReady, setVaultReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);

  const bootstrapDrive = useCallback(async () => {
    setBootError(null);
    try {
      await initializeVaultAndManifest();
      setVaultReady(true);
    } catch (err) {
      setBootError(
        err instanceof Error ? err.message : 'Failed initializing Telegram Vault'
      );
      setVaultReady(true);
    }
  }, []);

  useEffect(() => {
    registerStreamBridgeHandlers();
    let mounted = true;
    restoreSessionOnBoot().then((restored) => {
      if (mounted && restored) {
        void bootstrapDrive();
      }
    });
    return () => {
      mounted = false;
    };
  }, [bootstrapDrive]);

  if (status === 'initializing' || status === 'connecting') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 text-ink">
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-subtle bg-surface/90 px-10 py-8 shadow-2xl">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent">
            <Cloud className="h-6 w-6" />
          </div>
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <Loader2 className="h-4 w-4 animate-spin text-accent" />
            <span>{t('common.loading')}</span>
          </div>
        </div>
      </div>
    );
  }

  if (status !== 'authenticated') {
    return (
      <AuthScreen
        onAuthenticated={() => {
          void bootstrapDrive();
        }}
      />
    );
  }

  if (!vaultReady) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 text-ink">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-subtle bg-surface/90 px-10 py-8 shadow-2xl">
          <Loader2 className="h-6 w-6 animate-spin text-accent" />
          <p className="text-xs text-muted">{t('settings.syncing')}</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {bootError && (
        <div className="fixed start-1/2 top-3 z-50 -translate-x-1/2 rounded-xl border border-rose-500/30 bg-rose-950/90 px-4 py-2 text-xs text-rose-200 shadow-lg rtl:translate-x-1/2">
          {bootError}
        </div>
      )}
      <AppShell />
    </>
  );
}

export default App;
