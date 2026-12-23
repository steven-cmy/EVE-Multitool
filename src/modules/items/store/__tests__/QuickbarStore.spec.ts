// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { useQuickbarStore } from '../QuickbarStore';

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});

describe('市场快捷栏', () => {
  it('同一位置同一物品只占一条，个数累加；根目录和文件夹各算各的', () => {
    const store = useQuickbarStore();
    const folder = store.createFolder('矿物');
    store.add(34);
    store.add(34, 4);
    store.add(34, 1, folder);
    expect(store.state.items).toEqual([{ typeId: 34, qty: 5 }]);
    expect(store.state.folders[0]!.items).toEqual([{ typeId: 34, qty: 1 }]);
    expect(store.has(34)).toBe(true);
    expect(store.has(35)).toBe(false);
    expect(store.allEntries).toEqual([{ typeId: 34, qty: 6 }]);
  });

  it('移动保留个数、改个数、移除、重命名；删除文件夹连里面的物品一起删', () => {
    const store = useQuickbarStore();
    const folder = store.createFolder('  矿物 ');
    expect(store.state.folders[0]!.name).toBe('矿物');
    store.add(34, 3);
    store.move(34, undefined, folder);
    expect(store.state.items).toEqual([]);
    expect(store.state.folders[0]!.items).toEqual([{ typeId: 34, qty: 3 }]);
    store.setQty(34, 10, folder);
    store.setQty(34, 0, folder);
    expect(store.state.folders[0]!.items[0]!.qty).toBe(10);
    store.renameFolder(folder, '基础矿物');
    store.renameFolder(folder, '   ');
    expect(store.state.folders[0]!.name).toBe('基础矿物');
    store.deleteFolder(folder);
    expect(store.state.folders).toEqual([]);
    expect(store.has(34)).toBe(false);
  });

  it('钉选：置顶列出且不重复，换文件夹保留，从快捷栏移除后取消', async () => {
    const store = useQuickbarStore();
    const folder = store.createFolder('矿物');
    store.togglePin(34);
    expect(store.state.pinned).toEqual([]);
    store.add(34, 2);
    store.add(35);
    store.add(34, 7, folder);
    store.add(36, 1, folder);
    store.togglePin(36);
    store.togglePin(34);
    expect(store.pinnedEntries).toEqual([
      { typeId: 36, qty: 1, folderId: folder },
      { typeId: 34, qty: 2 },
    ]);
    expect(store.unpinnedItems).toEqual([{ typeId: 35, qty: 1 }]);
    store.move(36, folder, undefined);
    expect(store.isPinned(36)).toBe(true);
    await nextTick();
    setActivePinia(createPinia());
    const again = useQuickbarStore();
    expect(again.state.pinned).toEqual([36, 34]);
    again.remove(36);
    again.remove(34);
    expect(again.state.pinned).toEqual([34]);
    again.deleteFolder(folder);
    expect(again.state.pinned).toEqual([]);
  });

  it('文件夹重名时加序号', () => {
    const store = useQuickbarStore();
    expect(store.uniqueFolderName('导入')).toBe('导入');
    store.createFolder('导入');
    store.createFolder('导入 (2)');
    expect(store.uniqueFolderName(' 导入 ')).toBe('导入 (3)');
  });

  it('批量导入累加个数', () => {
    const store = useQuickbarStore();
    store.add(35, 2);
    store.importEntries([
      { typeId: 35, qty: 3 },
      { typeId: 36, qty: 7 },
    ]);
    expect(store.state.items).toEqual([
      { typeId: 35, qty: 5 },
      { typeId: 36, qty: 7 },
    ]);
  });

  it('存进 localStorage，重新打开能读回；旧存档（只有 ID）和坏数据都能处理', async () => {
    const store = useQuickbarStore();
    store.add(40520, 2);
    await nextTick();
    setActivePinia(createPinia());
    expect(useQuickbarStore().state.items).toEqual([{ typeId: 40520, qty: 2 }]);

    localStorage.setItem('market-quickbar', '{"items":[34,35],"folders":[{"id":"a","name":"x","items":[36]}]}');
    setActivePinia(createPinia());
    const old = useQuickbarStore();
    expect(old.state.items).toEqual([
      { typeId: 34, qty: 1 },
      { typeId: 35, qty: 1 },
    ]);
    expect(old.state.folders[0]!.items).toEqual([{ typeId: 36, qty: 1 }]);

    localStorage.setItem('market-quickbar', '{"items":["x"],"folders":[{"id":1}]}');
    setActivePinia(createPinia());
    expect(useQuickbarStore().state).toEqual({ items: [], folders: [], pinned: [] });
  });
});
