import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** 全局 UI 状态：当前项目 id（localStorage 持久化）与明细分段选择 */
interface AppState {
  currentProjectId: string | null;
  setCurrentProject: (id: string | null) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      currentProjectId: null,
      setCurrentProject: (id) => set({ currentProjectId: id }),
    }),
    { name: 'renova-ui' },
  ),
);