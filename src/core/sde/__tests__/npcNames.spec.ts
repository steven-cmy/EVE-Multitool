import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildNpcNames } from '../../../../scripts/npcNames.mjs';
import { loadNpcNames, loadStationNames, npcCorporationsNamed, npcEntityName, resetNpcNames, searchStations, stationName } from '../npcNames';

const esi = new Map<number, string>();
const resolveStationNames = vi.fn(async (ids: number[]) => {
  for (const id of ids) esi.set(id, `ESI ${id}`);
  return esi;
});
vi.mock('@/core/esi/names', async (original) => ({
  ...(await original<typeof import('@/core/esi/names')>()),
  resolveStationNames: (ids: number[]) => resolveStationNames(ids),
  getCachedStationName: (id: number) => esi.get(id),
}));
vi.mock('../industry', () => ({
  loadSystemsIndex: async () => ({
    systems: [
      [30000142, 'Jita', '吉他', 10000002, 0.9, { ja: 'ジタ' }],
      [30000145, 'New Caldari', '新加达里', 10000002, 1, {}],
    ],
  }),
}));

const NAVY = 1000035;
const station = (stationID: number, over: object = {}) => ({
  stationID,
  solarSystemID: 30000142,
  celestialIndex: 4,
  orbitIndex: 4,
  orbitID: 40009082,
  ownerID: NAVY,
  operationID: 14,
  useOperationName: true,
  ...over,
});

const build = () =>
  buildNpcNames({
    stations: [
      station(60003760),
      station(60000001, { orbitIndex: undefined, useOperationName: false }),
      station(60000002, { solarSystemID: 30000145, celestialIndex: 1, orbitIndex: 1, orbitID: 1 }),
      station(60000003, { solarSystemID: 30000145, celestialIndex: 1, orbitIndex: 2, orbitID: 2 }),
    ],
    operations: [{ operationID: 14, operationName: { en: 'Assembly Plant', zh: '组装车间' } }],
    corporations: [
      { corporationID: NAVY, name: { en: 'Caldari Navy', zh: '加达里海军', de: 'Caldari Navy' } },
    ],
    factions: [[500001, { en: 'Caldari State', zh: '加达里合众国' }]],
    planetNames: new Map([['30000145:1', { en: 'New Caldari Prime', zh: '新加达里首星' }]]),
    getMoon: async (id: number) =>
      id === 1 ? { uniqueName: { en: 'Named Moon', zh: '专名卫星' } } : {},
  });

beforeEach(async () => {
  resetNpcNames();
  esi.clear();
  resolveStationNames.mockClear();
  const file = await build();
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(file)));
});

describe('NPC 名称', () => {
  it('空间站名按界面语言拼出来，和官方英文名的写法一致', async () => {
    await loadNpcNames();
    expect(stationName(60003760, 'en')).toBe('Jita IV - Moon 4 - Caldari Navy Assembly Plant');
    expect(stationName(60003760, 'zh')).toBe('吉他 IV - 卫星 4 - 加达里海军 组装车间');
    // 德语用英文的 Moon；没有译名的部分回退到英文
    expect(stationName(60003760, 'de')).toBe('Jita IV - Moon 4 - Caldari Navy Assembly Plant');
    expect(stationName(60000001, 'ja')).toBe('ジタ IV - Caldari Navy');
  });

  it('所绕天体有专名的用专名，只有行星有专名时接上卫星序号', async () => {
    await loadNpcNames();
    expect(stationName(60000002, 'zh')).toBe('专名卫星 - 加达里海军 组装车间');
    expect(stationName(60000003, 'zh')).toBe('新加达里首星 - 卫星 2 - 加达里海军 组装车间');
  });

  it('NPC 军团和势力有译名，玩家的没有', async () => {
    await loadNpcNames();
    expect(npcEntityName(NAVY, 'zh')).toBe('加达里海军');
    expect(npcEntityName(500001, 'zh')).toBe('加达里合众国');
    expect(npcEntityName(98000001, 'zh')).toBeUndefined();
  });

  it('按名称搜空间站：任一语言、行星和卫星序号、ID', async () => {
    expect(await searchStations('jita 4-4')).toEqual([60003760]);
    expect(await searchStations('吉他 组装')).toEqual([60003760]);
    expect(await searchStations('JITA - caldari')).toEqual([60000001, 60003760]);
    expect(await searchStations('60000002')).toEqual([60000002]);
    expect(await searchStations('吉他 assembly')).toEqual([]);
    expect(await searchStations(' - ')).toEqual([]);
  });

  it('按任一语言的全名找 NPC 军团，不含势力', async () => {
    await loadNpcNames();
    expect(npcCorporationsNamed(' caldari navy ')).toEqual([NAVY]);
    expect(npcCorporationsNamed('加达里海军')).toEqual([NAVY]);
    expect(npcCorporationsNamed('Caldari')).toEqual([]);
    expect(npcCorporationsNamed('Caldari State')).toEqual([]);
  });

  it('只为索引里没有的空间站问 ESI；玩家建筑不问', async () => {
    await loadStationNames([60003760, 60099999, 1_040_000_000_001]);
    expect(resolveStationNames).toHaveBeenCalledExactlyOnceWith([60099999]);
    expect(stationName(60099999, 'zh')).toBe('ESI 60099999');
  });

  it('索引读不到时全部用 ESI 的英文名', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    await loadStationNames([60003760]);
    expect(stationName(60003760, 'zh')).toBe('ESI 60003760');
  });
});
