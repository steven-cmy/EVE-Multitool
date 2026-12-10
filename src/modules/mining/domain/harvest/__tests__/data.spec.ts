import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  types: new Map<number, unknown>(),
  dogma: new Map<number, unknown>(),
}));

vi.mock('@/core/sde', () => ({
  getType: async (id: number) => store.types.get(id),
  getTypeDogma: async (id: number) => store.dogma.get(id),
  listTypeIdsByGroup: async (group: number) => (group === 737 ? [25266, 25812] : [60314, 90593]),
}));

import { loadHarvestCatalog } from '../data';

const dogma = (pairs: Record<number, number>) => ({
  dogmaAttributes: Object.entries(pairs).map(([id, value]) => ({ attributeID: Number(id), value })),
  dogmaEffects: [],
});
const type = (typeID: number, en: string, metaLevel = 0) => ({ typeID, name: { en }, metaLevel });

beforeEach(() => {
  store.types.clear();
  store.dogma.clear();
  store.types.set(25266, type(25266, 'Gas Cloud Scoop I'));
  store.dogma.set(25266, dogma({ 73: 30000, 77: 10, 277: 1 }));
  store.types.set(25812, type(25812, 'Gas Cloud Scoop II', 5));
  store.dogma.set(25812, dogma({ 73: 40000, 77: 20, 277: 5, 3153: 1, 3154: 34 }));
  store.types.set(60314, type(60314, 'Gas Cloud Harvester II', 5));
  store.dogma.set(60314, dogma({ 73: 80000, 77: 100, 277: 5, 3153: 1, 3154: 34 }));
  // 深渊模块没有数值，应被跳过
  store.types.set(90593, type(90593, 'Abyssal Gas Cloud Harvester', 10));
  store.dogma.set(90593, dogma({}));
  store.types.set(32880, type(32880, 'Venture'));
  store.dogma.set(32880, dogma({ 14: 3, 102: 2, 1556: 5000, 3237: -5, 3239: 100 }));
  store.types.set(27239, type(27239, "'Alchemist' Gas Harvesting GH-805"));
  store.dogma.set(27239, dogma({ 66: -5 }));
  store.types.set(27240, type(27240, "'Alchemist' Gas Harvesting GH-801"));
  store.dogma.set(27240, dogma({ 66: -1 }));
});

describe('loadHarvestCatalog', () => {
  it('读出模块（跳过没有数值的）、读不到的舰船被忽略、植入体按强度降序', async () => {
    const catalog = await loadHarvestCatalog();
    expect(catalog.modules.map((entry) => entry.module.typeID)).toEqual([25266, 25812, 60314]);
    expect(catalog.ships.map((entry) => entry.ship.typeID)).toEqual([32880]);
    expect(catalog.ships[0].ship).toMatchObject({ turretSlots: 2, miningHold: 5000 });
    expect(catalog.implants.map((entry) => entry.durationPercent)).toEqual([-1, -5]);
  });
});
