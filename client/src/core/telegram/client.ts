import bigInt from 'big-integer';
import { Api, TelegramClient, errors } from 'telegram';
import { computeCheck } from 'telegram/Password';
import { StringSession } from 'telegram/sessions';
import { useAuthStore, type TelegramUserProfile } from '../../store/useAuthStore';
import { useDriveStore } from '../../store/useDriveStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import {
  clearDriveDatabase,
  deleteSessionValue,
  getSessionValue,
  setSessionValue,
} from '../db/indexedDb';
import { installWebSocketInterceptor, setBridgeMode } from './wsInterceptor';

const SESSION_STORAGE_KEY = 'string_session';
const API_ID_STORAGE_KEY = 'api_id';
const API_HASH_STORAGE_KEY = 'api_hash';

let activeClient: TelegramClient | null = null;
let peerCache = new Map<string, Api.TypeInputPeer>();

export function getTelegramClient(): TelegramClient | null {
  return activeClient;
}

export function registerPeerEntity(chatId: string, peer: Api.TypeInputPeer): void {
  peerCache.set(chatId, peer);
}

export async function resolvePeerEntity(chatId: string): Promise<string | Api.TypeInputPeer> {
  if (chatId === 'me') return 'me';
  const cached = peerCache.get(chatId);
  if (cached) return cached;

  const client = activeClient;
  if (!client) {
    throw new Error('Telegram client is not connected.');
  }

  try {
    const inputPeer = await client.getInputEntity(bigInt(chatId));
    peerCache.set(chatId, inputPeer);
    return inputPeer;
  } catch {
    // Warm cache from dialogs and retry
    const dialogs = await client.getDialogs({ limit: 100 });
    for (const d of dialogs) {
      if (d.id !== undefined) {
        peerCache.set(d.id.toString(), d.inputEntity);
      }
    }
    const afterWarm = peerCache.get(chatId);
    if (afterWarm) return afterWarm;
    throw new Error(`Could not resolve Telegram vault peer "${chatId}".`);
  }
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function extractUserProfile(user: Api.TypeUser): TelegramUserProfile {
  if (user instanceof Api.User) {
    return {
      id: user.id.toString(),
      firstName: user.firstName ?? 'Telegram',
      lastName: user.lastName ?? undefined,
      username: user.username ?? undefined,
      phone: user.phone ?? undefined,
      isPremium: Boolean(user.premium),
    };
  }
  return {
    id: '0',
    firstName: 'Telegram User',
  };
}

export async function withFloodWaitRetry<T>(
  operation: () => Promise<T>,
  maxRetries = 3
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err) {
      const waitSeconds =
        err instanceof errors.FloodWaitError
          ? err.seconds
          : typeof (err as { seconds?: unknown })?.seconds === 'number' &&
            String((err as Error).message).includes('FLOOD')
          ? (err as { seconds: number }).seconds
          : null;

      if (waitSeconds !== null && attempt < maxRetries) {
        attempt++;
        const authStore = useAuthStore.getState();
        for (let rem = waitSeconds; rem > 0; rem--) {
          authStore.setFloodWaitSeconds(rem);
          await new Promise((r) => setTimeout(r, 1000));
        }
        authStore.setFloodWaitSeconds(null);
        continue;
      }
      throw err;
    }
  }
}

function buildClientOptions() {
  return {
    connectionRetries: 5,
    retryDelay: 1000,
    autoReconnect: true,
    useWSS: true,
    deviceModel: 'TGCloud Drive Web',
    systemVersion:
      typeof navigator !== 'undefined' ? navigator.platform || 'Browser' : 'Browser',
    appVersion: '1.0.0',
    floodSleepThreshold: 15,
  };
}

export async function saveCredentialsAndSession(
  apiId: number,
  apiHash: string,
  stringSession: string
): Promise<void> {
  await Promise.all([
    setSessionValue(API_ID_STORAGE_KEY, String(apiId)),
    setSessionValue(API_HASH_STORAGE_KEY, apiHash),
    setSessionValue(SESSION_STORAGE_KEY, stringSession),
  ]);
  const auth = useAuthStore.getState();
  auth.setCredentials(apiId, apiHash);
  auth.setStringSession(stringSession);
}

export async function loadStoredCredentials(): Promise<{
  apiId: number | null;
  apiHash: string | null;
  stringSession: string;
}> {
  const [rawId, rawHash, rawSession] = await Promise.all([
    getSessionValue(API_ID_STORAGE_KEY),
    getSessionValue(API_HASH_STORAGE_KEY),
    getSessionValue(SESSION_STORAGE_KEY),
  ]);

  const parsedId = rawId ? Number.parseInt(rawId, 10) : NaN;
  return {
    apiId: Number.isInteger(parsedId) && parsedId > 0 ? parsedId : null,
    apiHash: rawHash && rawHash.trim() ? rawHash.trim() : null,
    stringSession: rawSession ?? '',
  };
}

export async function disconnectClient(): Promise<void> {
  if (activeClient) {
    try {
      await activeClient.disconnect();
    } catch {
      // ignore disconnect errors
    }
    activeClient = null;
  }
  peerCache.clear();
}

export async function connectTelegramClient(
  apiId: number,
  apiHash: string,
  sessionStr = ''
): Promise<TelegramClient> {
  installWebSocketInterceptor();
  const mode = useSettingsStore.getState().connectionMode;
  setBridgeMode(mode === 'bridge');

  await disconnectClient();

  const session = new StringSession(sessionStr);
  const client = new TelegramClient(session, apiId, apiHash, buildClientOptions());
  activeClient = client;

  await client.connect();
  return client;
}

export async function reconnectWithCurrentMode(): Promise<void> {
  const auth = useAuthStore.getState();
  const settings = useSettingsStore.getState();
  setBridgeMode(settings.connectionMode === 'bridge');

  if (!auth.apiId || !auth.apiHash) {
    await disconnectClient();
    return;
  }

  if (auth.status === 'authenticated' && auth.stringSession) {
    auth.setStatus('connecting');
    try {
      const client = await connectTelegramClient(
        auth.apiId,
        auth.apiHash,
        auth.stringSession
      );
      const authorized = await client.checkAuthorization();
      if (!authorized) {
        auth.setStatus('logged_out');
        return;
      }
      const me = await client.getMe();
      auth.setUser(extractUserProfile(me));
      auth.setStatus('authenticated');
      await pingTelegramDc();
    } catch (err) {
      auth.setLastError(err instanceof Error ? err.message : 'Reconnect failed');
      auth.setStatus('authenticated');
    }
  } else {
    await disconnectClient();
  }
}

export async function pingTelegramDc(): Promise<number | null> {
  const client = activeClient;
  if (!client || !client.connected) return null;

  const started = performance.now();
  try {
    await client.invoke(new Api.Ping({ pingId: bigInt(Date.now()) }));
    const pingMs = Math.max(1, Math.round(performance.now() - started));
    const dcId = client.session.dcId ?? null;
    useAuthStore.getState().setDcStats(dcId, pingMs);
    return pingMs;
  } catch {
    const dcId = client.session.dcId ?? null;
    useAuthStore.getState().setDcStats(dcId, null);
    return null;
  }
}

export async function restoreSessionOnBoot(): Promise<boolean> {
  const auth = useAuthStore.getState();
  const stored = await loadStoredCredentials();
  const serverCfg = await useSettingsStore.getState().loadServerConfig();

  const effectiveApiId = stored.apiId ?? serverCfg?.defaultApiId ?? null;
  const effectiveApiHash = stored.apiHash ?? serverCfg?.defaultApiHash ?? null;
  auth.setCredentials(effectiveApiId, effectiveApiHash);

  if (!effectiveApiId || !effectiveApiHash || !stored.stringSession) {
    auth.setStatus('logged_out');
    return false;
  }

  auth.setStatus('connecting');
  auth.setStringSession(stored.stringSession);

  try {
    const client = await connectTelegramClient(
      effectiveApiId,
      effectiveApiHash,
      stored.stringSession
    );
    const authorized = await client.checkAuthorization();
    if (!authorized) {
      await deleteSessionValue(SESSION_STORAGE_KEY);
      auth.resetAuth();
      return false;
    }

    const me = await client.getMe();
    const savedSession = (client.session as StringSession).save();
    await saveCredentialsAndSession(effectiveApiId, effectiveApiHash, savedSession);
    auth.setUser(extractUserProfile(me));
    auth.setStatus('authenticated');
    void pingTelegramDc();
    return true;
  } catch (err) {
    auth.setLastError(err instanceof Error ? err.message : 'Failed restoring Telegram session.');
    auth.setStatus('logged_out');
    return false;
  }
}

export interface QrLoginCallbacks {
  onQrToken: (url: string, expiresAtSec: number) => void;
  onNeed2fa: (hint: string) => Promise<string>;
  signal: AbortSignal;
}

export async function performQrLogin(
  apiId: number,
  apiHash: string,
  callbacks: QrLoginCallbacks
): Promise<TelegramUserProfile> {
  const client = await connectTelegramClient(apiId, apiHash, '');

  const user = await withFloodWaitRetry(() =>
    client.signInUserWithQrCode(
      { apiId, apiHash },
      {
        qrCode: async ({ token, expires }) => {
          if (callbacks.signal.aborted) {
            throw new Error('AUTH_USER_CANCEL');
          }
          const loginUrl = `tg://login?token=${toBase64Url(token)}`;
          callbacks.onQrToken(loginUrl, expires);
        },
        password: async (hint) => {
          if (callbacks.signal.aborted) {
            throw new Error('AUTH_USER_CANCEL');
          }
          return callbacks.onNeed2fa(hint ?? '');
        },
        onError: async (err) => {
          if (callbacks.signal.aborted || err.message === 'AUTH_USER_CANCEL') {
            return true;
          }
          if (err instanceof errors.FloodWaitError) {
            useAuthStore.getState().setFloodWaitSeconds(err.seconds);
            await new Promise((r) => setTimeout(r, err.seconds * 1000));
            useAuthStore.getState().setFloodWaitSeconds(null);
            return false;
          }
          useAuthStore.getState().setLastError(err.message);
          return false;
        },
      }
    )
  );

  const savedSession = (client.session as StringSession).save();
  await saveCredentialsAndSession(apiId, apiHash, savedSession);
  const profile = extractUserProfile(user);
  const auth = useAuthStore.getState();
  auth.setUser(profile);
  auth.setLastError(null);
  auth.setStatus('authenticated');
  void pingTelegramDc();
  return profile;
}

export async function sendPhoneVerificationCode(
  apiId: number,
  apiHash: string,
  phoneNumber: string
): Promise<{ phoneCodeHash: string; isCodeViaApp: boolean }> {
  const client = await connectTelegramClient(apiId, apiHash, '');
  return withFloodWaitRetry(() =>
    client.sendCode({ apiId, apiHash }, phoneNumber)
  );
}

export async function verifyPhoneOtpCode(
  apiId: number,
  apiHash: string,
  phoneNumber: string,
  phoneCodeHash: string,
  phoneCode: string
): Promise<
  | { needsPassword: true; hint: string }
  | { needsPassword: false; user: TelegramUserProfile }
> {
  const client = activeClient ?? (await connectTelegramClient(apiId, apiHash, ''));
  try {
    const result = await withFloodWaitRetry(() =>
      client.invoke(
        new Api.auth.SignIn({
          phoneNumber,
          phoneCodeHash,
          phoneCode: phoneCode.trim(),
        })
      )
    );

    if (result instanceof Api.auth.AuthorizationSignUpRequired) {
      throw new Error(
        'This phone number is not registered on Telegram. Please create an account in the official Telegram app first.'
      );
    }

    const savedSession = (client.session as StringSession).save();
    await saveCredentialsAndSession(apiId, apiHash, savedSession);
    const profile = extractUserProfile(result.user);
    const auth = useAuthStore.getState();
    auth.setUser(profile);
    auth.setLastError(null);
    auth.setStatus('authenticated');
    void pingTelegramDc();
    return { needsPassword: false, user: profile };
  } catch (err) {
    const msg = (err as { errorMessage?: string; message?: string })?.errorMessage ?? (err as Error)?.message;
    if (msg === 'SESSION_PASSWORD_NEEDED' || String(msg).includes('SESSION_PASSWORD_NEEDED')) {
      const pwdInfo = await client.invoke(new Api.account.GetPassword());
      return { needsPassword: true, hint: pwdInfo.hint ?? '' };
    }
    throw err;
  }
}

export async function verifyTwoFactorPassword(
  apiId: number,
  apiHash: string,
  password: string
): Promise<TelegramUserProfile> {
  const client = activeClient;
  if (!client) {
    throw new Error('Telegram client session expired. Please restart login.');
  }

  const passwordSrpResult = await client.invoke(new Api.account.GetPassword());
  const srpCheck = await computeCheck(passwordSrpResult, password);
  const authResult = await withFloodWaitRetry(() =>
    client.invoke(
      new Api.auth.CheckPassword({
        password: srpCheck,
      })
    )
  );

  if (authResult instanceof Api.auth.AuthorizationSignUpRequired) {
    throw new Error('Account signup required.');
  }

  const savedSession = (client.session as StringSession).save();
  await saveCredentialsAndSession(apiId, apiHash, savedSession);
  const profile = extractUserProfile(authResult.user);
  const auth = useAuthStore.getState();
  auth.setUser(profile);
  auth.setLastError(null);
  auth.setStatus('authenticated');
  void pingTelegramDc();
  return profile;
}

export async function logoutTelegram(): Promise<void> {
  const client = activeClient;
  if (client && client.connected) {
    try {
      await client.invoke(new Api.auth.LogOut());
    } catch {
      // ignore remote logout error if connection dropped
    }
  }
  await disconnectClient();
  await clearDriveDatabase();
  useSettingsStore.getState().setE2eePassphrase(null);
  useSettingsStore.getState().setVaultChatId(null);
  useDriveStore.getState().resetDrive();
  useAuthStore.getState().resetAuth();
}
