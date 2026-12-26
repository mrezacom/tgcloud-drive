import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Bot,
  Camera,
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  History,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Network,
  Play,
  Plus,
  RefreshCw,
  ScanSearch,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteManifestSnapshot,
  listManifestSnapshots,
} from '../../core/db/indexedDb';
import {
  applyAutoSortRulesToExistingFiles,
  applyImportedManifest,
  createManualVaultSnapshot,
  exportManifestJson,
  previewAutoSortDryRun,
  previewImportBackupJson,
  saveAutoSortRules,
  saveDigestSettings,
  scanUnindexedChannelFiles,
  switchActiveVaultChannel,
  syncManifestNow,
  type BackupDryRunSummary,
} from '../../core/db/manifestSync';
import type { AutoSortDryRunItem } from '../../core/rules/autoSort';
import { logoutTelegram } from '../../core/telegram/client';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';
import { useDriveStore } from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type {
  AutoSortMatchGroup,
  AutoSortRule,
  DigestSettings,
  ManifestSnapshotRecord,
} from '../../types/drive';
import { formatDate } from '../../utils/format';
import { CutCloudLogo } from '../brand/CutCloudLogo';
import { ProxyStatusPill } from '../auth/ProxyStatusPill';

const MATCH_GROUP_LABELS: Record<AutoSortMatchGroup, string> = {
  images: 'Images',
  videos: 'Videos',
  audio: 'Audio',
  documents: 'Documents & PDF',
  archives: 'Archives',
  encrypted: 'Encrypted (E2EE)',
  any: 'Any File',
};

export function SettingsModal() {
  const { t, language } = useI18n();
  const isSettingsOpen = useDriveStore((s) => s.isSettingsOpen);
  const settingsTab = useDriveStore((s) => s.settingsTab);
  const openSettings = useDriveStore((s) => s.openSettings);
  const closeSettings = useDriveStore((s) => s.closeSettings);

  const vaultChannels = useDriveStore((s) => s.vaultChannels);
  const activeVault = useDriveStore((s) => s.activeVault);
  const syncStatus = useDriveStore((s) => s.syncStatus);
  const folders = useDriveStore((s) => s.folders);
  const autoSortRules = useDriveStore((s) => s.autoSortRules);
  const digestSettings = useDriveStore((s) => s.digestSettings);
  const setDuplicateScannerOpen = useDriveStore((s) => s.setDuplicateScannerOpen);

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
  const botUsername = useSettingsStore((s) => s.botUsername);
  const setBotUsername = useSettingsStore((s) => s.setBotUsername);
  const autoApplyRulesOnUpload = useSettingsStore((s) => s.autoApplyRulesOnUpload);
  const setAutoApplyRulesOnUpload = useSettingsStore((s) => s.setAutoApplyRulesOnUpload);

  const [scanning, setScanning] = useState(false);
  const [scanResultMsg, setScanResultMsg] = useState<string | null>(null);
  const [switchingVault, setSwitchingVault] = useState(false);
  const [passInput, setPassInput] = useState('');
  const [hintInput, setHintInput] = useState(e2eePassphraseHint);
  const [loggingOut, setLoggingOut] = useState(false);

  // Snapshots & dry-run backup restore
  const [snapshots, setSnapshots] = useState<ManifestSnapshotRecord[]>([]);
  const [creatingSnap, setCreatingSnap] = useState(false);
  const [backupPreview, setBackupPreview] = useState<BackupDryRunSummary | null>(null);
  const [restoringBackup, setRestoringBackup] = useState(false);

  // Auto-Sort rule builder + dry-run
  const [ruleName, setRuleName] = useState('');
  const [ruleGroup, setRuleGroup] = useState<AutoSortMatchGroup>('videos');
  const [ruleMinMB, setRuleMinMB] = useState('');
  const [ruleMaxMB, setRuleMaxMB] = useState('');
  const [ruleTargetFolderId, setRuleTargetFolderId] = useState('');
  const [ruleTargetFolderName, setRuleTargetFolderName] = useState('');
  const [dryRunPlan, setDryRunPlan] = useState<AutoSortDryRunItem[] | null>(null);
  const [applyingRules, setApplyingRules] = useState(false);

  const importInputRef = useRef<HTMLInputElement | null>(null);

  const activeFolders = useMemo(
    () => folders.filter((f) => !f.trashed).sort((a, b) => a.name.localeCompare(b.name)),
    [folders]
  );

  const refreshSnapshots = async () => {
    const list = await listManifestSnapshots();
    setSnapshots(list);
  };

  useEffect(() => {
    if (isSettingsOpen && settingsTab === 'vault') {
      void refreshSnapshots();
    }
  }, [isSettingsOpen, settingsTab]);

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
      const summary = previewImportBackupJson(text);
      setBackupPreview(summary);
      setScanResultMsg(null);
    } catch (err) {
      setScanResultMsg(err instanceof Error ? err.message : 'Invalid JSON');
    } finally {
      e.target.value = '';
    }
  };

  const handleCreateSnapshot = async () => {
    setCreatingSnap(true);
    setScanResultMsg(null);
    try {
      await createManualVaultSnapshot(true);
      await refreshSnapshots();
      setScanResultMsg(t('common.success'));
    } catch (err) {
      setScanResultMsg(err instanceof Error ? err.message : 'Snapshot failed');
    } finally {
      setCreatingSnap(false);
    }
  };

  const handleConfirmBackupRestore = async () => {
    if (!backupPreview) return;
    setRestoringBackup(true);
    try {
      await applyImportedManifest(backupPreview.manifest);
      setBackupPreview(null);
      await refreshSnapshots();
      setScanResultMsg(t('common.success'));
    } catch (err) {
      setScanResultMsg(err instanceof Error ? err.message : 'Restore failed');
    } finally {
      setRestoringBackup(false);
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = ruleName.trim() || MATCH_GROUP_LABELS[ruleGroup];
    const minMB = Number(ruleMinMB);
    const maxMB = Number(ruleMaxMB);
    const minSizeBytes =
      Number.isFinite(minMB) && minMB > 0 ? Math.round(minMB * 1024 * 1024) : undefined;
    const maxSizeBytes =
      Number.isFinite(maxMB) && maxMB > 0 ? Math.round(maxMB * 1024 * 1024) : undefined;

    const chosenFolder = activeFolders.find((f) => f.id === ruleTargetFolderId);
    const customFolderName = ruleTargetFolderName.trim();
    if (!chosenFolder && !customFolderName) return;

    const newRule: AutoSortRule = {
      id: crypto.randomUUID(),
      name: trimmedName,
      matchGroup: ruleGroup,
      minSizeBytes,
      maxSizeBytes,
      targetFolderId: chosenFolder ? chosenFolder.id : null,
      targetFolderName: chosenFolder ? chosenFolder.name : customFolderName,
      autoCreateFolder: !chosenFolder,
      enabled: true,
    };

    await saveAutoSortRules([...autoSortRules, newRule]);
    setRuleName('');
    setRuleMinMB('');
    setRuleMaxMB('');
    setRuleTargetFolderId('');
    setRuleTargetFolderName('');
    setDryRunPlan(null);
  };

  const handleToggleRule = async (id: string) => {
    const updated = autoSortRules.map((r) =>
      r.id === id ? { ...r, enabled: !r.enabled } : r
    );
    await saveAutoSortRules(updated);
    setDryRunPlan(null);
  };

  const handleDeleteRule = async (id: string) => {
    await saveAutoSortRules(autoSortRules.filter((r) => r.id !== id));
    setDryRunPlan(null);
  };

  const handleDryRunRules = () => {
    setDryRunPlan(previewAutoSortDryRun());
  };

  const handleApplyRulesNow = async () => {
    setApplyingRules(true);
    try {
      await applyAutoSortRulesToExistingFiles();
      setDryRunPlan(null);
    } finally {
      setApplyingRules(false);
    }
  };

  const handleDigestUpdate = async (patch: Partial<DigestSettings>) => {
    await saveDigestSettings({
      ...digestSettings,
      ...patch,
    });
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
        <div className="flex flex-wrap gap-1 border-b border-subtle bg-card/40 px-5 pt-2">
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
            onClick={() => openSettings('rules')}
            className={`inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors ${
              settingsTab === 'rules'
                ? 'border-accent text-accent'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{t('settings.rulesTab')}</span>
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

              <div className="rounded-xl border border-subtle bg-card/40 p-4">
                <label className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-ink">
                  <Bot className="h-3.5 w-3.5 text-accent" />
                  <span>{t('settings.botUsernameLabel')}</span>
                </label>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-muted" dir="ltr">
                    @
                  </span>
                  <input
                    type="text"
                    value={botUsername}
                    onChange={(e) => setBotUsername(e.target.value)}
                    placeholder={t('settings.botUsernamePlaceholder')}
                    dir="ltr"
                    className="w-full rounded-xl border border-subtle bg-surface px-3 py-2 font-mono text-xs text-ink outline-none focus:border-accent"
                  />
                </div>
              </div>
            </>
          )}

          {settingsTab === 'rules' && (
            <div className="space-y-5">
              {/* Auto-Sort Rules */}
              <div className="space-y-4 rounded-xl border border-subtle bg-card/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-xs font-semibold text-ink">
                    <Sparkles className="h-3.5 w-3.5 text-accent" />
                    <span>{t('settings.autoSortTitle')}</span>
                  </h3>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-ink">
                    <input
                      type="checkbox"
                      checked={autoApplyRulesOnUpload}
                      onChange={(e) => setAutoApplyRulesOnUpload(e.target.checked)}
                      className="rounded accent-accent"
                    />
                    <span>{t('settings.autoSortOnUpload')}</span>
                  </label>
                </div>

                {/* New rule form */}
                <form
                  onSubmit={(e) => void handleAddRule(e)}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-subtle bg-surface p-3 sm:grid-cols-2"
                >
                  <input
                    type="text"
                    value={ruleName}
                    onChange={(e) => setRuleName(e.target.value)}
                    placeholder={t('settings.ruleNamePlaceholder')}
                    className="rounded-lg border border-subtle bg-card px-3 py-2 text-xs text-ink outline-none focus:border-accent"
                  />
                  <select
                    value={ruleGroup}
                    onChange={(e) => setRuleGroup(e.target.value as AutoSortMatchGroup)}
                    className="rounded-lg border border-subtle bg-card px-3 py-2 text-xs text-ink outline-none focus:border-accent"
                  >
                    {(Object.keys(MATCH_GROUP_LABELS) as AutoSortMatchGroup[]).map((g) => (
                      <option key={g} value={g}>
                        {MATCH_GROUP_LABELS[g]}
                      </option>
                    ))}
                  </select>

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={ruleMinMB}
                      onChange={(e) => setRuleMinMB(e.target.value)}
                      placeholder={t('settings.ruleMinMB')}
                      className="rounded-lg border border-subtle bg-card px-2.5 py-2 text-xs text-ink outline-none focus:border-accent"
                    />
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={ruleMaxMB}
                      onChange={(e) => setRuleMaxMB(e.target.value)}
                      placeholder={t('settings.ruleMaxMB')}
                      className="rounded-lg border border-subtle bg-card px-2.5 py-2 text-xs text-ink outline-none focus:border-accent"
                    />
                  </div>

                  <div className="flex gap-2">
                    <select
                      value={ruleTargetFolderId}
                      onChange={(e) => {
                        setRuleTargetFolderId(e.target.value);
                        if (e.target.value) setRuleTargetFolderName('');
                      }}
                      className="min-w-0 flex-1 rounded-lg border border-subtle bg-card px-2.5 py-2 text-xs text-ink outline-none focus:border-accent"
                    >
                      <option value="">-- Custom folder --</option>
                      {activeFolders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {!ruleTargetFolderId && (
                    <input
                      type="text"
                      value={ruleTargetFolderName}
                      onChange={(e) => setRuleTargetFolderName(e.target.value)}
                      placeholder={t('settings.ruleFolderPlaceholder')}
                      className="rounded-lg border border-subtle bg-card px-3 py-2 text-xs text-ink outline-none focus:border-accent sm:col-span-2"
                    />
                  )}

                  <div className="flex justify-end sm:col-span-2">
                    <button
                      type="submit"
                      disabled={!ruleTargetFolderId && !ruleTargetFolderName.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{t('settings.addRule')}</span>
                    </button>
                  </div>
                </form>

                {/* Existing Rules */}
                {autoSortRules.length > 0 && (
                  <div className="space-y-1.5">
                    {autoSortRules.map((rule) => (
                      <div
                        key={rule.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-3 py-2 text-xs"
                      >
                        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={rule.enabled}
                            onChange={() => void handleToggleRule(rule.id)}
                            className="rounded accent-accent"
                          />
                          <div className="min-w-0">
                            <div className="truncate font-medium text-ink">
                              {rule.name}
                            </div>
                            <div className="truncate font-mono text-[10px] text-muted" dir="ltr">
                              {rule.matchGroup}
                              {rule.minSizeBytes
                                ? ` >= ${Math.round(rule.minSizeBytes / 1048576)}MB`
                                : ''}
                              {rule.maxSizeBytes
                                ? ` <= ${Math.round(rule.maxSizeBytes / 1048576)}MB`
                                : ''}
                              {` -> ${rule.targetFolderName ?? rule.targetFolderId ?? 'Folder'}`}
                            </div>
                          </div>
                        </label>
                        <button
                          type="button"
                          onClick={() => void handleDeleteRule(rule.id)}
                          className="rounded-lg p-1.5 text-muted hover:bg-card hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Dry-Run Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={autoSortRules.length === 0}
                    onClick={handleDryRunRules}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-accent/50 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5 text-accent" />
                    <span>{t('settings.dryRunRules')}</span>
                  </button>

                  {dryRunPlan && dryRunPlan.length > 0 && (
                    <button
                      type="button"
                      disabled={applyingRules}
                      onClick={() => void handleApplyRulesNow()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-medium text-white disabled:opacity-50"
                    >
                      {applyingRules && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>
                        {t('settings.applyRules', { count: dryRunPlan.length })}
                      </span>
                    </button>
                  )}
                </div>

                {dryRunPlan && (
                  <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-subtle bg-surface p-2.5 text-xs">
                    {dryRunPlan.length === 0 ? (
                      <div className="text-muted">{t('settings.noRuleMatches')}</div>
                    ) : (
                      dryRunPlan.map((item) => (
                        <div
                          key={item.file.id}
                          className="flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="truncate font-medium text-ink">
                            {item.file.name}
                          </span>
                          <span className="shrink-0 font-mono text-accent">
                            → {item.targetFolderName}
                            {item.willCreateFolder ? ' (+)' : ''}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Bot Periodic Digest */}
              <div className="space-y-3 rounded-xl border border-subtle bg-card/40 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="flex items-center gap-2 text-xs font-semibold text-ink">
                      <BellRing className="h-3.5 w-3.5 text-accent" />
                      <span>{t('settings.digestTitle')}</span>
                    </h3>
                    <p className="mt-1 text-[11px] text-muted">
                      {t('settings.digestDesc')}
                    </p>
                  </div>
                  <label className="relative inline-flex cursor-pointer items-center">
                    <input
                      type="checkbox"
                      checked={digestSettings.enabled}
                      onChange={(e) =>
                        void handleDigestUpdate({ enabled: e.target.checked })
                      }
                      className="peer sr-only"
                    />
                    <div className="h-5 w-9 rounded-full bg-subtle after:absolute after:start-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-all peer-checked:bg-accent peer-checked:after:translate-x-4 rtl:peer-checked:after:-translate-x-4" />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg border border-subtle bg-surface p-0.5 text-xs">
                    {(['weekly', 'monthly'] as const).map((interval) => (
                      <button
                        key={interval}
                        type="button"
                        onClick={() => void handleDigestUpdate({ interval })}
                        className={`rounded-md px-3 py-1 font-medium transition-colors ${
                          digestSettings.interval === interval
                            ? 'bg-accent text-white'
                            : 'text-muted hover:text-ink'
                        }`}
                      >
                        {interval === 'weekly'
                          ? t('settings.digestWeekly')
                          : t('settings.digestMonthly')}
                      </button>
                    ))}
                  </div>

                  {digestSettings.lastSentAt && (
                    <span className="font-mono text-[11px] text-muted">
                      {formatDate(digestSettings.lastSentAt, language)}
                    </span>
                  )}
                </div>
              </div>
            </div>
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

              {/* Backup Restore Dry-Run Diff Preview */}
              {backupPreview && (
                <div className="space-y-3 rounded-xl border border-accent/40 bg-accent/10 p-4 text-xs">
                  <div className="font-semibold text-ink">
                    {t('settings.backupPreviewTitle')}
                  </div>
                  <p className="text-muted">
                    {t('settings.backupPreviewSummary', {
                      version: backupPreview.sourceVersion,
                      inFiles: backupPreview.incomingFilesCount,
                      inFolders: backupPreview.incomingFoldersCount,
                      addFiles: backupPreview.filesAdded,
                      remFiles: backupPreview.filesRemoved,
                    })}
                  </p>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setBackupPreview(null)}
                      className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-ink"
                    >
                      {t('modals.cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={restoringBackup}
                      onClick={() => void handleConfirmBackupRestore()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                    >
                      {restoringBackup && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      <span>{t('settings.confirmRestore')}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Local Manifest Snapshots */}
              <div className="rounded-xl border border-subtle bg-card/40 p-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-xs font-semibold text-ink">
                    <History className="h-3.5 w-3.5 text-accent" />
                    <span>{t('settings.snapshotsTitle')}</span>
                  </h3>
                  <button
                    type="button"
                    disabled={creatingSnap}
                    onClick={() => void handleCreateSnapshot()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:border-accent/50 disabled:opacity-50"
                  >
                    {creatingSnap ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Camera className="h-3 w-3 text-accent" />
                    )}
                    <span>{t('settings.createSnapshot')}</span>
                  </button>
                </div>

                {snapshots.length === 0 ? (
                  <p className="text-[11px] text-muted">{t('settings.noSnapshots')}</p>
                ) : (
                  <div className="max-h-44 space-y-1.5 overflow-y-auto">
                    {snapshots.map((snap) => (
                      <div
                        key={snap.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-subtle bg-surface px-3 py-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-ink">
                            {formatDate(snap.createdAt, language)} · {snap.reason}
                          </div>
                          <div className="font-mono text-[10px] text-muted">
                            {snap.filesCount} files · {snap.foldersCount} folders
                            {snap.vaultBackupMessageId
                              ? ` · msg #${snap.vaultBackupMessageId}`
                              : ''}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                setBackupPreview(previewImportBackupJson(snap.manifestJson));
                              } catch (err) {
                                setScanResultMsg(
                                  err instanceof Error ? err.message : 'Invalid snapshot'
                                );
                              }
                            }}
                            className="rounded-md border border-subtle px-2 py-1 text-[10px] font-medium text-accent hover:bg-card"
                          >
                            {t('settings.restoreSnapshot')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void deleteManifestSnapshot(snap.id).then(refreshSnapshots);
                            }}
                            className="rounded-md p-1 text-muted hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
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
                  onClick={() => {
                    closeSettings();
                    setDuplicateScannerOpen(true);
                  }}
                  className="flex items-center justify-center gap-2 rounded-xl border border-subtle bg-card px-4 py-2.5 text-xs font-medium text-ink hover:border-accent/50"
                >
                  <ScanSearch className="h-3.5 w-3.5 text-amber-400" />
                  <span>{t('duplicates.scanButton')}</span>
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
        <div className="flex items-center justify-center gap-2 border-t border-subtle bg-card/30 px-5 py-2.5 text-center font-mono text-[11px] text-muted">
          <CutCloudLogo className="h-3.5 w-3.5 text-ink" />
          <span>
            {t('app.name')} · {t('app.developedBy')} · {t('app.aiCollaboration')}
          </span>
        </div>
      </div>
    </div>
  );
}
