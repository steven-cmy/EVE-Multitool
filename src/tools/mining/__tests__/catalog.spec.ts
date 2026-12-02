import { describe, expect, it } from 'vitest';
import {
  canFitModule,
  parseCrystal,
  parseImplant,
  parseMiner,
  parseShip,
  parseUpgrade,
  shipPercents,
  skillPercents,
  burstDurationPercents,
} from '../catalog';

const dogma = (pairs: Record<number, number>) => ({
  dogmaAttributes: Object.entries(pairs).map(([id, value]) => ({ attributeID: Number(id), value })),
});

describe('parseMiner', () => {
  it('Modulated Strip Miner II：晶体物品组、装配限制、残渣', () => {
    const module = parseMiner(
      17912,
      dogma({ 73: 45000, 77: 120, 182: 3386, 277: 5, 604: 482, 1298: 543, 1299: 463, 3153: 1, 3154: 34 }),
    );
    expect(module).toMatchObject({
      kind: 'ore',
      amount: 120,
      durationMs: 45000,
      wasteProbability: 34,
      wasteMultiplier: 1,
      chargeGroups: [482],
      fitGroups: [543, 463],
      requirements: [{ skillID: 3386, level: 5 }],
    });
  });

  it('需要 Ice Harvesting 的是冰采集器；没有采矿量或周期的基础类型被跳过', () => {
    expect(parseMiner(37451, dogma({ 73: 300000, 77: 1000, 182: 16281, 277: 5, 1302: 91174 }))?.kind).toBe('ice');
    expect(parseMiner(90460, dogma({ 182: 3386, 277: 4 }))).toBeUndefined();
    expect(parseMiner(1, undefined)).toBeUndefined();
  });
});

describe('canFitModule', () => {
  it('有装配限制时按舰船组或具体舰船判断，没有限制哪里都能装', () => {
    const strip = { fitGroups: [543, 463], fitTypes: [] };
    expect(canFitModule(strip, { typeID: 22544, groupID: 543 })).toBe(true);
    expect(canFitModule(strip, { typeID: 32880, groupID: 25 })).toBe(false);
    const ice = { fitGroups: [1283], fitTypes: [91174] };
    expect(canFitModule(ice, { typeID: 91174, groupID: 420 })).toBe(true);
    expect(canFitModule({ fitGroups: [], fitTypes: [] }, { typeID: 1, groupID: 2 })).toBe(true);
  });
});

describe('parseCrystal / parseUpgrade / parseImplant', () => {
  it('晶体：产量、周期倍数、残渣加成、类型列表', () => {
    expect(
      parseCrystal(60283, 482, dogma({ 782: 1.8, 3161: 0.8, 3160: 30, 3159: 0, 3148: 258, 182: 3386, 277: 4 })),
    ).toMatchObject({
      groupID: 482,
      yieldMultiplier: 1.8,
      durationMultiplier: 0.8,
      wasteProbabilityBonus: 30,
      typeListID: 258,
    });
    expect(parseCrystal(1, 482, dogma({}))).toBeUndefined();
  });

  it('增幅器：采矿增幅器取 434，冰增幅器取 780', () => {
    expect(parseUpgrade(28576, dogma({ 434: 9, 277: 4, 182: 22541 }))).toMatchObject({ kind: 'ore', percent: 9 });
    expect(parseUpgrade(28578, dogma({ 780: -9 }))).toMatchObject({ kind: 'ice', percent: -9 });
    expect(parseUpgrade(1, dogma({}))).toBeUndefined();
  });

  it('植入体：产量加成或周期加成', () => {
    expect(parseImplant(22535, dogma({ 434: 5, 331: 10 }))).toMatchObject({ yieldPercent: 5, durationPercent: 0, slot: 10 });
    expect(parseImplant(22571, dogma({ 780: -5 }))).toMatchObject({ yieldPercent: 0, durationPercent: -5 });
    expect(parseImplant(1, dogma({}))).toBeUndefined();
  });
});

describe('舰船与技能加成', () => {
  const level = (map: Record<number, number>) => (skillID: number | undefined) =>
    skillID === undefined ? 0 : (map[skillID] ?? 0);

  it('Hulk：Mining Barge 3%/级 + Exhumers 6%/级产量，角色加成缩短周期', () => {
    const hulk = parseShip(22544, 543, dogma({ 14: 2, 1556: 11500, 3181: 3, 3197: 6, 3193: -3, 3230: -15, 3182: -3, 3194: -4, 3178: -30 }));
    expect(hulk.miningHold).toBe(11500);
    const ore = shipPercents(hulk, 'ore', level({ 17940: 5, 22551: 5 }));
    expect(ore.yieldPercents.sort((a, b) => a - b)).toEqual([15, 30]);
    expect(ore.durationPercents.sort((a, b) => a - b)).toEqual([-15, -15]);
    const ice = shipPercents(hulk, 'ice', level({ 17940: 5, 22551: 5 }));
    expect(ice.yieldPercents).toEqual([]);
    expect(ice.durationPercents.sort((a, b) => a - b)).toEqual([-30, -20, -15]);
  });

  it('shipBonusOreDestroyer1 只对采矿驱逐舰算作产量加成', () => {
    const pioneer = parseShip(89240, 420, dogma({ 5820: 10, 5986: 50 }));
    expect(shipPercents(pioneer, 'ore', level({ 89241: 5 })).yieldPercents.sort((a, b) => a - b)).toEqual([50, 50]);
    // Perseverance 的同名属性是冰暴击，不能当产量
    const perseverance = parseShip(91174, 420, dogma({ 5820: 10 }));
    expect(perseverance.bonuses).toEqual([]);
  });

  it('没有技能（等级 0）的按技能加成为 0 被丢弃，角色加成保留', () => {
    const venture = parseShip(32880, 25, dogma({ 1842: 5, 3177: 100 }));
    expect(shipPercents(venture, 'ore', level({})).yieldPercents).toEqual([100]);
    expect(shipPercents(undefined, 'ore', level({}))).toEqual({ yieldPercents: [], durationPercents: [] });
  });

  it('技能：Mining + Astrogeology 每级 +5% 产量，Ice Harvesting 每级 −5% 周期', () => {
    expect(skillPercents('ore', level({ 3386: 5, 3410: 3 }))).toEqual({ yieldPercents: [25, 15], durationPercents: [] });
    expect(skillPercents('ice', level({ 16281: 4 }))).toEqual({ yieldPercents: [], durationPercents: [-20] });
  });

  it('指挥爆发：Optimization 缩短周期，强度倍数放大', () => {
    expect(burstDurationPercents('none', 1)).toEqual([]);
    expect(burstDurationPercents('optimization', 1)).toEqual([-15]);
    expect(burstDurationPercents('optimization', 1.2)).toEqual([-18]);
  });
});
