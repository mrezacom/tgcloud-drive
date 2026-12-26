import type {
  AutoSortMatchGroup,
  AutoSortRule,
  ManifestStore,
  VaultManifest,
} from './manifestStore.js';

export interface RuleCandidate {
  name: string;
  mimeType: string;
  size: number;
  isEncrypted: boolean;
}

const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'avif', 'heic']);
const VIDEO_EXTS = new Set(['mp4', 'mkv', 'webm', 'mov', 'avi', 'm4v']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'opus', 'flac', 'aac', 'm4a']);
const ARCHIVE_EXTS = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'zst']);
const DOC_EXTS = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv', 'json']);

function getExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

export function matchesAutoSortGroup(
  file: RuleCandidate,
  group: AutoSortMatchGroup
): boolean {
  if (group === 'any') return true;
  if (group === 'encrypted') return file.isEncrypted;
  const mime = (file.mimeType || '').toLowerCase();
  const ext = getExt(file.name);

  switch (group) {
    case 'images':
      return mime.startsWith('image/') || IMAGE_EXTS.has(ext);
    case 'videos':
      return mime.startsWith('video/') || VIDEO_EXTS.has(ext);
    case 'audio':
      return mime.startsWith('audio/') || AUDIO_EXTS.has(ext);
    case 'archives':
      return mime.includes('zip') || mime.includes('rar') || mime.includes('7z') || ARCHIVE_EXTS.has(ext);
    case 'documents':
      return (
        mime === 'application/pdf' ||
        mime.startsWith('text/') ||
        mime.includes('document') ||
        DOC_EXTS.has(ext)
      );
    default:
      return false;
  }
}

export function evaluateAutoSortRules(
  file: RuleCandidate,
  rules: AutoSortRule[]
): AutoSortRule | null {
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (!matchesAutoSortGroup(file, rule.matchGroup)) continue;
    if (
      typeof rule.minSizeBytes === 'number' &&
      rule.minSizeBytes > 0 &&
      file.size < rule.minSizeBytes
    ) {
      continue;
    }
    if (
      typeof rule.maxSizeBytes === 'number' &&
      rule.maxSizeBytes > 0 &&
      file.size > rule.maxSizeBytes
    ) {
      continue;
    }
    return rule;
  }
  return null;
}

export async function resolveAutoSortTargetFolder(
  manifest: VaultManifest,
  store: ManifestStore,
  candidate: RuleCandidate,
  fallbackFolderId: string | null
): Promise<string | null> {
  const rules = manifest.autoSortRules ?? [];
  if (rules.length === 0) return fallbackFolderId;

  const matched = evaluateAutoSortRules(candidate, rules);
  if (!matched) return fallbackFolderId;

  if (
    matched.targetFolderId &&
    manifest.folders.some((f) => !f.trashed && f.id === matched.targetFolderId)
  ) {
    return matched.targetFolderId;
  }

  const name = matched.targetFolderName?.trim();
  if (name) {
    const existing = manifest.folders.find(
      (f) =>
        !f.trashed &&
        f.parentId === null &&
        f.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (existing) return existing.id;
    if (matched.autoCreateFolder !== false) {
      const created = await store.createFolder(name, null);
      return created.id;
    }
  }

  return fallbackFolderId;
}
