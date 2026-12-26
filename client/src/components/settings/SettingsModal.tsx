import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Network,
  RefreshCw,
  ScanSearch,
  Shield,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import {
  exportManifestJson,
  importManifestJson,
  scanUnindexedChannelFiles,
  switchActiveVaultChannel,
  syncManifestNow,
} from '../../core/db/manifestSync';
import { logoutTelegram } from '../../core/telegram/client';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';
import { useDriveStore } from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { ProxyStatusPill } from '../auth/ProxyStatusPill';

export function SettingsModal() {
  const { t } = useI18n();
  const isSettingsOpen = useDriveStore((s) => s.isSettingsOpen);
  const settingsTab = useDriveStore((s) => s.settingsTab);
  const openSettings = useDriveStore((s) => s.openSettings);
  const closeSettings = useDriveStore((s) => s.closeSettings);

  const vaultChannels = useDriveStore((s) => s.vaultChannels);
  const activeVault = useDriveStore((s) => s.activeVault);
  const syncStatus = useDriveStore((s) => s.syncStatus);

  const user = useAuthStore((s) => s.user);
  const dcId = useAuthStore((s) => s.dcId);
  const dcPingMs = useAuthStore((s) => s.dcPingMs);

  const uploadWorkers = useSettingsStore((s) => s.uploadWorkers);
  const downloadWorkers = useSettingsStore((s) => s.downloadWorkers);
  const setUploadWorkers = useSettingsStore((s) => s.setUploadWorkers);
  const setDownloadWorkers = useSettingsStore((s) => s.setDownloadWorkers);
  const e2eeEnabled = useSettingsStore((s) => s.e2eeEnabled);
  const e2eePassphrase = useSettingsStore((s) => s.e2eePassphrase);
  const e2eePassphraseHint = useSettingsStore((s) => s.e2eePassphraseHint);
  const setE2eeEnabled = useSettingsStore((s) => s.setE2eeEnabled);
  const setE2eePassphrase = useSettingsStore((s) => s.setE2eePassphrase);

  const [scanning, setScanning] = useState(false);
  const [scanResultMsg, setScanResultMsg] = useState<string | null>(null);
  const [switchingVault, setSwitchingVault] = useState(false);
  const [passInput, setPassInput] = useState('');
  const [hintInput, setHintInput] = useState(e2eePassphraseHint);
  const [loggingOut, setLoggingOut] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  if (!isSettingsOpen) return null;

  const handleScanUnindexed = async () => {
    setScanning(true);
    setScanResultMsg(null);
    try {
      const count = await scanUnindexedChannelFiles();
      setScanResultMsg(t('settings.scanComplete', { count }));
    } catch (err) {
      setScanResultMsg(err instanceof Error ? err.message : 'Scan failed');
    } finally {
      setScanning(false);
    }
  };

  const handleExportJson = () => {
    const json = exportManifestJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tgcloud-manifest-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await importManifestJson(text);
      setScanResultMsg(t('common.success'));
    } catch (err) {
      setScanResultMsg(err instanceof Error ? err.message : 'Invalid JSON');
    } finally {
      e.target.value = '';
    }
  };

  const handleSwitchVault = async (chatId: string) => {
    if (chatId === activeVault?.id) return;
    setSwitchingVault(true);
    try {
      await switchActiveVaultChannel(chatId);
    } finally {
      setSwitchingVault(false);
    }
  };

  const handleSavePassphrase = (e: React.FormEvent) => {
    e.preventDefault();
    if (!passInput) return;
    setE2eePassphrase(passInput, hintInput.trim());
    setPassInput('');
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logoutTelegram();
      closeSettings();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-subtle bg-surface shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-subtle px-5 py-4">
          <h2 className="text-base font-semibold text-ink">{t('settings.title')}</h2>
          <button
            type="button"
            onClick={closeSettings}
            className="rounded-lg p-1.5 text-muted hover:bg-card hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 border-b border-subtle bg-card/40 px-5 pt-2">
          <button
            type="button"
            onClick={() => openSettings('network')}
            className={`inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors ${
              settingsTab === 'network'
                ? 'border-accent text-accent'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            <Network className="h-3.5 w-3.5" />
            <span>{t('settings.networkTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => openSettings('vault')}
            className={`inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors ${
              settingsTab === 'vault'
                ? 'border-accent text-accent'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            <span>{t('settings.vaultTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => openSettings('security')}
            className={`inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors ${
              settingsTab === 'security'
                ? 'border-accent text-accent'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            <Shield className="h-3.5 w-3.5" />
            <span>{t('settings.securityTab')}</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {settingsTab === 'network' && (
            <>
              <div>
                <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted">
                  {t('settings.connectionMode')}
                </h3>
                <ProxyStatusPill />
              </div>

              <div className="space-y-4 rounded-xl border border-subtle bg-card/40 p-4">
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">
                      {t('settings.uploadWorkers')}
                    </span>
                    <span className="font-mono text-accent tabular-nums">
                      {uploadWorkers}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={4}
                    step={1}
                    value={uploadWorkers}
                    onChange={(e) => setUploadWorkers(Number(e.target.value))}
                    className="w-full accent-accent"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">
                      {t('settings.downloadWorkers')}
                    </span>
                    <span className="font-mono text-transfer tabular-nums">
                      {downloadWorkers}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={4}
                    step={1}
                    value={downloadWorkers}
                    onChange={(e) => setDownloadWorkers(Number(e.target.value))}
                    className="w-full accent-transfer"
                  />
                </div>

                <p className="text-[11px] text-muted">{t('settings.workersHint')}</p>
              </div>
            </>
          )}

          {settingsTab === 'vault' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-subtle bg-card/40 p-4">
                <label className="mb-2 block text-xs font-semibold text-ink">
                  {t('settings.vaultChannel')}
                </label>
                <div className="space-y-2">
                  {vaultChannels.map((ch) => {
                    const active = ch.id === activeVault?.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        disabled={switchingVault}
                        onClick={() => void handleSwitchVault(ch.id)}
                        className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-start text-xs transition-colors ${
                          active
                            ? 'border-accent bg-accent/15 text-ink'
                            : 'border-subtle bg-surface text-muted hover:text-ink'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <HardDrive className="h-4 w-4 text-accent" />
                          <span className="font-medium">
                            {ch.isSavedMessages ? t('settings.savedMessages') : ch.title}
                          </span>
                        </div>
                        <span className="font-mono text-[11px]" dir="ltr">
                          {ch.id}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => void syncManifestNow()}
                  disabled={syncStatus === 'syncing'}
                  className="flex items-center justify-center gap-2 rounded-xl border border-subtle bg-card px-4 py-2.5 text-xs font-medium text-ink hover:border-accent/50 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 text-accent ${
                      syncStatus === 'syncing' ? 'animate-spin' : ''
                    }`}
                  />
                  <span>
                    {syncStatus === 'syncing'
                      ? t('settings.syncing')
                      : t('settings.syncManifest')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleScanUnindexed()}
                  disabled={scanning}
                  className="flex items-center justify-center gap-2 rounded-xl border border-subtle bg-card px-4 py-2.5 text-xs font-medium text-ink hover:border-accent/50 disabled:opacity-50"
                >
                  {scanning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-transfer" />
                  ) : (
                    <ScanSearch className="h-3.5 w-3.5 text-transfer" />
                  )}
                  <span>
                    {scanning ? t('settings.scanning') : t('settings.scanUnindexed')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleExportJson}
                  className="flex items-center justify-center gap-2 rounded-xl border border-subtle bg-card px-4 py-2.5 text-xs font-medium text-ink hover:border-accent/50"
                >
                  <Download className="h-3.5 w-3.5 text-muted" />
                  <span>{t('settings.exportJson')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="flex items-center justify-center gap-2 rounded-xl border border-subtle bg-card px-4 py-2.5 text-xs font-medium text-ink hover:border-accent/50"
                >
                  <Upload className="h-3.5 w-3.5 text-muted" />
                  <span>{t('settings.importJson')}</span>
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => void handleImportFile(e)}
                />
              </div>

              {scanResultMsg && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-400">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{scanResultMsg}</span>
                </div>
              )}
            </div>
          )}

          {settingsTab === 'security' && (
            <div className="space-y-5">
              {/* Zero-Knowledge E2EE */}
              <div className="space-y-4 rounded-xl border border-subtle bg-card/40 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="flex items-center gap-2 text-xs font-semibold text-ink">
                      <Lock className="h-4 w-4 text-emerald-400" />
                      <span>{t('settings.e2eeTitle')}</span>
                    </h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted">
                      {t('settings.e2eeDesc')}
                    </p>
                  </div>

                  <label className="relative inline-flex cursor-pointer items-center">
                    <input
                      type="checkbox"
                      checked={e2eeEnabled}
                      onChange={(e) => setE2eeEnabled(e.target.checked)}
                      className="peer sr-only"
                    />
                    <div className="h-5 w-9 rounded-full bg-zinc-700 transition-colors after:absolute after:start-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-emerald-500 peer-checked:after:translate-x-4 rtl:peer-checked:after:-translate-x-4" />
                  </label>
                </div>

                <div
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                    e2eePassphrase
                      ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400'
                      : 'border-amber-500/25 bg-amber-500/10 text-amber-400'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {e2eePassphrase ? (
                      <Unlock className="h-3.5 w-3.5" />
                    ) : (
                      <KeyRound className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {e2eePassphrase
                        ? t('settings.e2eeStatusUnlocked')
                        : t('settings.e2eeStatusLocked')}
                    </span>
                  </div>
                  {e2eePassphrase && (
                    <button
                      type="button"
                      onClick={() => setE2eePassphrase(null)}
                      className="text-[11px] font-medium underline"
                    >
                      {t('settings.e2eeLockKey')}
                    </button>
                  )}
                </div>

                <form onSubmit={handleSavePassphrase} className="space-y-2.5">
                  <input
                    type="password"
                    value={passInput}
                    onChange={(e) => setPassInput(e.target.value)}
                    placeholder={t('settings.e2eePassphrasePlaceholder')}
                    className="w-full rounded-xl border border-subtle bg-surface px-3.5 py-2 text-xs text-ink outline-none focus:border-accent"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={hintInput}
                      onChange={(e) => setHintInput(e.target.value)}
                      placeholder="Passphrase hint (optional)"
                      className="flex-1 rounded-xl border border-subtle bg-surface px-3 py-2 text-xs text-ink outline-none focus:border-accent"
                    />
                    <button
                      type="submit"
                      disabled={!passInput}
                      className="rounded-xl bg-accent px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
                    >
                      {t('settings.e2eeSaveKey')}
                    </button>
                  </div>
                </form>
              </div>

              {/* Active Telegram Session & Logout */}
              <div className="rounded-xl border border-subtle bg-card/40 p-4">
                <h3 className="text-xs font-semibold text-ink">
                  {t('settings.accountTitle')}
                </h3>
                {user && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-subtle bg-surface px-3.5 py-3 text-xs">
                    <div>
                      <div className="font-semibold text-ink">
                        {user.firstName} {user.lastName ?? ''}
                        {user.isPremium && (
                          <span className="ms-2 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] text-accent">
                            Premium (4 GB)
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-muted" dir="ltr">
                        {user.username ? `@${user.username}` : user.phone ?? user.id}
                        {dcId ? ` · DC ${dcId}` : ''}
                        {dcPingMs ? ` (${dcPingMs} ms)` : ''}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={loggingOut}
                      onClick={() => void handleLogout()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-400 hover:bg-rose-500/20 disabled:opacity-50"
                    >
                      {loggingOut ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <LogOut className="h-3.5 w-3.5" />
                      )}
                      <span>{t('settings.logout')}</span>
                    </button>
                  </div>
                )}
                <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
                  {t('settings.logoutDesc')}
                </p>
              </div>
            </div>
          )}
        </div>
        {/* Footer Attribution */}
        <div className="border-t border-subtle bg-card/30 px-5 py-2.5 text-center font-mono text-[11px] text-muted">
          {t('app.name')} · {t('app.developedBy')}
        </div>
      </div>
    </div>
  );
}
