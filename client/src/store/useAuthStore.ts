import { create } from 'zustand';

export type AuthStatus =
  | 'initializing'
  | 'logged_out'
  | 'connecting'
  | 'authenticated';

export interface TelegramUserProfile {
  id: string;
  firstName: string;
  lastName?: string;
  username?: string;
  phone?: string;
  isPremium?: boolean;
}

interface AuthState {
  status: AuthStatus;
  apiId: number | null;
  apiHash: string | null;
  stringSession: string;
  user: TelegramUserProfile | null;
  dcId: number | null;
  dcPingMs: number | null;
  floodWaitSeconds: number | null;
  lastError: string | null;

  setStatus: (status: AuthStatus) => void;
  setCredentials: (apiId: number | null, apiHash: string | null) => void;
  setStringSession: (session: string) => void;
  setUser: (user: TelegramUserProfile | null) => void;
  setDcStats: (dcId: number | null, dcPingMs: number | null) => void;
  setFloodWaitSeconds: (seconds: number | null) => void;
  setLastError: (error: string | null) => void;
  resetAuth: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  status: 'initializing',
  apiId: null,
  apiHash: null,
  stringSession: '',
  user: null,
  dcId: null,
  dcPingMs: null,
  floodWaitSeconds: null,
  lastError: null,

  setStatus: (status) => set({ status }),
  setCredentials: (apiId, apiHash) => set({ apiId, apiHash }),
  setStringSession: (stringSession) => set({ stringSession }),
  setUser: (user) => set({ user }),
  setDcStats: (dcId, dcPingMs) => set({ dcId, dcPingMs }),
  setFloodWaitSeconds: (floodWaitSeconds) => set({ floodWaitSeconds }),
  setLastError: (lastError) => set({ lastError }),
  resetAuth: () =>
    set({
      status: 'logged_out',
      stringSession: '',
      user: null,
      dcId: null,
      dcPingMs: null,
      floodWaitSeconds: null,
      lastError: null,
    }),
}));
