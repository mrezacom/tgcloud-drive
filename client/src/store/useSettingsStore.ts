import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { setBridgeMode } from '../core/telegram/wsInterceptor';
import type { FilterPreset } from '../types/drive';
import type {
  ConnectionMode,
  LanguageCode,
  ProxyHealthResult,
  ServerConfig,
  ThemeMode,
} from '../types/settings';

export interface ExtendedServerConfig extends ServerConfig {
  socks5Host?: string;
  socks5Port?: number;
  botUsername?: string | null;
}

interface SettingsState {
  language: LanguageCode;
  theme: ThemeMode;
  connectionMode: ConnectionMode;
  connectionModeUserSet: boolean;
  uploadWorkers: number;
  downloadWorkers: number;
  e2eeEnabled: boolean;
  e2eePassphraseHint: string;
  vaultChatId: string | null;
  botUsername: string;
  maxManifestSnapshots: number;
  autoApplyRulesOnUpload: boolean;
  filterPresets: FilterPreset[];

  // Volatile / non-persisted runtime state
  serverConfig: ExtendedServerConfig | null;
  proxyHealth: ProxyHealthResult | null;
  proxyChecking: boolean;
  e2eePassphrase: string | null;

  setLanguage: (lang: LanguageCode) => void;
  toggleLanguage: () => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setConnectionMode: (mode: ConnectionMode, markUserSet?: boolean) => void;
  setUploadWorkers: (workers: number) => void;
  setDownloadWorkers: (workers: number) => void;
  setE2eeEnabled: (enabled: boolean) => void;
  setE2eePassphrase: (passphrase: string | null, hint?: string) => void;
  setVaultChatId: (chatId: string | null) => void;
  setBotUsername: (username: string) => void;
  setMaxManifestSnapshots: (count: number) => void;
  setAutoApplyRulesOnUpload: (enabled: boolean) => void;
  addFilterPreset: (preset: FilterPreset) => void;
  removeFilterPreset: (id: string) => void;
  loadServerConfig: () => Promise<ExtendedServerConfig | null>;
  checkProxyHealth: () => Promise<ProxyHealthResult>;
}

function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.classList.toggle('light', theme === 'light');
}

function applyLanguageToDocument(lang: LanguageCode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      language: 'fa',
      theme: 'dark',
      connectionMode: 'direct',
      connectionModeUserSet: false,
      uploadWorkers: 2,
      downloadWorkers: 2,
      e2eeEnabled: false,
      e2eePassphraseHint: '',
      vaultChatId: null,
      botUsername: '',
      maxManifestSnapshots: 10,
      autoApplyRulesOnUpload: true,
      filterPresets: [],

      serverConfig: null,
      proxyHealth: null,
      proxyChecking: false,
      e2eePassphrase: null,

      setLanguage: (language) => {
        applyLanguageToDocument(language);
        set({ language });
      },

      toggleLanguage: () => {
        const next: LanguageCode = get().language === 'fa' ? 'en' : 'fa';
        applyLanguageToDocument(next);
        set({ language: next });
      },

      setTheme: (theme) => {
        applyThemeToDocument(theme);
        set({ theme });
      },

      toggleTheme: () => {
        const next: ThemeMode = get().theme === 'dark' ? 'light' : 'dark';
        applyThemeToDocument(next);
        set({ theme: next });
      },

      setConnectionMode: (connectionMode, markUserSet = true) => {
        setBridgeMode(connectionMode === 'bridge');
        set((state) => ({
          connectionMode,
          connectionModeUserSet: markUserSet ? true : state.connectionModeUserSet,
        }));
      },

      setUploadWorkers: (workers) => {
        const clamped = Math.min(4, Math.max(1, Math.round(workers)));
        set({ uploadWorkers: clamped });
      },

      setDownloadWorkers: (workers) => {
        const clamped = Math.min(4, Math.max(1, Math.round(workers)));
        set({ downloadWorkers: clamped });
      },

      setE2eeEnabled: (e2eeEnabled) => set({ e2eeEnabled }),

      setE2eePassphrase: (e2eePassphrase, hint) =>
        set((state) => ({
          e2eePassphrase,
          e2eePassphraseHint: hint !== undefined ? hint : state.e2eePassphraseHint,
        })),

      setVaultChatId: (vaultChatId) => set({ vaultChatId }),

      setBotUsername: (botUsername) =>
        set({ botUsername: botUsername.trim().replace(/^@+/, '') }),

      setMaxManifestSnapshots: (count) =>
        set({ maxManifestSnapshots: Math.min(25, Math.max(1, Math.round(count))) }),

      setAutoApplyRulesOnUpload: (autoApplyRulesOnUpload) =>
        set({ autoApplyRulesOnUpload }),

      addFilterPreset: (preset) =>
        set((state) => ({
          filterPresets: [
            preset,
            ...state.filterPresets.filter((p) => p.id !== preset.id),
          ].slice(0, 10),
        })),

      removeFilterPreset: (id) =>
        set((state) => ({
          filterPresets: state.filterPresets.filter((p) => p.id !== id),
        })),

      loadServerConfig: async () => {
        try {
          const res = await fetch('/api/config', { cache: 'no-store' });
          if (!res.ok) return null;
          const cfg = (await res.json()) as ExtendedServerConfig;
          const state = get();
          let nextMode = state.connectionMode;
          if (!state.connectionModeUserSet) {
            nextMode = cfg.defaultBridgeMode ? 'bridge' : 'direct';
          }
          setBridgeMode(nextMode === 'bridge');
          set({
            serverConfig: cfg,
            connectionMode: nextMode,
            ...(cfg.botUsername && !state.botUsername
              ? { botUsername: cfg.botUsername }
              : {}),
          });
          return cfg;
        } catch {
          return null;
        }
      },

      checkProxyHealth: async () => {
        set({ proxyChecking: true });
        try {
          const res = await fetch('/api/health/proxy', { cache: 'no-store' });
          const data = (await res.json()) as ProxyHealthResult;
          set({ proxyHealth: data, proxyChecking: false });
          return data;
        } catch (err) {
          const fallback: ProxyHealthResult = {
            ok: false,
            proxyReachable: false,
            telegramReachable: false,
            latencyMs: null,
            host: get().serverConfig?.socks5Host ?? '127.0.0.1',
            port: get().serverConfig?.socks5Port ?? 10808,
            error: err instanceof Error ? err.message : 'Failed to reach /api/health/proxy',
          };
          set({ proxyHealth: fallback, proxyChecking: false });
          return fallback;
        }
      },
    }),
    {
      name: 'tgcloud_settings',
      partialize: (state) => ({
        language: state.language,
        theme: state.theme,
        connectionMode: state.connectionMode,
        connectionModeUserSet: state.connectionModeUserSet,
        uploadWorkers: state.uploadWorkers,
        downloadWorkers: state.downloadWorkers,
        e2eeEnabled: state.e2eeEnabled,
        e2eePassphraseHint: state.e2eePassphraseHint,
        vaultChatId: state.vaultChatId,
        botUsername: state.botUsername,
        maxManifestSnapshots: state.maxManifestSnapshots,
        autoApplyRulesOnUpload: state.autoApplyRulesOnUpload,
        filterPresets: state.filterPresets,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          applyThemeToDocument(state.theme);
          applyLanguageToDocument(state.language);
          setBridgeMode(state.connectionMode === 'bridge');
        }
      },
    }
  )
);
