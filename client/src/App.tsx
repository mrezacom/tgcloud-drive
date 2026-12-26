import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AuthScreen } from './components/auth/AuthScreen';
import { CutCloudLogo } from './components/brand/CutCloudLogo';
import { AppShell } from './components/layout/AppShell';
import { initializeVaultAndManifest } from './core/db/manifestSync';
import { restoreSessionOnBoot } from './core/telegram/client';
import { registerStreamBridgeHandlers } from './core/telegram/downloader';
import {
  getInitialDeepLinkFileId,
  getTelegramWebApp,
  initMiniAppEnvironment,
} from './core/telegram/miniApp';
import { useI18n } from './i18n';
import { useAuthStore } from './store/useAuthStore';
import { useDriveStore } from './store/useDriveStore';

export function App() {
  const { t } = useI18n();
  const status = useAuthStore((s) => s.status);
  const previewFileId = useDriveStore((s) => s.previewFileId);
  const infoFileId = useDriveStore((s) => s.infoFileId);
  const isSettingsOpen = useDriveStore((s) => s.isSettingsOpen);
  const currentFolderId = useDriveStore((s) => s.currentFolderId);
  const [vaultReady, setVaultReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);

  const bootstrapDrive = useCallback(async () => {
    setBootError(null);
    try {
      await initializeVaultAndManifest();
      const deepLinkFileId = getInitialDeepLinkFileId();
      if (deepLinkFileId) {
        const exists = useDriveStore
          .getState()
          .files.some((f) => f.id === deepLinkFileId && !f.trashed);
        if (exists) {
          useDriveStore.getState().openPreview(deepLinkFileId);
        }
      }
      setVaultReady(true);
    } catch (err) {
      setBootError(
        err instanceof Error ? err.message : 'Failed initializing Telegram Vault'
      );
      setVaultReady(true);
    }
  }, []);

  useEffect(() => {
    initMiniAppEnvironment();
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

  useEffect(() => {
    const wa = getTelegramWebApp();
    const backBtn = wa?.BackButton;
    if (!backBtn) return;

    const shouldShow = Boolean(
      previewFileId || infoFileId || isSettingsOpen || currentFolderId !== null
    );
    if (shouldShow) {
      backBtn.show();
    } else {
      backBtn.hide();
    }

    const onBack = () => {
      const state = useDriveStore.getState();
      if (state.previewFileId) {
        state.closePreview();
      } else if (state.infoFileId) {
        state.closeInfo();
      } else if (state.isSettingsOpen) {
        state.closeSettings();
      } else if (state.currentFolderId !== null) {
        const current = state.folders.find((f) => f.id === state.currentFolderId);
        state.setCurrentFolder(current?.parentId ?? null);
      }
    };

    backBtn.onClick(onBack);
    return () => {
      backBtn.offClick(onBack);
    };
  }, [previewFileId, infoFileId, isSettingsOpen, currentFolderId]);

  if (status === 'initializing' || status === 'connecting') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 text-ink">
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-subtle bg-surface/90 px-10 py-8 shadow-2xl">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0B0F17] text-[#F8FAFC] ring-1 ring-white/10">
            <CutCloudLogo className="h-7 w-7" />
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
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0B0F17] text-[#F8FAFC] ring-1 ring-white/10">
            <CutCloudLogo className="h-7 w-7" />
          </div>
          <Loader2 className="h-5 w-5 animate-spin text-accent" />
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
