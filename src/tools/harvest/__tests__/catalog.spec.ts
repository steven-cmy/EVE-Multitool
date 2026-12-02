import { describe, expect, it } from 'vitest';
import {
  GAS_SHIP_IDS,
  burstPercents,
  implantDurationPercent,
  parseModule,
  parseShip,
  shipPercents,
  SKILL,
} from '../catalog';

const dogma = (pairs: Record<number, number>) => ({
  dogmaAttributes: Object.entries(pairs).map(([id, value]) => ({ attributeID: Number(id), value })),
});

describe('parseModule', () => {
  it('Gas Cloud Scoop II（SDE 数值）', () => {
    const module = parseModule(
      25812,
      737,
      dogma({ 73: 40000, 77: 20, 277: 5, 3153: 1, 3154: 34 }),
    );
    expect(module).toEqual({
      typeID: 25812,
      kind: 'scoop',
      amount: 20,
      durationMs: 40000,
      wasteMultiplier: 1,
      wasteProbability: 34,
      requiredLevel: 5,
    });
  });
  it('Gas Cloud Harvester 没有残渣属性时按 0 处理', () => {
    expect(parseModule(60313, 4138, dogma({ 73: 100000, 77: 50, 277: 1 }))).toMatchObject({
      kind: 'harvester',
      wasteMultiplier: 0,
      wasteProbability: 0,
      requiredLevel: 1,
    });
  });
  it('没有采集量（深渊基础类型）或不是采集模块时返回 undefined', () => {
    expect(parseModule(90593, 4138, dogma({}))).toBeUndefined();
    expect(parseModule(1, 54, dogma({ 73: 1000, 77: 1 }))).toBeUndefined();
    expect(parseModule(25266, 737, undefined)).toBeUndefined();
  });
});

describe('parseShip / shipPercents', () => {
  // Venture：Mining Frigate -5%/级，角色加成 +100% 采集量
  const venture = parseShip(32880, dogma({ 14: 3, 102: 2, 1556: 5000, 3237: -5, 3239: 100 }));
  it('读出槽位、舱容量和加成', () => {
    expect(venture).toMatchObject({ hiSlots: 3, turretSlots: 2, miningHold: 5000 });
    expect(venture.bonuses.map((b) => b.attributeID).sort()).toEqual([3237, 3239]);
  });
  it('按技能等级换算：技能加成乘等级，角色加成固定', () => {
    const level = (skillID: number | undefined) => (skillID === SKILL.miningFrigate ? 5 : 0);
    expect(shipPercents(venture, level)).toEqual({ yieldPercents: [100], durationPercents: [-25] });
    expect(shipPercents(venture, () => 0)).toEqual({ yieldPercents: [100], durationPercents: [] });
  });
  it('Mackinaw：驳船 -3%/级、采掘者 -3%/级、角色 -12.5%', () => {
    const mackinaw = parseShip(22548, dogma({ 14: 2, 102: 0, 3183: -3, 3225: -12.5, 3226: -3 }));
    const level = () => 5;
    expect(shipPercents(mackinaw, level).durationPercents.sort((a, b) => a - b)).toEqual([-15, -15, -12.5]);
  });
  it('Pioneer：5822 挂着 effect 12331，才算 Mining Destroyer 的采气周期加成', () => {
    const pioneer = parseShip(89240, {
      ...dogma({ 14: 3, 102: 2, 5822: -5, 5952: -25 }),
      dogmaEffects: [{ effectID: 12329 }, { effectID: 12331 }, { effectID: 12557 }],
    });
    const level = (skillID: number | undefined) => (skillID === SKILL.miningDestroyer ? 5 : 0);
    expect(shipPercents(pioneer, level)).toEqual({ yieldPercents: [], durationPercents: [-25, -25] });
  });
  it('Outrider：5822 是护盾抗性（effect 12555），没有采气周期加成', () => {
    const outrider = parseShip(89649, {
      ...dogma({ 14: 3, 102: 2, 5822: -6 }),
      dogmaEffects: [{ effectID: 12329 }, { effectID: 12554 }, { effectID: 12555 }],
    });
    expect(outrider.bonuses).toEqual([]);
    expect(shipPercents(outrider, () => 5)).toEqual({ yieldPercents: [], durationPercents: [] });
  });
  it('没有船（只装 Scoop 的其他舰船）时没有加成', () => {
    expect(shipPercents(undefined, () => 5)).toEqual({ yieldPercents: [], durationPercents: [] });
  });
  it('登记的舰船没有重复', () => {
    expect(new Set(GAS_SHIP_IDS).size).toBe(GAS_SHIP_IDS.length);
  });
});

describe('implant / burst', () => {
  it('植入体周期加成', () => {
    expect(implantDurationPercent(dogma({ 66: -5 }))).toBe(-5);
    expect(implantDurationPercent(undefined)).toBe(0);
  });
  it('指挥爆发：Optimization 缩短周期，Efficiency 降残渣，强度可放大', () => {
    expect(burstPercents('none', 1)).toEqual({ durationPercents: [], wasteProbabilityPercents: [] });
    expect(burstPercents('optimization', 1)).toEqual({ durationPercents: [-15], wasteProbabilityPercents: [] });
    expect(burstPercents('efficiency', 1.5)).toEqual({ durationPercents: [], wasteProbabilityPercents: [-22.5] });
    expect(burstPercents('optimization', 0)).toEqual({ durationPercents: [-15], wasteProbabilityPercents: [] });
  });
});
