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
  it('同一位置不重复，根目录和文件夹各算各的', () => {
    const store = useQuickbarStore();
    const folder = store.createFolder('矿物');
    store.add(34);
    store.add(34);
    store.add(34, folder);
    expect(store.state.items).toEqual([34]);
    expect(store.state.folders[0]!.items).toEqual([34]);
    expect(store.has(34)).toBe(true);
    expect(store.has(35)).toBe(false);
  });

  it('移动、移除、重命名；删除文件夹时物品回到根目录', () => {
    const store = useQuickbarStore();
    const folder = store.createFolder('  矿物 ');
    expect(store.state.folders[0]!.name).toBe('矿物');
    store.add(34);
    store.move(34, undefined, folder);
    expect(store.state.items).toEqual([]);
    store.renameFolder(folder, '基础矿物');
    store.renameFolder(folder, '   ');
    expect(store.state.folders[0]!.name).toBe('基础矿物');
    store.deleteFolder(folder);
    expect(store.state.folders).toEqual([]);
    expect(store.state.items).toEqual([34]);
    store.remove(34);
    expect(store.has(34)).toBe(false);
  });

  it('存进 localStorage，重新打开能读回；坏数据被忽略', async () => {
    const store = useQuickbarStore();
    store.add(40520);
    await nextTick();
    setActivePinia(createPinia());
    expect(useQuickbarStore().state.items).toEqual([40520]);

    localStorage.setItem('market-quickbar', '{"items":["x"],"folders":[{"id":1}]}');
    setActivePinia(createPinia());
    expect(useQuickbarStore().state).toEqual({ items: [], folders: [] });
  });
});
