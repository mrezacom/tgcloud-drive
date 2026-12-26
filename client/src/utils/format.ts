import type { LanguageCode } from '../types/settings';
import type {
  FileNode,
  FolderColorId,
  FolderNode,
  QuickFilter,
  SearchFilters,
  SortConfig,
} from '../types/drive';

export interface FolderColorMeta {
  id: FolderColorId;
  textClass: string;
  fillClass: string;
  dotClass: string;
  ringClass: string;
}

export const FOLDER_COLORS: FolderColorMeta[] = [
  { id: 'indigo', textClass: 'text-indigo-400', fillClass: 'fill-indigo-400/25', dotClass: 'bg-indigo-400', ringClass: 'ring-indigo-400/40' },
  { id: 'sky', textClass: 'text-sky-400', fillClass: 'fill-sky-400/25', dotClass: 'bg-sky-400', ringClass: 'ring-sky-400/40' },
  { id: 'emerald', textClass: 'text-emerald-400', fillClass: 'fill-emerald-400/25', dotClass: 'bg-emerald-400', ringClass: 'ring-emerald-400/40' },
  { id: 'amber', textClass: 'text-amber-400', fillClass: 'fill-amber-400/25', dotClass: 'bg-amber-400', ringClass: 'ring-amber-400/40' },
  { id: 'rose', textClass: 'text-rose-400', fillClass: 'fill-rose-400/25', dotClass: 'bg-rose-400', ringClass: 'ring-rose-400/40' },
  { id: 'violet', textClass: 'text-violet-400', fillClass: 'fill-violet-400/25', dotClass: 'bg-violet-400', ringClass: 'ring-violet-400/40' },
  { id: 'cyan', textClass: 'text-cyan-400', fillClass: 'fill-cyan-400/25', dotClass: 'bg-cyan-400', ringClass: 'ring-cyan-400/40' },
  { id: 'slate', textClass: 'text-zinc-400', fillClass: 'fill-zinc-400/25', dotClass: 'bg-zinc-400', ringClass: 'ring-zinc-400/40' },
];

export function getFolderColorStyle(color?: string): FolderColorMeta {
  return FOLDER_COLORS.find((c) => c.id === color) ?? FOLDER_COLORS[0]!;
}

export function formatBytes(bytes: number, lang: LanguageCode = 'en'): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return lang === 'fa' ? '0 بایت' : '0 B';
  }
  const unitsEn = ['B', 'KB', 'MB', 'GB', 'TB'];
  const unitsFa = ['بایت', 'کیلوبایت', 'مگابایت', 'گیگابایت', 'ترابایت'];
  const units = lang === 'fa' ? unitsFa : unitsEn;

  const k = 1024;
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  const value = bytes / Math.pow(k, i);
  const formatted =
    i === 0
      ? Math.round(value).toString()
      : value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2);
  return `${formatted} ${units[i]}`;
}

export function formatSpeed(bytesPerSec: number, lang: LanguageCode = 'en'): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) {
    return lang === 'fa' ? '0 MB/s' : '0 MB/s';
  }
  const mbps = bytesPerSec / (1024 * 1024);
  if (mbps >= 1) {
    return `${mbps.toFixed(2)} MB/s`;
  }
  const kbps = bytesPerSec / 1024;
  return `${kbps.toFixed(0)} KB/s`;
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return '--:--';
  }
  const total = Math.ceil(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatDate(timestamp: number, lang: LanguageCode = 'en'): string {
  if (!timestamp) return '—';
  try {
    return new Intl.DateTimeFormat(lang === 'fa' ? 'fa-IR' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleDateString();
  }
}

export type FileCategory =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'code'
  | 'archive'
  | 'document'
  | 'other';

const CODE_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'json', 'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs',
  'py', 'rs', 'go', 'java', 'c', 'cpp', 'h', 'hpp', 'cs', 'php', 'rb',
  'html', 'css', 'scss', 'xml', 'yaml', 'yml', 'toml', 'ini', 'env',
  'sh', 'bash', 'ps1', 'sql', 'log', 'csv', 'svg',
]);

const ARCHIVE_EXTENSIONS = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'zst']);
const DOC_EXTENSIONS = new Set(['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'rtf', 'epub']);

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx <= 0 || idx === filename.length - 1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

export function categorizeFile(mimeType: string, filename: string): FileCategory {
  const mime = (mimeType || '').toLowerCase();
  const ext = getExtension(filename);

  if (mime.startsWith('image/') && ext !== 'svg') return 'image';
  if (mime.startsWith('video/') || ['mp4', 'mkv', 'webm', 'mov', 'avi', 'm4v'].includes(ext)) return 'video';
  if (mime.startsWith('audio/') || ['mp3', 'flac', 'wav', 'ogg', 'm4a', 'aac', 'opus'].includes(ext)) return 'audio';
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (CODE_EXTENSIONS.has(ext) || mime.startsWith('text/') || mime === 'application/json') return 'code';
  if (ARCHIVE_EXTENSIONS.has(ext)) return 'archive';
  if (DOC_EXTENSIONS.has(ext) || mime.includes('document') || mime.includes('word') || mime.includes('sheet')) {
    return 'document';
  }
  return 'other';
}

export function guessMimeType(filename: string): string {
  const ext = getExtension(filename);
  const map: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    avif: 'image/avif',
    svg: 'image/svg+xml',
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    webm: 'video/webm',
    mkv: 'video/x-matroska',
    mov: 'video/quicktime',
    avi: 'video/x-msvideo',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    opus: 'audio/opus',
    flac: 'audio/flac',
    m4a: 'audio/mp4',
    pdf: 'application/pdf',
    json: 'application/json',
    txt: 'text/plain',
    md: 'text/markdown',
    html: 'text/html',
    css: 'text/css',
    js: 'text/javascript',
    ts: 'text/typescript',
    tsx: 'text/typescript',
    jsx: 'text/javascript',
    csv: 'text/csv',
    xml: 'application/xml',
    zip: 'application/zip',
    rar: 'application/vnd.rar',
    '7z': 'application/x-7z-compressed',
  };
  return map[ext] || 'application/octet-stream';
}

export function matchesQuickFilter(file: FileNode, filter: QuickFilter): boolean {
  if (filter === 'trash') return file.trashed;
  if (file.trashed) return false;
  if (filter === 'all') return true;
  if (filter === 'starred') return file.starred;
  if (filter === 'recent') {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return file.updatedAt >= sevenDaysAgo;
  }
  const cat = categorizeFile(file.mimeType, file.name);
  if (filter === 'photos') return cat === 'image';
  if (filter === 'videos') return cat === 'video';
  if (filter === 'audio') return cat === 'audio';
  if (filter === 'documents') return cat === 'pdf' || cat === 'document' || cat === 'code';
  return true;
}

export function matchesSearchFilters(file: FileNode, filters: SearchFilters): boolean {
  const q = filters.query.trim().toLowerCase();
  if (q) {
    const nameMatch = file.name.toLowerCase().includes(q);
    const tagMatch = (file.tags ?? []).some((tag) => tag.toLowerCase().includes(q));
    if (!nameMatch && !tagMatch) return false;
  }

  if (filters.types.length > 0) {
    const cat = categorizeFile(file.mimeType, file.name);
    const matchedType = filters.types.some((t) => {
      if (t === 'encrypted') return file.isEncrypted;
      if (t === 'video') return cat === 'video';
      if (t === 'image') return cat === 'image';
      if (t === 'audio') return cat === 'audio';
      if (t === 'archive') return cat === 'archive';
      if (t === 'document') return cat === 'pdf' || cat === 'document' || cat === 'code';
      return false;
    });
    if (!matchedType) return false;
  }

  const minMB = Number.parseFloat(filters.minMB);
  if (Number.isFinite(minMB) && minMB > 0) {
    if (file.size < minMB * 1024 * 1024) return false;
  }

  const maxMB = Number.parseFloat(filters.maxMB);
  if (Number.isFinite(maxMB) && maxMB > 0) {
    if (file.size > maxMB * 1024 * 1024) return false;
  }

  if (filters.dateFrom) {
    const fromMs = new Date(`${filters.dateFrom}T00:00:00`).getTime();
    if (Number.isFinite(fromMs) && file.createdAt < fromMs) return false;
  }

  if (filters.dateTo) {
    const toMs = new Date(`${filters.dateTo}T23:59:59.999`).getTime();
    if (Number.isFinite(toMs) && file.createdAt > toMs) return false;
  }

  if (filters.tags.length > 0) {
    const fileTags = new Set((file.tags ?? []).map((t) => t.toLowerCase()));
    if (filters.tagMatchMode === 'AND') {
      for (const reqTag of filters.tags) {
        if (!fileTags.has(reqTag.toLowerCase())) return false;
      }
    } else {
      const any = filters.tags.some((reqTag) => fileTags.has(reqTag.toLowerCase()));
      if (!any) return false;
    }
  }

  return true;
}

export function sortFolders(folders: FolderNode[], sort: SortConfig): FolderNode[] {
  const dir = sort.direction === 'asc' ? 1 : -1;
  return [...folders].sort((a, b) => {
    if (sort.field === 'updatedAt') {
      const diff = (Number(a.updatedAt) || 0) - (Number(b.updatedAt) || 0);
      if (diff !== 0) return diff * dir;
    }
    const nameCmp = (a.name || '').localeCompare(b.name || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    return sort.field === 'name' ? nameCmp * dir : nameCmp;
  });
}

export function sortFiles(files: FileNode[], sort: SortConfig): FileNode[] {
  const dir = sort.direction === 'asc' ? 1 : -1;
  const compareNames = (a: FileNode, b: FileNode) =>
    (a.name || '').localeCompare(b.name || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });

  return [...files].sort((a, b) => {
    let cmp = 0;
    switch (sort.field) {
      case 'size':
        cmp = (Number(a.size) || 0) - (Number(b.size) || 0);
        break;
      case 'updatedAt':
        cmp = (Number(a.updatedAt) || 0) - (Number(b.updatedAt) || 0);
        break;
      case 'mimeType': {
        cmp = (a.mimeType || '').localeCompare(b.mimeType || '', undefined, {
          sensitivity: 'base',
        });
        if (cmp === 0) {
          cmp = getExtension(a.name).localeCompare(getExtension(b.name), undefined, {
            sensitivity: 'base',
          });
        }
        break;
      }
      case 'name':
      default:
        cmp = compareNames(a, b);
        break;
    }
    if (cmp !== 0) return cmp * dir;
    return compareNames(a, b);
  });
}

export function getFolderBreadcrumbs(
  folders: FolderNode[],
  currentFolderId: string | null
): FolderNode[] {
  if (!currentFolderId) return [];
  const byId = new Map(folders.map((f) => [f.id, f]));
  const chain: FolderNode[] = [];
  const seen = new Set<string>();
  let cursor: string | null = currentFolderId;
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const node = byId.get(cursor);
    if (!node) break;
    chain.unshift(node);
    cursor = node.parentId;
  }
  return chain;
}

export function isFolderDescendantOrSelf(
  folders: FolderNode[],
  candidateFolderId: string | null,
  movingFolderId: string
): boolean {
  if (!candidateFolderId) return false;
  if (candidateFolderId === movingFolderId) return true;
  const byId = new Map(folders.map((f) => [f.id, f]));
  const seen = new Set<string>();
  let cursor: string | null = candidateFolderId;
  while (cursor && !seen.has(cursor)) {
    if (cursor === movingFolderId) return true;
    seen.add(cursor);
    cursor = byId.get(cursor)?.parentId ?? null;
  }
  return false;
}
