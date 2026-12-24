import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  types: new Map<number, unknown>(),
  materials: new Map<number, unknown>(),
  dogma: new Map<number, unknown>(),
  groups: new Map<number, unknown>(),
}));

vi.mock('@/core/sde', () => ({
  getType: async (id: number) => store.types.get(id),
  getTypeMaterials: async (id: number) => store.materials.get(id),
  getTypeDogma: async (id: number) => store.dogma.get(id),
  getGroup: async (id: number) => store.groups.get(id),
  getCompressedTypeMap: async () => new Map([[22, 62568]]),
  listGroupsByCategory: async () => [],
  listTypeIdsByGroup: async () => [22, 62568, 28367],
}));

import { loadGroupItems, loadReprocessItem } from '../data';

const mat = { materials: [{ materialTypeID: 35, quantity: 3200 }] };

beforeEach(() => {
  store.types.clear();
  store.materials.clear();
  store.dogma.clear();
  store.groups.clear();
  store.groups.set(450, { groupID: 450, categoryID: 25 });
  store.groups.set(2, { groupID: 2, categoryID: 7 });
  store.types.set(22, { typeID: 22, groupID: 450, name: { en: 'Arkonor' }, portionSize: 100, volume: 16, published: true });
  store.types.set(62568, { typeID: 62568, groupID: 450, name: { en: 'Compressed Arkonor' }, portionSize: 100, volume: 0.16, published: true });
  store.types.set(28367, { typeID: 28367, groupID: 450, name: { en: 'Batch Compressed Arkonor' }, portionSize: 1, volume: 8.8, published: true });
  for (const id of [22, 62568, 28367]) {
    store.materials.set(id, { typeID: id, ...mat });
    store.dogma.set(id, { typeID: id, dogmaAttributes: [{ attributeID: 790, value: 60380 }], dogmaEffects: [] });
  }
});

describe('loadReprocessItem', () => {
  it('矿石：读出精炼技能与每份个数', async () => {
    const item = await loadReprocessItem(22);
    expect(item).toMatchObject({ kind: 'ore', portionSize: 100, skillID: 60380, compressed: false });
  });
  it('旧的批量压缩矿被淘汰', async () => {
    expect(await loadReprocessItem(28367)).toBeUndefined();
  });
  it('没有材料的物品不可精炼', async () => {
    store.materials.delete(22);
    expect(await loadReprocessItem(22)).toBeUndefined();
  });
  it('模块等非小行星物品按残骸处理，技能为 Scrapmetal Processing', async () => {
    store.types.set(100, { typeID: 100, groupID: 2, name: { en: 'Some Module' }, published: true });
    store.materials.set(100, { typeID: 100, materials: [{ materialTypeID: 34, quantity: 10 }] });
    store.dogma.set(100, { typeID: 100, dogmaAttributes: [], dogmaEffects: [] });
    expect(await loadReprocessItem(100)).toMatchObject({ kind: 'scrap', skillID: 12196, portionSize: 1 });
  });
});

describe('loadGroupItems', () => {
  it('列出原矿与压缩矿，过滤批量压缩矿，并标出压缩', async () => {
    const items = await loadGroupItems(450);
    expect(items.map((i) => [i.typeID, i.compressed])).toEqual([
      [22, false],
      [62568, true],
    ]);
  });
});
