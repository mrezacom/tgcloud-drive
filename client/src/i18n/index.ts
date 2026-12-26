import { useCallback, useEffect } from 'react';
import { useSettingsStore } from '../store/useSettingsStore';
import type { LanguageCode } from '../types/settings';
import en from './en.json';
import fa from './fa.json';

type Dictionary = typeof en;

const dictionaries: Record<LanguageCode, Dictionary> = {
  en,
  fa,
};

function resolvePath(obj: Record<string, unknown>, path: string): string {
  const parts = path.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return path;
    }
  }
  return typeof current === 'string' ? current : path;
}

export function translate(
  lang: LanguageCode,
  key: string,
  params?: Record<string, string | number>
): string {
  const dict = dictionaries[lang] as unknown as Record<string, unknown>;
  let text = resolvePath(dict, key);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{{${k}}}`, String(v));
    }
  }
  return text;
}

export function useI18n() {
  const language = useSettingsStore((s) => s.language);
  const setLanguage = useSettingsStore((s) => s.setLanguage);

  useEffect(() => {
    const dir = language === 'fa' ? 'rtl' : 'ltr';
    document.documentElement.lang = language;
    document.documentElement.dir = dir;
  }, [language]);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) =>
      translate(language, key, params),
    [language]
  );

  return {
    language,
    dir: (language === 'fa' ? 'rtl' : 'ltr') as 'rtl' | 'ltr',
    isRtl: language === 'fa',
    setLanguage,
    t,
  };
}
