import type {
  AutoSortMatchGroup,
  AutoSortRule,
  FileNode,
  FolderNode,
} from '../../types/drive';
import { categorizeFile } from '../../utils/format';

export interface RuleCandidateFile {
  name: string;
  mimeType: string;
  size: number;
  isEncrypted: boolean;
}

export function matchesAutoSortGroup(
  file: RuleCandidateFile,
  group: AutoSortMatchGroup
): boolean {
  if (group === 'any') return true;
  if (group === 'encrypted') return file.isEncrypted;
  const cat = categorizeFile(file.mimeType, file.name);
  switch (group) {
    case 'images':
      return cat === 'image';
    case 'videos':
      return cat === 'video';
    case 'audio':
      return cat === 'audio';
    case 'archives':
      return cat === 'archive';
    case 'documents':
      return cat === 'pdf' || cat === 'document' || cat === 'code';
    default:
      return false;
  }
}

export function evaluateAutoSortRules(
  file: RuleCandidateFile,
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

export interface AutoSortDryRunItem {
  file: FileNode;
  rule: AutoSortRule;
  targetFolderId: string | null;
  targetFolderName: string;
  willCreateFolder: boolean;
}

export function planAutoSortForExistingFiles(
  files: FileNode[],
  folders: FolderNode[],
  rules: AutoSortRule[]
): AutoSortDryRunItem[] {
  const activeFolders = folders.filter((f) => !f.trashed);
  const folderById = new Map(activeFolders.map((f) => [f.id, f]));
  const rootFolderByName = new Map(
    activeFolders
      .filter((f) => f.parentId === null)
      .map((f) => [f.name.trim().toLowerCase(), f])
  );

  const plan: AutoSortDryRunItem[] = [];

  for (const file of files) {
    if (file.trashed) continue;
    const matched = evaluateAutoSortRules(file, rules);
    if (!matched) continue;

    let resolvedFolderId: string | null = matched.targetFolderId;
    let resolvedFolderName = '';
    let willCreateFolder = false;

    if (resolvedFolderId && folderById.has(resolvedFolderId)) {
      resolvedFolderName = folderById.get(resolvedFolderId)!.name;
    } else if (matched.targetFolderName && matched.targetFolderName.trim()) {
      const cleanName = matched.targetFolderName.trim();
      const existing = rootFolderByName.get(cleanName.toLowerCase());
      if (existing) {
        resolvedFolderId = existing.id;
        resolvedFolderName = existing.name;
      } else if (matched.autoCreateFolder !== false) {
        resolvedFolderId = null;
        resolvedFolderName = cleanName;
        willCreateFolder = true;
      } else {
        continue;
      }
    } else {
      continue;
    }

    if (!willCreateFolder && file.folderId === resolvedFolderId) {
      continue;
    }

    plan.push({
      file,
      rule: matched,
      targetFolderId: resolvedFolderId,
      targetFolderName: resolvedFolderName,
      willCreateFolder,
    });
  }

  return plan;
}
