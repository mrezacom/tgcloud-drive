import { useEffect, useState } from 'react';
import {
  ChevronDown,
  Key,
  Languages,
  Moon,
  QrCode,
  Smartphone,
  Sun,
} from 'lucide-react';
import { CutCloudLogo } from '../brand/CutCloudLogo';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { PhoneLoginTab } from './PhoneLoginTab';
import { ProxyStatusPill } from './ProxyStatusPill';
import { QrLoginTab } from './QrLoginTab';

interface AuthScreenProps {
  onAuthenticated: () => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const { t, language, toggleLanguage } = {
    ...useI18n(),
    toggleLanguage: useSettingsStore((s) => s.toggleLanguage),
  };
  const theme = useSettingsStore((s) => s.theme);
  const toggleTheme = useSettingsStore((s) => s.toggleTheme);
  const serverConfig = useSettingsStore((s) => s.serverConfig);

  const storeApiId = useAuthStore((s) => s.apiId);
  const storeApiHash = useAuthStore((s) => s.apiHash);
  const setCredentials = useAuthStore((s) => s.setCredentials);

  const [tab, setTab] = useState<'qr' | 'phone'>('qr');
  const [apiIdInput, setApiIdInput] = useState<string>(
    storeApiId ? String(storeApiId) : ''
  );
  const [apiHashInput, setApiHashInput] = useState<string>(storeApiHash ?? '');
  const [credentialsOpen, setCredentialsOpen] = useState<boolean>(
    !(storeApiId && storeApiHash)
  );
  const [credentialWarning, setCredentialWarning] = useState<boolean>(false);

  useEffect(() => {
    if (storeApiId && !apiIdInput) setApiIdInput(String(storeApiId));
    if (storeApiHash && !apiHashInput) setApiHashInput(storeApiHash);
  }, [storeApiId, storeApiHash, apiIdInput, apiHashInput]);

  const parsedApiId = Number.parseInt(apiIdInput.trim(), 10);
  const effectiveApiId = Number.isInteger(parsedApiId) && parsedApiId > 0 ? parsedApiId : null;
  const effectiveApiHash = apiHashInput.trim() || null;

  const isPreconfigured = Boolean(
    serverConfig?.defaultApiId && serverConfig?.defaultApiHash
  );

  const handleCredentialChange = (nextId: string, nextHash: string) => {
    setApiIdInput(nextId);
    setApiHashInput(nextHash);
    const idNum = Number.parseInt(nextId.trim(), 10);
    setCredentials(
      Number.isInteger(idNum) && idNum > 0 ? idNum : null,
      nextHash.trim() || null
    );
    if (nextId.trim() && nextHash.trim()) {
      setCredentialWarning(false);
    }
  };

  const handleRequireCredentials = () => {
    setCredentialsOpen(true);
    setCredentialWarning(true);
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-canvas px-4 py-8 text-ink">
      {/* Subtle atmospheric glow */}
      <div className="pointer-events-none absolute -top-40 start-1/2 h-96 w-[38rem] -translate-x-1/2 rounded-full bg-accent/15 blur-3xl rtl:translate-x-1/2" />
      <div className="pointer-events-none absolute -bottom-40 end-1/4 h-80 w-80 rounded-full bg-transfer/10 blur-3xl" />

      {/* Top corner toggles */}
      <div className="absolute end-5 top-5 flex items-center gap-2">
        <button
          type="button"
          onClick={toggleLanguage}
          className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-surface/80 px-3 py-1.5 text-xs font-medium text-ink backdrop-blur-md transition-colors hover:border-accent/50"
        >
          <Languages className="h-3.5 w-3.5 text-accent" />
          <span>{language === 'fa' ? 'EN' : 'فارسی'}</span>
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={t('topbar.themeToggle')}
          className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-subtle bg-surface/80 text-muted backdrop-blur-md transition-colors hover:border-accent/50 hover:text-ink"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      {/* Centered Glassmorphic Auth Card */}
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-subtle bg-surface/85 p-6 shadow-2xl backdrop-blur-xl sm:p-7">
        {/* Header */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-13 w-13 items-center justify-center rounded-2xl bg-[#0B0F17] text-[#F8FAFC] ring-1 ring-white/10">
            <CutCloudLogo className="h-8 w-8" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">
            {t('auth.title')}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-muted">
            {t('auth.subtitle')}
          </p>
        </div>

        {/* Auth method tabs */}
        <div className="mb-5 grid grid-cols-2 rounded-xl border border-subtle bg-card/80 p-1">
          <button
            type="button"
            onClick={() => setTab('qr')}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition-all ${
              tab === 'qr'
                ? 'bg-surface text-ink shadow-sm ring-1 ring-subtle'
                : 'text-muted hover:text-ink'
            }`}
          >
            <QrCode className="h-4 w-4 text-accent" />
            <span>{t('auth.qrTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('phone')}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition-all ${
              tab === 'phone'
                ? 'bg-surface text-ink shadow-sm ring-1 ring-subtle'
                : 'text-muted hover:text-ink'
            }`}
          >
            <Smartphone className="h-4 w-4 text-accent" />
            <span>{t('auth.phoneTab')}</span>
          </button>
        </div>

        {/* Active Login Method */}
        {tab === 'qr' ? (
          <QrLoginTab
            apiId={effectiveApiId}
            apiHash={effectiveApiHash}
            onSuccess={onAuthenticated}
            onRequireCredentials={handleRequireCredentials}
          />
        ) : (
          <PhoneLoginTab
            apiId={effectiveApiId}
            apiHash={effectiveApiHash}
            onSuccess={onAuthenticated}
            onRequireCredentials={handleRequireCredentials}
          />
        )}

        {/* API Credentials Accordion */}
        <div className="mt-5 rounded-xl border border-subtle bg-card/50">
          <button
            type="button"
            onClick={() => setCredentialsOpen((v) => !v)}
            className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-ink"
          >
            <div className="flex items-center gap-2">
              <Key className="h-3.5 w-3.5 text-accent" />
              <span>{t('auth.apiCredentials')}</span>
              {isPreconfigured && (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                  {t('auth.apiConfiguredBadge')}
                </span>
              )}
            </div>
            <ChevronDown
              className={`h-4 w-4 text-muted transition-transform ${
                credentialsOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {credentialsOpen && (
            <div className="space-y-3 border-t border-subtle px-3.5 py-3">
              <p className="text-[11px] leading-relaxed text-muted">
                {t('auth.apiHelp')}
              </p>

              {credentialWarning && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-400">
                  {t('auth.apiRequired')}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-muted">
                    {t('auth.apiId')}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={apiIdInput}
                    onChange={(e) => handleCredentialChange(e.target.value, apiHashInput)}
                    placeholder="12345678"
                    className="w-full rounded-lg border border-subtle bg-surface px-2.5 py-1.5 font-mono text-xs text-ink outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-muted">
                    {t('auth.apiHash')}
                  </label>
                  <input
                    type="password"
                    dir="ltr"
                    value={apiHashInput}
                    onChange={(e) => handleCredentialChange(apiIdInput, e.target.value)}
                    placeholder="a1b2c3d4..."
                    className="w-full rounded-lg border border-subtle bg-surface px-2.5 py-1.5 font-mono text-xs text-ink outline-none focus:border-accent"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Connection & Proxy Diagnostics Bar */}
        <div className="mt-4">
          <ProxyStatusPill />
        </div>
      </div>

      <footer className="relative z-10 mt-5 text-center font-mono text-[11px] text-muted/80">
        {t('app.name')} · {t('app.developedBy')} · {t('app.aiCollaboration')}
      </footer>
    </div>
  );
}
