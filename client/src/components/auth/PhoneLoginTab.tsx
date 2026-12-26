import { useState } from 'react';
import { ArrowLeft, KeyRound, Loader2, Phone, Shield } from 'lucide-react';
import {
  sendPhoneVerificationCode,
  verifyPhoneOtpCode,
  verifyTwoFactorPassword,
} from '../../core/telegram/client';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';

interface PhoneLoginTabProps {
  apiId: number | null;
  apiHash: string | null;
  onSuccess: () => void;
  onRequireCredentials: () => void;
}

type Step = 'phone' | 'otp' | '2fa';

export function PhoneLoginTab({
  apiId,
  apiHash,
  onSuccess,
  onRequireCredentials,
}: PhoneLoginTabProps) {
  const { t } = useI18n();
  const floodWaitSeconds = useAuthStore((s) => s.floodWaitSeconds);

  const [step, setStep] = useState<Step>('phone');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [phoneCodeHash, setPhoneCodeHash] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [password, setPassword] = useState('');
  const [passwordHint, setPasswordHint] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiId || !apiHash) {
      onRequireCredentials();
      return;
    }
    const cleanPhone = phoneNumber.trim();
    if (!cleanPhone) return;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await sendPhoneVerificationCode(apiId, apiHash, cleanPhone);
      setPhoneCodeHash(res.phoneCodeHash);
      setStep('otp');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed sending Telegram code');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiId || !apiHash || !otpCode.trim()) return;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await verifyPhoneOtpCode(
        apiId,
        apiHash,
        phoneNumber.trim(),
        phoneCodeHash,
        otpCode.trim()
      );
      if (res.needsPassword) {
        setPasswordHint(res.hint);
        setStep('2fa');
      } else {
        onSuccess();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiId || !apiHash || !password) return;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await verifyTwoFactorPassword(apiId, apiHash, password);
      onSuccess();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Incorrect 2FA password');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="py-2">
      {step === 'phone' && (
        <form onSubmit={handleSendCode} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted">
              {t('auth.phoneLabel')}
            </label>
            <div className="relative">
              <Phone className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="tel"
                dir="ltr"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder={t('auth.phonePlaceholder')}
                required
                className="w-full rounded-xl border border-subtle bg-card py-2.5 ps-10 pe-3.5 font-mono text-sm text-ink outline-none transition-colors focus:border-accent"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-400">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !phoneNumber.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-95 disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{submitting ? t('auth.sendingCode') : t('auth.sendCode')}</span>
          </button>
        </form>
      )}

      {step === 'otp' && (
        <form onSubmit={handleVerifyOtp} className="space-y-4">
          <button
            type="button"
            onClick={() => {
              setStep('phone');
              setErrorMsg(null);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
            <span>{t('auth.changePhone')}</span>
          </button>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted">
              {t('auth.otpLabel')}
            </label>
            <div className="relative">
              <Shield className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder={t('auth.otpPlaceholder')}
                autoFocus
                required
                className="w-full rounded-xl border border-subtle bg-card py-2.5 ps-10 pe-3.5 font-mono text-base tracking-widest text-ink outline-none transition-colors focus:border-accent"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-400">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !otpCode.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-95 disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{submitting ? t('auth.verifyingCode') : t('auth.verifyCode')}</span>
          </button>
        </form>
      )}

      {step === '2fa' && (
        <form onSubmit={handleVerify2fa} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted">
              {t('auth.passwordLabel')}
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('auth.passwordPlaceholder')}
                autoFocus
                required
                className="w-full rounded-xl border border-subtle bg-card py-2.5 ps-10 pe-3.5 text-sm text-ink outline-none transition-colors focus:border-accent"
              />
            </div>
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
            disabled={submitting || !password}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-95 disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{submitting ? t('auth.submittingPassword') : t('auth.submitPassword')}</span>
          </button>
        </form>
      )}

      {floodWaitSeconds !== null && (
        <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-400">
          {t('auth.floodWait', { seconds: floodWaitSeconds })}
        </div>
      )}
    </div>
  );
}
