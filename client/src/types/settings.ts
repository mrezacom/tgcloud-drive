import type { FilterPreset } from './drive';

export type ConnectionMode = 'direct' | 'bridge';
export type LanguageCode = 'fa' | 'en';
export type ThemeMode = 'dark' | 'light';

export interface ProxyHealthResult {
  ok: boolean;
  proxyReachable: boolean;
  telegramReachable: boolean;
  latencyMs: number | null;
  host: string;
  port: number;
  error: string | null;
}

export interface ServerConfig {
  defaultApiId: number | null;
  defaultApiHash: string | null;
  socks5Configured: boolean;
  defaultBridgeMode: boolean;
  botUsername?: string | null;
}

export interface AppSettings {
  language: LanguageCode;
  theme: ThemeMode;
  connectionMode: ConnectionMode;
  uploadWorkers: number;     // 1-4 parallel workers
  downloadWorkers: number;   // 1-4 parallel workers
  e2eeEnabled: boolean;
  e2eePassphraseHint?: string;
  vaultChatId: string | null;
  botUsername: string;
  maxManifestSnapshots: number;
  autoApplyRulesOnUpload: boolean;
  filterPresets: FilterPreset[];
}
