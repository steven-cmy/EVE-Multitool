// @vitest-environment jsdom
import { nextTick } from 'vue';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  FLEET_KEY,
  addMiner,
  combineGasRates,
  combineOreRates,
  fleetTotals,
  removeMiner,
  resetSharedFleet,
  sharedFleet,
  type MinerInfo,
  type MiningRate,
} from '../fleet';
import type { OreMining } from '../setup';
import { DEFAULT_SETUP, STORAGE_KEY } from '../sharedSetup';

beforeEach(() => {
  localStorage.clear();
  resetSharedFleet();
});

const info = (m3PerHour: number, effective = m3PerHour, hold?: number): MinerInfo => ({
  character: 'c',
  ship: 's',
  module: 'm',
  count: 1,
  cycleSeconds: 60,
  m3PerHour,
  effectiveM3PerHour: effective,
  holdCapacity: hold,
  holdFillSeconds: undefined,
});

const rate = (m3: number, crystal?: number): MiningRate => ({
  kind: 'ore',
  mine: () =>
    ({
      result: { effectiveM3PerHour: m3 },
      crystal: crystal === undefined ? undefined : { typeID: crystal },
      crystalState: crystal === undefined ? 'none' : 'applied',
    }) as unknown as OreMining,
  crystalName: (id) => `crystal ${id}`,
  info: info(m3),
});

describe('多矿工合计', () => {
  it('每种矿石的产量是各矿工之和，晶体去重', () => {
    const fleet = combineOreRates(
      [
        { label: 'a', rate: rate(100, 1) },
        { label: 'b', rate: rate(50, 1) },
        { label: 'c', rate: rate(25) },
      ],
      0,
    )!;
    expect(fleet.mine({ typeID: 1, groupID: 1 })).toEqual({
      m3PerHour: 175,
      perMiner: [100, 50, 25],
      crystals: [{ state: 'applied', name: 'crystal 1' }],
    });
    expect(fleet.haulCapacity).toBeUndefined();
    expect(combineOreRates([], 10)).toBeUndefined();
  });

  it('合计行与气云合计', () => {
    expect(fleetTotals([info(100, 80, 5000), info(50)])).toEqual({
      m3PerHour: 150,
      effectiveM3PerHour: 130,
      holdCapacity: 5000,
    });
    expect(
      combineGasRates([
        { label: 'a', rate: { info: info(10, 10, 100) } },
        { label: 'b', rate: { info: info(20, 20, 200) } },
      ]),
    ).toEqual({ m3PerHour: 30, holdCapacity: 300, labels: ['a', 'b'], perMiner: [10, 20] });
  });
});

describe('多矿工配置', () => {
  it('旧的单人配置就是第一个矿工，原样保留', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ shipOre: 17480, count: 1, profileId: 'p', profileChosen: true }));
    const fleet = sharedFleet();
    expect(fleet.miners).toHaveLength(1);
    expect(fleet.miners[0]!.setup).toMatchObject({ shipOre: 17480, count: 1, profileId: 'p' });
  });

  it('新矿工复制第一个，之后独立修改并持久化', async () => {
    const fleet = sharedFleet();
    fleet.miners[0]!.setup.shipOre = 17480;
    fleet.miners[0]!.setup.manualLevels = { 3386: 4 };
    const id = addMiner(fleet);
    const second = fleet.miners[1]!.setup;
    expect(second).toMatchObject({ shipOre: 17480, manualLevels: { 3386: 4 } });

    second.shipOre = 22548;
    second.manualLevels[3386] = 1;
    expect(fleet.miners[0]!.setup).toMatchObject({ shipOre: 17480, manualLevels: { 3386: 4 } });

    await nextTick();
    resetSharedFleet();
    const reloaded = sharedFleet();
    expect(reloaded.miners.map((miner) => miner.id)).toEqual(['lead', id]);
    expect(reloaded.miners[1]!.setup).toMatchObject({ shipOre: 22548, manualLevels: { 3386: 1 } });
  });

  it('移除矿工；移除第一个时第二个顶上，运输船不变；至少留一个', async () => {
    const fleet = sharedFleet();
    fleet.miners[0]!.setup.haulCapacity = 9000;
    const second = addMiner(fleet);
    addMiner(fleet);
    fleet.miners[1]!.setup.shipOre = 1;
    fleet.miners[2]!.setup.shipOre = 2;
    await nextTick();

    expect(removeMiner(fleet, 'lead')).toBe('lead');
    expect(fleet.miners.map((miner) => miner.setup.shipOre)).toEqual([1, 2]);
    expect(fleet.miners[0]!.setup.haulCapacity).toBe(9000);
    expect(fleet.miners.some((miner) => miner.id === second)).toBe(false);

    expect(removeMiner(fleet, fleet.miners[1]!.id)).toBe('lead');
    expect(removeMiner(fleet, 'lead')).toBe('lead');
    expect(fleet.miners).toHaveLength(1);
    await nextTick();
    expect(JSON.parse(localStorage.getItem(FLEET_KEY)!)).toEqual([]);
  });

  it('矿工存储损坏时只剩第一个；缺项用默认值', () => {
    localStorage.setItem(FLEET_KEY, '{oops');
    expect(sharedFleet().miners).toHaveLength(1);
    resetSharedFleet();
    localStorage.setItem(FLEET_KEY, JSON.stringify([null, { id: 'x', setup: { shipOre: 5 } }]));
    const fleet = sharedFleet();
    expect(fleet.miners).toHaveLength(2);
    expect(fleet.miners[1]!.setup).toMatchObject({ shipOre: 5, shipIce: DEFAULT_SETUP.shipIce, crystal: 'auto' });
  });
});
