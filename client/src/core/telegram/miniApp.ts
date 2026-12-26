import { useSettingsStore } from '../../store/useSettingsStore';
import type { FileNode } from '../../types/drive';

export interface TelegramWebAppApi {
  initData: string;
  initDataUnsafe?: {
    start_param?: string;
    user?: { id: number; first_name?: string; username?: string };
  };
  colorScheme?: 'light' | 'dark';
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
  ready: () => void;
  expand: () => void;
  close?: () => void;
  sendData?: (data: string) => void;
  openTelegramLink?: (url: string) => void;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebAppApi;
    };
  }
}

export function getTelegramWebApp(): TelegramWebAppApi | null {
  if (typeof window === 'undefined') return null;
  const wa = window.Telegram?.WebApp;
  if (!wa || !wa.initData) return null;
  return wa;
}

export function isInsideTelegramMiniApp(): boolean {
  return getTelegramWebApp() !== null;
}

export function initMiniAppEnvironment(): void {
  const wa = getTelegramWebApp();
  if (!wa) return;

  try {
    wa.ready();
    wa.expand();
    if (wa.colorScheme === 'light' || wa.colorScheme === 'dark') {
      useSettingsStore.getState().setTheme(wa.colorScheme);
    }
  } catch {
    // ignore outside Telegram
  }
}

export function getInitialDeepLinkFileId(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const directFile = params.get('file');
  if (directFile) return directFile;

  const wa = getTelegramWebApp();
  const startParam =
    wa?.initDataUnsafe?.start_param || params.get('tgWebAppStartParam') || '';
  if (startParam.startsWith('file_')) {
    return startParam.slice('file_'.length);
  }
  return null;
}

export function buildBotDeepLinkUrl(
  botUsername: string,
  fileId: string
): string {
  const cleanUser = botUsername.trim().replace(/^@+/, '');
  return `https://t.me/${encodeURIComponent(cleanUser)}?start=file_${encodeURIComponent(fileId)}`;
}

export function sendFileToBotHandoff(
  file: FileNode,
  botUsername: string
): { opened: boolean; url: string | null } {
  const wa = getTelegramWebApp();
  const cleanUser = botUsername.trim().replace(/^@+/, '');

  if (cleanUser) {
    const url = buildBotDeepLinkUrl(cleanUser, file.id);
    if (wa?.openTelegramLink) {
      wa.openTelegramLink(url);
      return { opened: true, url };
    }
    window.open(url, '_blank', 'noopener,noreferrer');
    return { opened: true, url };
  }

  // If opened inside Telegram keyboard WebApp without botUsername configured, try sendData
  if (wa?.sendData) {
    try {
      wa.sendData(
        JSON.stringify({
          action: 'send_and_star',
          fileId: file.id,
        })
      );
      return { opened: true, url: null };
    } catch {
      // fall through
    }
  }

  return { opened: false, url: null };
}
