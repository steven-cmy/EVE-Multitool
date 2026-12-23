import { describe, expect, it } from 'vitest';
import { createStarbasesCollector } from '../../../../../scripts/starbases.mjs';
import { buildStarbaseData } from '../data';
import { addRow, cleanPlan, defaultPlan, parsePlan, planQuery, type PlanRow } from '../plan';
import {
  amountForHours,
  canAnchor,
  charterOf,
  fuelStats,
  loadOf,
  shieldResists,
  stackResonance,
  strontiumStats,
  uniformEhp,
} from '../stats';
import { ammoFor, compareAmmo, weaponRows, weaponStats, weaponTotals } from '../weapons';

/** 数值取自 SDE（2026-12-17 版）的艾玛大型控制塔 */
const TOWER = 12235;
const EM_ARRAY = 17187;
const KINETIC_ARRAY = 17184;
const LASER = 16694;
const CRUISE = 16696;
const MULTIFREQUENCY = 17686;
const RADIO = 17682;
const FACTION_CRYSTAL = 17690;
const MEDIUM_CRYSTAL = 262;
const MISSILE = 202;
const REACTOR = 16869;
const FUEL = 4247;
const STRONTIUM = 16275;
const CHARTER = 24592;

const attributes = (values: Record<number, number>) =>
  Object.entries(values).map(([id, value]) => ({ attributeID: Number(id), value }));

const collect = () => {
  const collector = createStarbasesCollector();
  collector.addGroup({ groupID: 365, categoryID: 23, name: { en: 'Control Tower' } });
  collector.addGroup({ groupID: 444, categoryID: 23, name: { en: 'Shield Hardening Array' } });
  collector.addGroup({ groupID: 430, categoryID: 23, name: { en: 'Mobile Laser Sentry' } });
  collector.addGroup({ groupID: 438, categoryID: 23, name: { en: 'Mobile Reactor' } });
  collector.addGroup({ groupID: 6, categoryID: 6, name: { en: 'Not a starbase' } });
  const type = (typeID: number, groupID: number, extra = {}) =>
    collector.addType({ typeID, groupID, published: true, ...extra });
  type(TOWER, 365, { capacity: 140000 });
  type(4361, 365, { published: false, capacity: 1000000 });
  type(EM_ARRAY, 444);
  type(KINETIC_ARRAY, 444);
  type(LASER, 430);
  collector.addGroup({ groupID: 417, categoryID: 23, name: { en: 'Mobile Missile Sentry' } });
  type(CRUISE, 417);
  type(MULTIFREQUENCY, 86);
  type(RADIO, 86);
  type(FACTION_CRYSTAL, 86);
  type(MEDIUM_CRYSTAL, 86);
  type(MISSILE, 386);
  type(REACTOR, 438);
  type(FUEL, 1136, { volume: 5 });
  type(STRONTIUM, 423, { volume: 3 });
  type(CHARTER, 652, { volume: 0.1 });
  collector.addDogma({
    typeID: TOWER,
    dogmaAttributes: attributes({
      9: 8e6,
      11: 5e6,
      48: 5500,
      263: 4e7,
      265: 1e7,
      728: 25,
      750: 50,
      271: 1,
      272: 0.5,
      273: 0.75,
      274: 1,
      1031: 3,
      1233: 50000,
    }),
  });
  const array = (typeID: number, multiplier: Record<number, number>) =>
    collector.addDogma({
      typeID,
      dogmaAttributes: attributes({
        30: 150000,
        50: 250,
        130: 1,
        131: 1,
        132: 1,
        133: 1,
        ...multiplier,
      }),
    });
  array(EM_ARRAY, { 133: 0.75 });
  array(KINETIC_ARRAY, { 131: 0.75 });
  collector.addDogma({
    typeID: LASER,
    dogmaAttributes: attributes({
      30: 450000,
      50: 0,
      51: 13500,
      54: 375000,
      64: 40,
      76: 500000,
      128: 4,
      158: 100000,
      604: 86,
    }),
  });
  collector.addDogma({
    typeID: CRUISE,
    dogmaAttributes: attributes({
      30: 40000,
      50: 40,
      76: 500000,
      212: 1,
      506: 24000,
      604: 386,
      645: 2,
      646: 2.5,
    }),
  });
  const crystal = (typeID: number, em: number, thermal: number, range: number, extra = {}) =>
    collector.addDogma({
      typeID,
      dogmaAttributes: attributes({ 114: em, 118: thermal, 120: range, 128: 4, ...extra }),
    });
  crystal(MULTIFREQUENCY, 56, 40, 0.5);
  crystal(RADIO, 40, 0, 1.6);
  crystal(FACTION_CRYSTAL, 70, 50, 0.5, { 1692: 4 });
  crystal(MEDIUM_CRYSTAL, 14, 10, 0.5, { 128: 2 });
  collector.addDogma({
    typeID: MISSILE,
    dogmaAttributes: attributes({ 37: 4700, 114: 375, 281: 14000 }),
  });
  collector.addDogma({
    typeID: REACTOR,
    dogmaAttributes: attributes({ 30: 250000, 50: 3000, 1032: 0.4 }),
  });
  collector.addResources({
    typeID: TOWER,
    resources: [
      { purpose: 4, quantity: 400, resourceTypeID: STRONTIUM },
      {
        purpose: 1,
        quantity: 1,
        resourceTypeID: CHARTER,
        factionID: 500003,
        minSecurityLevel: 0.45,
      },
      { purpose: 1, quantity: 40, resourceTypeID: FUEL },
    ],
  });
  return collector.finish();
};

const data = buildStarbaseData(collect());
const tower = data.towerByID.get(TOWER)!;
const row = (typeID: number, quantity = 1, online = true): PlanRow => ({
  typeID,
  quantity,
  online,
});

describe('SDE 收集', () => {
  it('控制塔带燃料表，未发布的不收，燃料体积单独列出', () => {
    expect(data.towers.map((item) => item.typeID)).toEqual([TOWER]);
    expect(tower).toMatchObject({
      size: 3,
      cpu: 5500,
      power: 5e6,
      resonance: [1, 1, 0.75, 0.5],
      fuel: { typeID: FUEL, perHour: 40 },
      strontium: { typeID: STRONTIUM, perHour: 400 },
      charters: [{ typeID: CHARTER, perHour: 1, factionID: 500003, minSecurity: 0.45 }],
    });
    expect(data.volumes).toEqual({ [FUEL]: 5, [STRONTIUM]: 3, [CHARTER]: 0.1 });
  });

  it('只有强化阵列带承伤倍率，分组只留有建筑的', () => {
    expect(data.structureByID.get(EM_ARRAY)!.resonance).toEqual([0.75, 1, 1, 1]);
    expect(data.structureByID.get(LASER)!.resonance).toBeUndefined();
    expect(Object.keys(data.groups)).toEqual(['417', '430', '438', '444']);
  });
});

describe('负载和抗性', () => {
  it('离线的建筑不占 CPU 和能量栅格，也不加抗性', () => {
    const rows = [row(EM_ARRAY, 2), row(LASER, 3), row(KINETIC_ARRAY, 5, false)];
    expect(loadOf(rows, data)).toEqual({ cpu: 500, power: 1_650_000 });
    expect(shieldResists(tower, [row(EM_ARRAY, 1, false)], data)).toEqual([0, 0, 0.25, 0.5]);
  });

  it('同类强化阵列有叠加惩罚，控制塔自带的抗性不参与', () => {
    expect(stackResonance([0.75])).toBeCloseTo(0.75);
    // 第二座只剩 86.9% 的效果
    expect(stackResonance([0.75, 1, 0.75])).toBeCloseTo(0.75 * (1 - 0.25 * 0.86912), 5);
    const resists = shieldResists(tower, [row(EM_ARRAY, 2), row(KINETIC_ARRAY)], data);
    expect(resists[0]).toBeCloseTo(0.413, 3);
    expect(resists[1]).toBe(0);
    expect(resists[2]).toBeCloseTo(1 - 0.75 * 0.75);
    expect(resists[3]).toBe(0.5);
  });

  it('有效护盾按四种伤害均分', () => {
    expect(uniformEhp(100, [0, 0, 0, 0])).toBe(100);
    expect(uniformEhp(100, [0.5, 0.5, 0.5, 0.5])).toBe(200);
  });

  it('按安全等级判断能不能锚定', () => {
    const reactor = data.structureByID.get(REACTOR)!;
    expect(['high', 'low', 'null'].map((space) => canAnchor(reactor, space as 'high'))).toEqual([
      false,
      true,
      true,
    ]);
    const lowOnly = { ...reactor, securityMin: 0.1 };
    expect(canAnchor(lowOnly, 'null')).toBe(false);
  });
});

describe('炮台', () => {
  const laser = data.structureByID.get(LASER)!;
  const cruise = data.structureByID.get(CRUISE)!;
  const ammo = (typeID: number) => data.ammo!.find((item) => item.typeID === typeID)!;

  it('只收炮台装得下的弹药，尺寸不对的不收', () => {
    expect(ammoFor(laser, data).map((item) => item.typeID)).toEqual([
      RADIO,
      MULTIFREQUENCY,
      FACTION_CRYSTAL,
    ]);
    expect(ammoFor(cruise, data).map((item) => item.typeID)).toEqual([MISSILE]);
    expect(ammoFor(data.structureByID.get(REACTOR)!, data)).toEqual([]);
    expect(data.ammo).toHaveLength(4);
  });

  it('炮的伤害和射程计入控制塔加成，没有加成的失准范围不变', () => {
    const stats = weaponStats(tower, laser, ammo(MULTIFREQUENCY))!;
    // (56 + 40) × 40 × 1.25 = 4800，每 13.5 秒一次
    expect(stats.volley).toBeCloseTo(4800);
    expect(stats.dps).toBeCloseTo(4800 / 13.5);
    expect(stats.dpsByType.map((value) => Math.round(value * 13.5))).toEqual([2800, 2000, 0, 0]);
    expect(stats.range).toBeCloseTo(375000 * 1.5 * 0.5);
    expect(stats.falloff).toBe(100000);
  });

  it('导弹射程是速度乘飞行时间，射速加成缩短间隔', () => {
    const plain = weaponStats(tower, cruise, ammo(MISSILE))!;
    expect(plain.dps).toBeCloseTo(15.625);
    expect(plain.range).toBeCloseTo(4700 * 2 * 14 * 2.5);
    expect(plain.falloff).toBeUndefined();
    const caldari = { ...tower, bonuses: { 417: { cycle: -25, velocity: 50 } } };
    const fast = weaponStats(caldari, cruise, ammo(MISSILE))!;
    expect(fast.cycle).toBe(18);
    expect(fast.dps).toBeCloseTo(375 / 18);
    expect(fast.range).toBeCloseTo(plain.range * 1.5);
  });

  it('弹药按 DPS 排序，默认用最高的普通弹药', () => {
    expect(compareAmmo(tower, laser, data).map((item) => item.ammo.typeID)).toEqual([
      FACTION_CRYSTAL,
      MULTIFREQUENCY,
      RADIO,
    ]);
    const used = (ammoID?: number) =>
      weaponRows(tower, [{ ...row(LASER), ...(ammoID ? { ammo: ammoID } : {}) }], data)[0]!.ammo
        .typeID;
    expect(used()).toBe(MULTIFREQUENCY);
    expect(used(RADIO)).toBe(RADIO);
  });

  it('总和只算在线炮台，按数量相乘', () => {
    const rows = weaponRows(tower, [row(LASER, 3), row(CRUISE, 5, false), row(REACTOR)], data);
    expect(rows).toHaveLength(2);
    expect(weaponTotals(rows).dps).toBeCloseTo((4800 / 13.5) * 3);
    expect(weaponTotals([])).toEqual({ dps: 0, volley: 0, dpsByType: [0, 0, 0, 0] });
  });

  it('选的弹药写进网址，用不了的弹药去掉', () => {
    const rows = [{ ...row(LASER, 2, false), ammo: RADIO }];
    expect(planQuery({ ...defaultPlan(), rows }).items).toBe(`${LASER}x2a${RADIO}o`);
    expect(parsePlan({ items: `${LASER}x2a${RADIO}o` }).rows).toEqual(rows);
    const plan = { ...defaultPlan(), tower: TOWER };
    expect(cleanPlan({ ...plan, rows }, data).rows).toEqual(rows);
    expect(cleanPlan({ ...plan, rows: [{ ...row(LASER), ammo: MISSILE }] }, data).rows).toEqual([
      row(LASER),
    ]);
  });
});

describe('燃料', () => {
  it('装满燃料舱能撑 700 小时', () => {
    expect(fuelStats(tower, undefined, data)).toMatchObject({
      capacity: 28000,
      amount: 28000,
      hours: 700,
      volume: 140000,
      overCapacity: false,
      charters: 0,
    });
  });

  it('宪章占用燃料舱，只在高安并选了势力时才算', () => {
    const plan = { ...defaultPlan(), charter: CHARTER };
    expect(charterOf(tower, plan)).toBeUndefined();
    const charter = charterOf(tower, { ...plan, space: 'high' });
    expect(charter?.typeID).toBe(CHARTER);
    // 140000 / (40×5 + 0.1) = 699.65
    expect(fuelStats(tower, charter, data)).toMatchObject({
      hours: 699,
      charters: 699,
      overCapacity: false,
    });
  });

  it('按天数反算数量，超过舱容量时标出来', () => {
    const wanted = amountForHours(30 * 24, tower.fuel.perHour);
    expect(wanted).toBe(28800);
    expect(fuelStats(tower, undefined, data, wanted)).toMatchObject({
      hours: 720,
      overCapacity: true,
    });
    expect(amountForHours(1.2, 40)).toBe(80);
  });

  it('锶包合物按整小时算，零头单独列出', () => {
    expect(strontiumStats(tower, data)).toMatchObject({
      capacity: 16666,
      hours: 41,
      leftover: 266,
      overCapacity: false,
    });
    expect(strontiumStats(tower, data, 0)).toMatchObject({ amount: 0, hours: 0, leftover: 0 });
  });
});

describe('配置和网址', () => {
  it('写进网址再读回来不变', () => {
    const plan = {
      tower: TOWER,
      rows: [row(EM_ARRAY, 2), row(LASER, 1, false)],
      space: 'high' as const,
      charter: CHARTER,
      fuel: 0,
      strontium: 400,
    };
    expect(planQuery(plan).items).toBe(`${EM_ARRAY}x2,${LASER}x1o`);
    expect(parsePlan(planQuery(plan))).toEqual(plan);
  });

  it('写错的参数忽略，数量有上限', () => {
    expect(parsePlan({ tower: 'abc', items: '1x0,foo,2x5000', space: 'x', fuel: '-1' })).toEqual({
      ...defaultPlan(),
      rows: [row(2, 999)],
    });
  });

  it('去掉 SDE 里没有的建筑和宪章，控制塔不存在时换成有的', () => {
    const cleaned = cleanPlan(
      { tower: 1, rows: [row(1), row(LASER)], space: 'high', charter: 1, fuel: 40 },
      data,
    );
    expect(cleaned).toEqual({ tower: TOWER, rows: [row(LASER)], space: 'high', fuel: 40 });
  });

  it('重复添加同一座建筑只加数量', () => {
    expect(addRow(addRow([], LASER), LASER)).toEqual([row(LASER, 2)]);
  });
});
