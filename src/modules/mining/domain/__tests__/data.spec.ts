import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  types: new Map<number, unknown>(),
  dogma: new Map<number, unknown>(),
  lists: new Map<number, unknown>(),
}));

vi.mock('@/core/sde', () => ({
  getType: async (id: number) => store.types.get(id),
  getTypeDogma: async (id: number) => store.dogma.get(id),
  getTypeList: async (id: number) => store.lists.get(id),
  getCompressedTypeMap: async () => new Map([[1230, 62516]]),
  listTypeIdsByGroup: async (group: number) =>
    group === 483 ? [17912] : group === 54 ? [37451, 90460] : group === 482 ? [60283] : group === 546 ? [28576, 28578] : [],
}));

const items = vi.hoisted(() => ({
  rows: [] as unknown[],
}));
vi.mock('@/modules/reprocess/domain/data', () => ({
  loadGroupItems: async () => items.rows,
}));

import { loadMiningCatalog, loadOreRows, loadOreSet } from '../data';

const dogma = (pairs: Record<number, number>) => ({
  dogmaAttributes: Object.entries(pairs).map(([id, value]) => ({ attributeID: Number(id), value })),
  dogmaEffects: [],
});
const type = (typeID: number, en: string, groupID = 0) => ({ typeID, groupID, name: { en } });

beforeEach(() => {
  store.types.clear();
  store.dogma.clear();
  store.lists.clear();
  store.types.set(17912, type(17912, 'Modulated Strip Miner II', 483));
  store.dogma.set(17912, dogma({ 73: 45000, 77: 120, 182: 3386, 277: 5, 604: 482 }));
  store.types.set(37451, type(37451, 'Ice Mining Laser II', 54));
  store.dogma.set(37451, dogma({ 73: 300000, 77: 1000, 182: 16281, 277: 5 }));
  store.types.set(90460, type(90460, 'Abyssal Mining Laser', 54));
  store.dogma.set(90460, dogma({ 182: 3386 }));
  store.types.set(60283, type(60283, 'Simple Asteroid Mining Crystal Type B II', 482));
  store.dogma.set(60283, dogma({ 782: 1.8, 3161: 0.8, 3148: 258 }));
  store.types.set(28576, type(28576, 'Mining Laser Upgrade II', 546));
  store.dogma.set(28576, dogma({ 434: 9 }));
  store.types.set(28578, type(28578, 'Ice Harvester Upgrade II', 546));
  store.dogma.set(28578, dogma({ 780: -9 }));
  store.types.set(22544, type(22544, 'Hulk', 543));
  store.dogma.set(22544, dogma({ 14: 2, 1556: 11500, 3181: 3 }));
  store.types.set(22535, type(22535, 'MX-1005'));
  store.dogma.set(22535, dogma({ 434: 5 }));
  store.dogma.set(3386, dogma({ 434: 5 }));
  store.dogma.set(3410, dogma({ 434: 5 }));
  store.dogma.set(16281, dogma({ 780: -5 }));
});

describe('loadMiningCatalog', () => {
  it('矿机（跳过没有数值的）、晶体、增幅器、植入体、舰船（读不到的忽略）', async () => {
    const catalog = await loadMiningCatalog();
    expect(catalog.modules.map((entry) => [entry.value.typeID, entry.value.kind])).toEqual([
      [17912, 'ore'],
      [37451, 'ice'],
    ]);
    expect(catalog.crystals.map((entry) => entry.value.typeID)).toEqual([60283]);
    expect(catalog.crystals[0]!.value.groupID).toBe(482);
    expect(catalog.upgrades.map((entry) => [entry.value.kind, entry.value.percent])).toEqual([
      ['ore', 9],
      ['ice', -9],
    ]);
    expect(catalog.implants.map((entry) => entry.value.typeID)).toEqual([22535]);
    expect(catalog.ships.map((entry) => entry.value.typeID)).toEqual([22544]);
    expect(catalog.skillBonus).toEqual({ mining: 5, astrogeology: 5, iceHarvesting: -5 });
  });
});

describe('loadOreSet', () => {
  it('读出晶体生效的矿石列表；没有 id 或读不到返回 undefined', async () => {
    store.lists.set(258, { typeListID: 258, includedTypeIDs: [11396], includedGroupIDs: [468] });
    const set = await loadOreSet(258);
    expect([...set!.typeIDs]).toEqual([11396]);
    expect([...set!.groupIDs]).toEqual([468]);
    expect(await loadOreSet(undefined)).toBeUndefined();
    expect(await loadOreSet(999)).toBeUndefined();
  });
});

describe('loadOreRows', () => {
  it('压缩矿并入对应原矿的那一行，没有压缩版本的原矿只有原矿', async () => {
    const mats = [{ materialTypeID: 34, quantity: 400 }];
    items.rows = [
      { typeID: 1230, compressed: false, portionSize: 100, materials: mats },
      { typeID: 62516, compressed: true, portionSize: 100, materials: mats },
      { typeID: 1228, compressed: false, portionSize: 100, materials: mats },
    ];
    const rows = await loadOreRows(462);
    expect(rows.map((row) => [row.raw.typeID, row.compressed?.typeID, row.compressedPerRaw])).toEqual([
      [1230, 62516, 1],
      [1228, undefined, 1],
    ]);
  });
});
