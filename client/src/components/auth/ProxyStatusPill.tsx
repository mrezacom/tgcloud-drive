import { Activity, CheckCircle2, Globe, Loader2, ShieldAlert, ShieldCheck, Waypoints } from 'lucide-react';
import { reconnectWithCurrentMode } from '../../core/telegram/client';
import { useI18n } from '../../i18n';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { ConnectionMode } from '../../types/settings';

interface ProxyStatusPillProps {
  compact?: boolean;
}

export function ProxyStatusPill({ compact = false }: ProxyStatusPillProps) {
  const { t } = useI18n();
  const connectionMode = useSettingsStore((s) => s.connectionMode);
  const setConnectionMode = useSettingsStore((s) => s.setConnectionMode);
  const serverConfig = useSettingsStore((s) => s.serverConfig);
  const proxyHealth = useSettingsStore((s) => s.proxyHealth);
  const proxyChecking = useSettingsStore((s) => s.proxyChecking);
  const checkProxyHealth = useSettingsStore((s) => s.checkProxyHealth);

  const handleModeChange = async (mode: ConnectionMode) => {
    if (mode === connectionMode) return;
    setConnectionMode(mode, true);
    await reconnectWithCurrentMode();
  };

  const socksHost = proxyHealth?.host ?? serverConfig?.socks5Host ?? '127.0.0.1';
  const socksPort = proxyHealth?.port ?? serverConfig?.socks5Port ?? 10808;

  if (compact) {
    return (
      <div className="flex items-center gap-1.5 rounded-lg border border-subtle bg-card/80 p-1">
        <button
          type="button"
          onClick={() => void handleModeChange('direct')}
          className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
            connectionMode === 'direct'
              ? 'bg-accent text-white shadow-xs'
              : 'text-muted hover:text-ink'
          }`}
        >
          <Globe className="h-3.5 w-3.5" />
          <span>{t('proxy.direct')}</span>
        </button>
        <button
          type="button"
          onClick={() => void handleModeChange('bridge')}
          className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
            connectionMode === 'bridge'
              ? 'bg-accent text-white shadow-xs'
              : 'text-muted hover:text-ink'
          }`}
        >
          <Waypoints className="h-3.5 w-3.5" />
          <span>{t('proxy.bridge')}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-subtle bg-card/60 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-subtle bg-surface p-0.5">
          <button
            type="button"
            onClick={() => void handleModeChange('direct')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${
              connectionMode === 'direct'
                ? 'bg-accent text-white shadow-sm'
                : 'text-muted hover:text-ink'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            <span>{t('proxy.direct')}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleModeChange('bridge')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${
              connectionMode === 'bridge'
                ? 'bg-accent text-white shadow-sm'
                : 'text-muted hover:text-ink'
            }`}
          >
            <Waypoints className="h-3.5 w-3.5" />
            <span>{t('proxy.bridge')}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void checkProxyHealth()}
          disabled={proxyChecking}
          className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent/50 hover:bg-card disabled:opacity-60"
        >
          {proxyChecking ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-transfer" />
          ) : (
            <Activity className="h-3.5 w-3.5 text-accent" />
          )}
          <span>{proxyChecking ? t('proxy.testing') : t('proxy.testHealth')}</span>
        </button>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-muted">
        {connectionMode === 'direct' ? t('proxy.directDesc') : t('proxy.bridgeDesc')}
      </p>

      {connectionMode === 'bridge' && (
        <div className="mt-2 flex items-center gap-2 font-mono text-[11px] text-muted">
          <span className="rounded bg-surface px-1.5 py-0.5 text-ink/90">
            socks5h://{socksHost}:{socksPort}
          </span>
        </div>
      )}

      {proxyHealth && (
        <div
          className={`mt-2.5 flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
            proxyHealth.ok
              ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400'
              : proxyHealth.proxyReachable
              ? 'border-amber-500/25 bg-amber-500/10 text-amber-400'
              : 'border-rose-500/25 bg-rose-500/10 text-rose-400'
          }`}
        >
          {proxyHealth.ok ? (
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          ) : proxyHealth.proxyReachable ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
              <span>
                {proxyHealth.ok
                  ? t('proxy.healthy')
                  : proxyHealth.proxyReachable
                  ? t('proxy.proxyOnly')
                  : t('proxy.unreachable')}
              </span>
              {proxyHealth.latencyMs !== null && (
                <span className="font-mono text-[11px] tabular-nums">
                  {t('proxy.latency', { ms: proxyHealth.latencyMs })}
                </span>
              )}
            </div>
            {proxyHealth.error && (
              <p className="mt-1 text-[11px] leading-relaxed opacity-90" dir="ltr">
                {proxyHealth.error}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
