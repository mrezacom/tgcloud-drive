import { create } from 'zustand';
import type { TransferTask } from '../types/transfer';

interface TransferState {
  tasks: TransferTask[];
  drawerOpen: boolean;
  drawerCollapsed: boolean;

  addTask: (task: TransferTask) => void;
  updateTask: (id: string, patch: Partial<TransferTask>) => void;
  removeTask: (id: string) => void;
  clearCompleted: () => void;
  setDrawerOpen: (open: boolean) => void;
  setDrawerCollapsed: (collapsed: boolean) => void;
}

export const useTransferStore = create<TransferState>((set) => ({
  tasks: [],
  drawerOpen: false,
  drawerCollapsed: false,

  addTask: (task) =>
    set((state) => ({
      tasks: [task, ...state.tasks],
      drawerOpen: true,
      drawerCollapsed: false,
    })),

  updateTask: (id, patch) =>
    set((state) => ({
      tasks: state.tasks.map((t) =>
        t.id === id ? { ...t, ...patch, updatedAt: Date.now() } : t
      ),
    })),

  removeTask: (id) =>
    set((state) => ({
      tasks: state.tasks.filter((t) => t.id !== id),
    })),

  clearCompleted: () =>
    set((state) => ({
      tasks: state.tasks.filter(
        (t) => t.status === 'queued' || t.status === 'active' || t.status === 'paused'
      ),
    })),

  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
  setDrawerCollapsed: (drawerCollapsed) => set({ drawerCollapsed }),
}));
