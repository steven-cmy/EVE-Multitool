import { describe, expect, it } from 'vitest';
import type { SdeDogmaAttribute, SdeDogmaEffect } from '@/core/sde';
import { buildTooltipRows, mergeLabels, modifierSourceIds, type TooltipContext } from '../tooltipModel';

const attr = (
  attributeID: number,
  en: string,
  attributeCategoryID: number,
  unitID?: number,
  published = true,
): SdeDogmaAttribute => ({ attributeID, name: `a${attributeID}`, displayName: { en }, attributeCategoryID, unitID, published });

const attributes = new Map<number, SdeDogmaAttribute>(
  [
    attr(50, 'CPU usage', 1, 106),
    attr(30, 'Powergrid Usage', 1, 107),
    attr(51, 'Rate of fire', 29, 101),
    attr(54, 'Optimal Range', 29, 1),
    attr(64, 'Damage Modifier', 29, 104),
    attr(114, 'EM damage', 29, 113),
    attr(118, 'Thermal damage', 29, 113),
    attr(72, 'Shield Hitpoint Bonus', 2, 113),
    attr(983, 'Signature Radius Modifier', 7, 1),
    attr(984, 'EM Damage Resistance Bonus', 7, 124),
    attr(985, 'Thermal Damage Resistance Bonus', 7, 124),
    attr(1180, 'Heat absorb', 52, undefined, false),
    attr(422, 'Tech level', 7),
  ].map((a) => [a.attributeID, a]),
);
const ctx: TooltipContext = { attributes, units: new Map(), lang: 'en', dpsLabel: 'DPS' };
const dogma = (list: [number, number][]) => ({
  typeID: 1,
  dogmaAttributes: list.map(([attributeID, value]) => ({ attributeID, value })),
  dogmaEffects: [],
});

describe('装备提示的主要属性', () => {
  it('弹药的单发伤害逐类型列出并算出 DPS，射速射程来自武器分类', () => {
    const rows = buildTooltipRows(
      {
        dogma: dogma([[50, 40], [30, 1000], [51, 5000], [54, 20000], [64, 2], [422, 2]]),
        effects: [],
        chargeDogma: dogma([[114, 10], [118, 20]]),
      },
      ctx,
    );
    const byLabel = Object.fromEntries(rows.map((row) => [row.label, row.value]));
    expect(rows.slice(0, 2).map((row) => row.label)).toEqual(['CPU usage', 'Powergrid Usage']);
    expect(byLabel['Rate of fire']).toBe('5 s');
    expect(byLabel['Optimal Range']).toBe('20 km');
    expect(byLabel['EM damage']).toBe('20');
    expect(byLabel['Thermal damage']).toBe('40');
    // (10 + 20) * 2 / 5s = 12
    expect(byLabel.DPS).toBe('12 dps');
    expect(byLabel['Tech level']).toBeUndefined();
  });

  it('被动装备取自己效果里的加成来源属性，同值同单位的合并成一行', () => {
    const effects: SdeDogmaEffect[] = [
      { effectID: 1, modifierInfo: [{ modifyingAttributeID: 72, modifiedAttributeID: 263 }] },
      { effectID: 2, modifierInfo: [{ modifyingAttributeID: 984 }, { modifyingAttributeID: 985 }] },
    ];
    expect([...modifierSourceIds(effects)].sort()).toEqual([72, 984, 985]);
    const rows = buildTooltipRows(
      { dogma: dogma([[72, 2600], [983, 25], [984, -32.5], [985, -32.5], [1180, 0.02]]), effects },
      ctx,
    );
    const byLabel = Object.fromEntries(rows.map((row) => [row.label, row.value]));
    expect(byLabel['Shield Hitpoint Bonus']).toContain('2,600');
    expect(byLabel['Damage Resistance Bonus']).toContain('-32.5');
    expect(rows.some((row) => row.label.startsWith('Heat'))).toBe(false);
    // 983 不是 modifierInfo 来源也不在性能分类里，不显示
    expect(byLabel['Signature Radius Modifier']).toBeUndefined();
  });

  it('没有可显示的属性时返回空', () => {
    expect(buildTooltipRows({ dogma: dogma([[422, 2]]), effects: [] }, ctx)).toEqual([]);
  });
});

describe('mergeLabels', () => {
  it('英文按词保留共有前后缀', () => {
    expect(mergeLabels(['Armor EM Damage Resistance', 'Armor Thermal Damage Resistance'])).toBe('Armor Damage Resistance');
  });

  it('中文按字保留共有前后缀', () => {
    expect(mergeLabels(['装甲电磁伤害抗性', '装甲热能伤害抗性'])).toBe('装甲伤害抗性');
  });

  it('单个名称原样返回', () => {
    expect(mergeLabels(['CPU'])).toBe('CPU');
  });
});
