import { create } from 'zustand';
import type { FileNode } from '../../types/drive';

export type DuplicateResolution = 'skip' | 'keep_both' | 'new_version';

export interface DuplicatePromptItem {
  id: string;
  file: File;
  targetFolderId: string | null;
  existingFile: FileNode;
  matchKind: 'sha256' | 'name_size' | 'same_name_folder';
  sha256?: string;
  resolve: (choice: { action: DuplicateResolution; applyToAll: boolean }) => void;
}

interface DuplicatePromptState {
  queue: DuplicatePromptItem[];
  enqueuePrompt: (
    item: Omit<DuplicatePromptItem, 'id' | 'resolve'>
  ) => Promise<{ action: DuplicateResolution; applyToAll: boolean }>;
  resolveHead: (action: DuplicateResolution, applyToAll: boolean) => void;
}

export const useDuplicatePromptStore = create<DuplicatePromptState>((set, get) => ({
  queue: [],

  enqueuePrompt: (item) =>
    new Promise((resolve) => {
      const full: DuplicatePromptItem = {
        ...item,
        id: crypto.randomUUID(),
        resolve,
      };
      set((state) => ({ queue: [...state.queue, full] }));
    }),

  resolveHead: (action, applyToAll) => {
    const [head, ...rest] = get().queue;
    if (!head) return;
    set({ queue: rest });
    head.resolve({ action, applyToAll });
  },
}));
