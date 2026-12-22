import { reactive, watch } from 'vue';
import { defineStore } from 'pinia';

export interface QuickbarFolder {
  id: string;
  name: string;
  collapsed: boolean;
  items: number[];
}

interface Stored {
  items: number[];
  folders: QuickbarFolder[];
}

const STORAGE_KEY = 'market-quickbar';

const isIdList = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((id) => Number.isInteger(id) && id > 0);

const read = (): Stored => {
  const empty: Stored = { items: [], folders: [] };
  if (typeof localStorage === 'undefined') return empty;
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<Stored> | null;
    if (!parsed) return empty;
    const folders = Array.isArray(parsed.folders)
      ? parsed.folders
          .filter(
            (folder): folder is QuickbarFolder =>
              typeof folder?.id === 'string' && typeof folder.name === 'string' && isIdList(folder.items),
          )
          .map((folder) => ({ ...folder, collapsed: Boolean(folder.collapsed) }))
      : [];
    return { items: isIdList(parsed.items) ? parsed.items : [], folders };
  } catch {
    return empty;
  }
};

/**
 * 市场快捷栏（对应游戏内市场的 Quickbar）：根目录放物品，也可以建文件夹分类；
 * 同一个位置里不重复。只存在本浏览器的 localStorage，不上传。
 */
export const useQuickbarStore = defineStore('QuickbarStore', () => {
  const state = reactive<Stored>(read());

  watch(
    state,
    () => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // 存储满或被禁用时只在本次会话里有效
      }
    },
    { deep: true },
  );

  const folder = (id: string) => state.folders.find((entry) => entry.id === id);
  const listOf = (folderId?: string): number[] | undefined =>
    folderId === undefined ? state.items : folder(folderId)?.items;

  const has = (typeId: number): boolean =>
    state.items.includes(typeId) || state.folders.some((entry) => entry.items.includes(typeId));

  const add = (typeId: number, folderId?: string) => {
    const list = listOf(folderId);
    if (list && !list.includes(typeId)) list.push(typeId);
  };

  const remove = (typeId: number, folderId?: string) => {
    const list = listOf(folderId);
    const index = list?.indexOf(typeId) ?? -1;
    if (list && index >= 0) list.splice(index, 1);
  };

  const move = (typeId: number, from: string | undefined, to: string | undefined) => {
    if (from === to || !listOf(to)) return;
    remove(typeId, from);
    add(typeId, to);
  };

  const createFolder = (name: string): string => {
    const id = `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    state.folders.push({ id, name: name.trim(), collapsed: false, items: [] });
    return id;
  };

  const renameFolder = (id: string, name: string) => {
    const entry = folder(id);
    if (entry && name.trim()) entry.name = name.trim();
  };

  /** 删除文件夹：里面的物品回到根目录，不丢 */
  const deleteFolder = (id: string) => {
    const index = state.folders.findIndex((entry) => entry.id === id);
    if (index < 0) return;
    for (const typeId of state.folders[index]!.items) add(typeId);
    state.folders.splice(index, 1);
  };

  const toggleFolder = (id: string) => {
    const entry = folder(id);
    if (entry) entry.collapsed = !entry.collapsed;
  };

  return { state, has, add, remove, move, createFolder, renameFolder, deleteFolder, toggleFolder };
});
