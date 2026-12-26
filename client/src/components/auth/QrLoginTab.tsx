import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { KeyRound, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { performQrLogin } from '../../core/telegram/client';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';

interface QrLoginTabProps {
  apiId: number | null;
  apiHash: string | null;
  onSuccess: () => void;
  onRequireCredentials: () => void;
}

export function QrLoginTab({
  apiId,
  apiHash,
  onSuccess,
  onRequireCredentials,
}: QrLoginTabProps) {
  const { t } = useI18n();
  const floodWaitSeconds = useAuthStore((s) => s.floodWaitSeconds);

  const [qrSvgDataUrl, setQrSvgDataUrl] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(30);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [need2fa, setNeed2fa] = useState<boolean>(false);
  const [passwordHint, setPasswordHint] = useState<string>('');
  const [passwordInput, setPasswordInput] = useState<string>('');
  const [submitting2fa, setSubmitting2fa] = useState<boolean>(false);

  const abortRef = useRef<AbortController | null>(null);
  const passwordResolverRef = useRef<((pwd: string) => void) | null>(null);

  const startQrSession = useCallback(async () => {
    if (!apiId || !apiHash) {
      onRequireCredentials();
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setErrorMsg(null);
    setNeed2fa(false);

    try {
      await performQrLogin(apiId, apiHash, {
        signal: controller.signal,
        onQrToken: async (url, expiresSec) => {
          const dataUrl = await QRCode.toDataURL(url, {
            width: 240,
            margin: 1,
            color: { dark: '#09090B', light: '#FFFFFF' },
          });
          if (!controller.signal.aborted) {
            setQrSvgDataUrl(dataUrl);
            const delta = Math.max(5, Math.min(30, expiresSec - Math.floor(Date.now() / 1000)));
            setSecondsLeft(delta);
            setLoading(false);
          }
        },
        onNeed2fa: (hint) => {
          setNeed2fa(true);
          setPasswordHint(hint);
          setSubmitting2fa(false);
          return new Promise<string>((resolve) => {
            passwordResolverRef.current = resolve;
          });
        },
      });

      if (!controller.signal.aborted) {
        onSuccess();
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      const msg = err instanceof Error ? err.message : 'QR login failed';
      if (msg !== 'AUTH_USER_CANCEL') {
        setErrorMsg(msg);
      }
      setLoading(false);
    }
  }, [apiId, apiHash, onRequireCredentials, onSuccess]);

  useEffect(() => {
    if (apiId && apiHash) {
      void startQrSession();
    }
    return () => {
      abortRef.current?.abort();
    };
  }, [apiId, apiHash, startQrSession]);

  useEffect(() => {
    if (!qrSvgDataUrl || need2fa) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [qrSvgDataUrl, need2fa]);

  const handleSubmit2fa = (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordInput.trim() || !passwordResolverRef.current) return;
    setSubmitting2fa(true);
    setErrorMsg(null);
    const resolve = passwordResolverRef.current;
    passwordResolverRef.current = null;
    resolve(passwordInput);
  };

  if (need2fa) {
    return (
      <form onSubmit={handleSubmit2fa} className="space-y-4 py-2">
        <div className="flex items-start gap-2.5 rounded-xl border border-accent/30 bg-accent/10 p-3 text-xs text-ink">
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          <p className="leading-relaxed">{t('auth.qrNeed2fa')}</p>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-muted">
            {t('auth.passwordLabel')}
          </label>
          <input
            type="password"
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            placeholder={t('auth.passwordPlaceholder')}
            autoFocus
            className="w-full rounded-xl border border-subtle bg-card px-3.5 py-2.5 text-sm text-ink outline-none transition-colors focus:border-accent"
          />
          {passwordHint && (
            <p className="mt-1.5 text-xs text-muted">
              {t('auth.passwordHint', { hint: passwordHint })}
            </p>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-400">
            {errorMsg}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting2fa || !passwordInput}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-95 disabled:opacity-50"
        >
          {submitting2fa && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>{submitting2fa ? t('auth.submittingPassword') : t('auth.submitPassword')}</span>
        </button>
      </form>
    );
  }

  return (
    <div className="flex flex-col items-center py-2 text-center">
      <div className="relative flex h-56 w-56 items-center justify-center overflow-hidden rounded-2xl border border-subtle bg-white p-3 shadow-inner">
        {loading && !qrSvgDataUrl ? (
          <div className="flex flex-col items-center gap-2 text-zinc-500">
            <Loader2 className="h-7 w-7 animate-spin text-accent" />
            <span className="text-xs">{t('auth.qrLoading')}</span>
          </div>
        ) : qrSvgDataUrl ? (
          <>
            <img
              src={qrSvgDataUrl}
              alt="Telegram QR Login"
              className="h-full w-full rounded-lg object-contain"
            />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-white shadow-md ring-4 ring-white">
                <ShieldCheck className="h-5 w-5" />
              </div>
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={() => void startQrSession()}
            className="flex flex-col items-center gap-2 text-xs font-medium text-zinc-700 hover:text-accent"
          >
            <RefreshCw className="h-6 w-6" />
            <span>{t('auth.qrRefreshing')}</span>
          </button>
        )}
      </div>

      {/* Countdown progress bar */}
      {qrSvgDataUrl && (
        <div className="mt-3 w-56">
          <div className="h-1 w-full overflow-hidden rounded-full bg-card">
            <div
              className="h-full bg-accent transition-all duration-1000 ease-linear"
              style={{ width: `${Math.max(4, (secondsLeft / 30) * 100)}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted">
            <span className="font-mono tabular-nums">
              {secondsLeft > 0
                ? t('auth.qrExpiresIn', { seconds: secondsLeft })
                : t('auth.qrRefreshing')}
            </span>
            <button
              type="button"
              onClick={() => void startQrSession()}
              className="inline-flex items-center gap-1 text-accent hover:underline"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      <p className="mt-3 max-w-xs text-xs leading-relaxed text-muted">
        {t('auth.qrInstruction')}
      </p>

      {floodWaitSeconds !== null && (
        <div className="mt-3 w-full rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-400">
          {t('auth.floodWait', { seconds: floodWaitSeconds })}
        </div>
      )}

      {errorMsg && (
        <div className="mt-3 w-full rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-400">
          {errorMsg}
        </div>
      )}
    </div>
  );
}
