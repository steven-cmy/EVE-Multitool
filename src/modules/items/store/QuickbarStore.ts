import { computed, reactive, watch } from 'vue';
import { defineStore } from 'pinia';

/** 快捷栏里的一条：物品和个数（导入配装、清单时保留个数；手动添加是 1） */
export interface QuickbarEntry {
  typeId: number;
  qty: number;
}

export interface QuickbarFolder {
  id: string;
  name: string;
  collapsed: boolean;
  items: QuickbarEntry[];
}

interface Stored {
  items: QuickbarEntry[];
  folders: QuickbarFolder[];
  /** 钉住的物品，按钉的先后；按物品算，不分在哪个文件夹 */
  pinned: number[];
}

const STORAGE_KEY = 'market-quickbar';

const isId = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0;

/** 兼容旧存档：以前只存物品 ID 的数组 */
const toEntries = (value: unknown): QuickbarEntry[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const entries: QuickbarEntry[] = [];
  for (const item of value) {
    if (isId(item)) entries.push({ typeId: item, qty: 1 });
    else if (item && typeof item === 'object' && isId((item as QuickbarEntry).typeId)) {
      const qty = Number((item as QuickbarEntry).qty);
      entries.push({ typeId: (item as QuickbarEntry).typeId, qty: Number.isFinite(qty) && qty >= 1 ? Math.floor(qty) : 1 });
    } else return undefined;
  }
  return entries;
};

const read = (): Stored => {
  const empty: Stored = { items: [], folders: [], pinned: [] };
  if (typeof localStorage === 'undefined') return empty;
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as {
      items?: unknown;
      folders?: unknown;
      pinned?: unknown;
    } | null;
    if (!parsed) return empty;
    const folders: QuickbarFolder[] = [];
    if (Array.isArray(parsed.folders)) {
      for (const folder of parsed.folders as Partial<QuickbarFolder>[]) {
        const items = toEntries(folder?.items);
        if (typeof folder?.id === 'string' && typeof folder.name === 'string' && items) {
          folders.push({ id: folder.id, name: folder.name, collapsed: Boolean(folder.collapsed), items });
        }
      }
    }
    const items = toEntries(parsed.items) ?? [];
    const present = new Set([items, ...folders.map((folder) => folder.items)].flat().map((entry) => entry.typeId));
    const pinned = Array.isArray(parsed.pinned)
      ? [...new Set(parsed.pinned.filter(isId))].filter((id) => present.has(id))
      : [];
    return { items, folders, pinned };
  } catch {
    return empty;
  }
};

/**
 * 市场快捷栏（对应游戏内市场的 Quickbar）：根目录放物品，也可以建文件夹分类；
 * 同一个位置里同一物品只占一条，个数累加。只存在本浏览器的 localStorage，不上传。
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
  const listOf = (folderId?: string): QuickbarEntry[] | undefined =>
    folderId === undefined ? state.items : folder(folderId)?.items;

  const has = (typeId: number): boolean =>
    state.items.some((entry) => entry.typeId === typeId) ||
    state.folders.some((entry) => entry.items.some((item) => item.typeId === typeId));

  const isPinned = (typeId: number): boolean => state.pinned.includes(typeId);

  const togglePin = (typeId: number) => {
    if (isPinned(typeId)) state.pinned = state.pinned.filter((id) => id !== typeId);
    else if (has(typeId)) state.pinned.push(typeId);
  };

  /** 哪里都没有了的物品不再钉住 */
  const prunePins = () => {
    if (!state.pinned.every(has)) state.pinned = state.pinned.filter(has);
  };

  /** 加入；已有就累加个数 */
  const add = (typeId: number, qty = 1, folderId?: string) => {
    const list = listOf(folderId);
    if (!list || !isId(typeId)) return;
    const amount = Number.isFinite(qty) && qty >= 1 ? Math.floor(qty) : 1;
    const existing = list.find((entry) => entry.typeId === typeId);
    if (existing) existing.qty += amount;
    else list.push({ typeId, qty: amount });
  };

  const remove = (typeId: number, folderId?: string) => {
    const list = listOf(folderId);
    const index = list?.findIndex((entry) => entry.typeId === typeId) ?? -1;
    if (list && index >= 0) list.splice(index, 1);
    prunePins();
  };

  const setQty = (typeId: number, qty: number, folderId?: string) => {
    const entry = listOf(folderId)?.find((item) => item.typeId === typeId);
    if (entry && Number.isFinite(qty) && qty >= 1) entry.qty = Math.floor(qty);
  };

  const move = (typeId: number, from: string | undefined, to: string | undefined) => {
    if (from === to || !listOf(to)) return;
    const entry = listOf(from)?.find((item) => item.typeId === typeId);
    if (!entry) return;
    // 先加后删：中间不能有「哪里都没有」的时候，否则钉选会被清掉
    add(typeId, entry.qty, to);
    remove(typeId, from);
  };

  const createFolder = (name: string): string => {
    const id = `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    state.folders.push({ id, name: name.trim(), collapsed: false, items: [] });
    return id;
  };

  /** 不和现有文件夹重名的名字：重名时加「 (2)」「 (3)」… */
  const uniqueFolderName = (name: string): string => {
    const taken = new Set(state.folders.map((entry) => entry.name));
    const base = name.trim();
    let candidate = base;
    for (let n = 2; taken.has(candidate); n++) candidate = `${base} (${n})`;
    return candidate;
  };

  const renameFolder = (id: string, name: string) => {
    const entry = folder(id);
    if (entry && name.trim()) entry.name = name.trim();
  };

  /** 删除文件夹：连里面的物品一起删 */
  const deleteFolder = (id: string) => {
    const index = state.folders.findIndex((entry) => entry.id === id);
    if (index >= 0) state.folders.splice(index, 1);
    prunePins();
  };

  const toggleFolder = (id: string) => {
    const entry = folder(id);
    if (entry) entry.collapsed = !entry.collapsed;
  };

  /** 置顶显示的条目：每个钉住的物品一条，在根目录和文件夹里都有时取根目录的 */
  const pinnedEntries = computed(() =>
    state.pinned.flatMap((typeId): (QuickbarEntry & { folderId?: string })[] => {
      const inRoot = state.items.find((entry) => entry.typeId === typeId);
      if (inRoot) return [{ ...inRoot }];
      for (const { id, items } of state.folders) {
        const entry = items.find((item) => item.typeId === typeId);
        if (entry) return [{ ...entry, folderId: id }];
      }
      return [];
    }),
  );
  /** 根目录里没钉住的：钉住的已经显示在最上面 */
  const unpinnedItems = computed(() => state.items.filter((entry) => !isPinned(entry.typeId)));

  /** 批量导入（粘贴的清单、配装等）：已有的个数累加 */
  const importEntries = (entries: QuickbarEntry[], folderId?: string) => {
    for (const entry of entries) add(entry.typeId, entry.qty, folderId);
  };

  /** 全部条目（根目录和所有文件夹），同一物品合并个数 */
  const allEntries = computed<QuickbarEntry[]>(() => {
    const merged = new Map<number, number>();
    for (const entry of [...state.items, ...state.folders.flatMap((item) => item.items)]) {
      merged.set(entry.typeId, (merged.get(entry.typeId) ?? 0) + entry.qty);
    }
    return [...merged].map(([typeId, qty]) => ({ typeId, qty }));
  });
  const allTypeIds = computed(() => allEntries.value.map((entry) => entry.typeId));

  return {
    state,
    has,
    isPinned,
    togglePin,
    pinnedEntries,
    unpinnedItems,
    add,
    remove,
    setQty,
    move,
    createFolder,
    uniqueFolderName,
    renameFolder,
    deleteFolder,
    toggleFolder,
    importEntries,
    allEntries,
    allTypeIds,
  };
});
