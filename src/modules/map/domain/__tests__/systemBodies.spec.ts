import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSystemBodies, planetOf, type SystemBodies } from '../systemBodies';

const at = (x: number) => ({ x, y: 0, z: 0 });
const name = (en: string, zh: string) => ({ en, zh });

const systems: Record<number, unknown> = {
  1: { name: name('Jita', '吉他'), starID: 10, planetIDs: [20], stargateIDs: [50] },
  2: { name: name('Perimeter', '皮尔米特'), securityStatus: 0.95 },
  3: { name: name('J104859', 'J104859'), starID: 11, planetIDs: [] },
};
const base: Record<string, unknown> = {
  'mapStars/10': { typeID: 6, radius: 5, statistics: { temperature: 4000 } },
  'mapStars/11': { typeID: 6, radius: 5 },
  'mapSecondarySuns/70': { typeID: 7, effectBeaconTypeID: 8, position: at(9) },
  'mapPlanets/20': {
    typeID: 11,
    celestialIndex: 4,
    position: at(100),
    radius: 3,
    moonIDs: [30],
    asteroidBeltIDs: [40],
  },
  'mapMoons/30': {
    typeID: 14,
    orbitID: 20,
    orbitIndex: 4,
    position: at(110),
    npcStationIDs: [60],
  },
  'mapAsteroidBelts/40': { typeID: 15, orbitID: 20, orbitIndex: 1, position: at(120) },
  'mapStargates/50': {
    typeID: 16,
    position: at(200),
    destination: { solarSystemID: 2, stargateID: 51 },
  },
  'npcStations/60': {
    typeID: 52,
    orbitID: 30,
    ownerID: 90,
    operationID: 80,
    useOperationName: true,
    position: at(111),
  },
  'npcStations/61': { typeID: 52, orbitID: 10, ownerID: 90, position: at(1) },
  'npcCorporations/90': { name: name('Caldari Navy', '加达里海军') },
  'stationOperations/80': { operationName: name('Assembly Plant', '组装工厂'), services: [5] },
  'stationServices/5': { serviceName: name('Cloning', '克隆') },
};
let records = base;
const groups: Record<number, unknown> = {
  8: { name: name('Moon', '卫星') },
  9: { name: name('Asteroid Belt', '小行星带') },
  10: { name: name('Stargate', '星门') },
};
vi.mock('@/core/sde/queries', () => ({
  getSdeRecord: async (table: string, id: number) => records[`${table}/${id}`],
  getSolarSystem: async (id: number) => systems[id],
  getGroup: async (id: number) => groups[id],
  getType: async (id: number) => ({ name: { en: `Type ${id}` } }),
}));
const unlisted = vi.fn<(id: number) => Promise<{ sunIDs: number[]; stationIDs: number[] }>>();
vi.mock('@/shared/route/universe', () => ({ loadUnlistedBodies: (id: number) => unlisted(id) }));

beforeEach(() => {
  records = base;
  unlisted.mockReset().mockResolvedValue({ sunIDs: [], stationIDs: [] });
});

const names = (state: SystemBodies | undefined) =>
  Object.fromEntries((state?.bodies ?? []).map((body) => [body.id, body.name]));

describe('loadSystemBodies', () => {
  it('按所选语言拼出各种实体的名称', async () => {
    const result = await loadSystemBodies(1, 'zh');
    expect(result).toMatchObject({ loading: false, failed: 0 });
    expect(names(result)).toEqual({
      10: '吉他',
      20: '吉他 IV',
      30: '吉他 IV - 卫星 4',
      40: '吉他 IV - 小行星带 1',
      50: '星门 (皮尔米特)',
      60: '吉他 IV - 卫星 4 - 加达里海军 组装工厂',
    });
    const byID = new Map(result!.bodies.map((body) => [body.id, body]));
    expect(byID.get(50)?.destination).toMatchObject({ systemID: 2, gateID: 51, security: 0.95 });
    expect(byID.get(60)?.station?.services).toEqual(['克隆']);
    expect(planetOf(byID.get(60)!, byID)?.id).toBe(20);
    expect(planetOf(byID.get(50)!, byID)).toBeUndefined();
  });

  it('行星和星门先报告，卫星和空间站随后补上', async () => {
    const seen: [number, boolean][] = [];
    await loadSystemBodies(1, 'en', (state) => seen.push([state.bodies.length, state.loading]));
    expect(seen).toEqual([
      [3, true],
      [5, true],
      [6, false],
    ]);
  });

  it('取不到的记录计数，其它实体照常', async () => {
    records = { ...base, 'mapAsteroidBelts/40': undefined };
    const result = await loadSystemBodies(1, 'en');
    expect(result?.failed).toBe(1);
    expect(result?.bodies.map((body) => body.id)).toEqual([10, 20, 50, 30, 60]);
  });

  it('没有星门的虫洞星系带上效应恒星；直接绕恒星的空间站也在', async () => {
    unlisted.mockResolvedValue({ sunIDs: [70], stationIDs: [61] });
    const result = await loadSystemBodies(3, 'en');
    expect(result?.bodies.map((body) => body.kind)).toEqual(['star', 'effect', 'station']);
    expect(result?.bodies[1]).toMatchObject({ name: 'Type 7', effect: 'Type 8' });
  });

  it('SDE 里没有的星系返回 undefined', async () => {
    expect(await loadSystemBodies(999, 'en')).toBeUndefined();
  });
});
