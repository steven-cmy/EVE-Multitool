import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCelestialCaches, resolveCelestialNames } from '../celestials';
import { pickLocale } from '../locale';
import { toRoman } from '../npcNames';

vi.mock('../npcNames', async (original) => ({
  ...(await original<typeof import('../npcNames')>()),
  loadStationNames: async () => {},
  stationNames: (id: number) => ({ en: `Station ${id}`, zh: `空间站 ${id}` }),
}));

const JITA = 30000142;
const records: Record<string, unknown> = {
  [`mapSolarSystems/${JITA}`]: {
    solarSystemID: JITA,
    name: { en: 'Jita', zh: '吉他' },
    starID: 40000001,
    planetIDs: [40000004, 40000009],
    stargateIDs: [50000001],
  },
  'mapSolarSystems/30000140': { solarSystemID: 30000140, name: { en: 'Maurasi' } },
  'mapPlanets/40000004': { celestialIndex: 4, solarSystemID: JITA },
  'mapPlanets/40000009': { celestialIndex: 9, solarSystemID: JITA, uniqueName: { en: 'Eon Prime' } },
  'mapMoons/40000014': { orbitID: 40000004, orbitIndex: 4, solarSystemID: JITA },
  'mapMoons/40000019': { orbitID: 40000009, orbitIndex: 1, solarSystemID: JITA },
  'mapMoons/40000020': { orbitID: 40000009, orbitIndex: 2, solarSystemID: JITA, uniqueName: { en: 'Named Moon' } },
  'mapMoons/40000099': { orbitID: 40000098, orbitIndex: 1, solarSystemID: 30000001 },
  'mapAsteroidBelts/40000024': { orbitID: 40000004, orbitIndex: 2, solarSystemID: JITA },
  'mapStargates/50000001': { destination: { solarSystemID: 30000140 }, solarSystemID: JITA },
};
const getSdeRecord = vi.fn(async (table: string, id: number) => records[`${table}/${id}`]);
vi.mock('../queries', () => ({
  getSdeRecord: (table: string, id: number) => getSdeRecord(table, id),
}));

beforeEach(() => {
  resetCelestialCaches();
  getSdeRecord.mockClear();
});

it('罗马数字', () => {
  expect([1, 4, 9, 14, 18].map(toRoman)).toEqual(['I', 'IV', 'IX', 'XIV', 'XVIII']);
});

describe('resolveCelestialNames', () => {
  it('按 CCP 的规则拼名称，有专名的用专名', async () => {
    const ids = [40000001, 40000004, 40000009, 40000014, 40000019, 40000020, 40000024, 50000001, 60003760];
    const found = [...(await resolveCelestialNames(JITA, ids)).values()];
    expect(found.map((name) => name.en)).toEqual([
      'Jita - Star',
      'Jita IV',
      'Eon Prime',
      'Jita IV - Moon 4',
      'Eon Prime - Moon 1',
      'Named Moon',
      'Jita IV - Asteroid Belt 2',
      'Stargate (Maurasi)',
      'Station 60003760',
    ]);
    expect(found.map((name) => pickLocale(name, 'zh'))).toEqual([
      '吉他 - 恒星',
      '吉他 IV',
      'Eon Prime',
      '吉他 IV - 卫星 4',
      'Eon Prime - 卫星 1',
      'Named Moon',
      '吉他 IV - 小行星带 2',
      '星门 (Maurasi)',
      '空间站 60003760',
    ]);
  });

  it('玩家建筑、别的星系的天体、不存在的 ID 没有条目，也不再查', async () => {
    const ids = [1_040_000_000_000, 40000099, 40000500];
    expect((await resolveCelestialNames(JITA, ids)).size).toBe(0);
    const calls = getSdeRecord.mock.calls.length;
    await resolveCelestialNames(JITA, ids);
    expect(getSdeRecord).toHaveBeenCalledTimes(calls);
  });

  it('网络出错不记失败，下次再试', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    getSdeRecord.mockRejectedValueOnce(new Error('offline'));
    expect((await resolveCelestialNames(JITA, [40000014])).size).toBe(0);
    expect((await resolveCelestialNames(JITA, [40000014])).get(40000014)?.en).toBe('Jita IV - Moon 4');
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
