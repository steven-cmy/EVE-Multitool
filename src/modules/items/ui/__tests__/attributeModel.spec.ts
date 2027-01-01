import { describe, expect, it } from 'vitest';
import type { SdeDogmaAttribute, SdeTypeDogma } from '@/core/sde';
import { buildAttributeGroups, type AttributeContext } from '../attributeModel';

const attr = (attributeID: number, name: string, attributeCategoryID: number, unitID?: number): SdeDogmaAttribute => ({
  attributeID,
  name,
  attributeCategoryID,
  unitID,
  published: true,
  displayName: { en: name },
});

const ids = [
  [271, 2],
  [274, 2],
  [273, 2],
  [272, 2],
  [267, 3],
  [270, 3],
  [269, 3],
  [268, 3],
  [208, 6],
  [209, 6],
  [210, 6],
  [211, 6],
  [552, 6],
  [113, 4],
  [110, 4],
  [109, 4],
  [111, 4],
  [974, 4],
] as const;

const ctx: AttributeContext = {
  attributes: new Map(ids.map(([id, category]) => [id, attr(id, `n${id}`, category, id >= 267 && id <= 274 ? 108 : undefined)])),
  units: new Map(),
  categoryNames: new Map([[2, 'Shield'], [3, 'Armor'], [6, 'Misc']]),
  lang: 'en',
  labels: new Map(),
  t: (key) => key,
};

const dogma = (values: [number, number][]): SdeTypeDogma => ({
  typeID: 1,
  dogmaAttributes: values.map(([attributeID, value]) => ({ attributeID, value })),
  dogmaEffects: [],
});

describe('buildAttributeGroups', () => {
  it('分组标题用文案里的译名；Miscellaneous、NULL 和没有分类的并进“其他”，不认识的分类用 SDE 原名', () => {
    const own: AttributeContext = {
      ...ctx,
      attributes: new Map([2, 7, 9, 99].map((c) => [c, attr(c, `n${c}`, c)])),
      categoryNames: new Map([[2, 'Shield'], [7, 'Miscellaneous'], [9, 'NULL'], [99, 'New']]),
    };
    const groups = buildAttributeGroups(dogma([[2, 1], [7, 1], [9, 1], [99, 1]]), own);
    expect(groups.map((g) => [g.title, g.rows.length])).toEqual([
      ['types.attributes.category.2', 1],
      ['New', 1],
      ['types.attributes.other', 2],
    ]);
  });

  it('结构抗性合并后不再重复显示 974-977 这组同义属性', () => {
    const groups = buildAttributeGroups(
      dogma([
        [113, 0.67],
        [110, 0.67],
        [109, 0.67],
        [111, 0.67],
        [974, 1],
      ]),
      ctx,
    );
    expect(groups.flatMap((g) => g.rows.map((r) => r.id))).toEqual(['resist:hull']);
  });

  it('同一层的四条抗性合成一行，抗性 = 1 - 共振', () => {
    const groups = buildAttributeGroups(
      dogma([
        [271, 0.0],
        [274, 0.2],
        [273, 0.4],
        [272, 0.5],
      ]),
      ctx,
    );
    expect(groups).toHaveLength(1);
    const rows = groups[0]!.rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe('resist:shield');
    expect(rows[0]!.resist).toEqual({ em: 1, thermal: 0.8, kinetic: 0.6, explosive: 0.5 });
  });

  it('护盾和装甲各自一行，四条不齐则保持原样', () => {
    const groups = buildAttributeGroups(
      dogma([
        [267, 0.5],
        [270, 0.5],
        [269, 0.5],
        [268, 0.5],
        [271, 0.5],
      ]),
      ctx,
    );
    const rows = groups.flatMap((g) => g.rows);
    expect(rows.map((r) => r.id)).toEqual(['a271', 'resist:armor']);
  });

  it('感应强度四个里只显示不为 0 的那一个', () => {
    const groups = buildAttributeGroups(
      dogma([
        [208, 0],
        [209, 0],
        [210, 8],
        [211, 0],
      ]),
      ctx,
    );
    const rows = groups[0]!.rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'sensor', kind: 'sensor', sensor: { type: 'magnetometric', value: 8 } });
    expect(rows[0]!.name).toBe('fitting.rows.sensor');
  });

  it('感应强度全为 0 时整行不显示，其他属性不受影响', () => {
    const groups = buildAttributeGroups(
      dogma([
        [208, 0],
        [209, 0],
        [210, 0],
        [211, 0],
        [552, 100],
      ]),
      ctx,
    );
    expect(groups.flatMap((g) => g.rows.map((r) => r.id))).toEqual(['a552']);
  });

  it('未发布的属性默认不列；打开后列出，没有本地化名称的用原始英文名', () => {
    const hidden: SdeDogmaAttribute = { attributeID: 1382, name: 'wormholeMaxStableTime', published: false };
    const own = { ...ctx, attributes: new Map([[1382, hidden]]) };
    expect(buildAttributeGroups(dogma([[1382, 1440]]), own)).toEqual([]);
    const groups = buildAttributeGroups(dogma([[1382, 1440]]), { ...own, showUnpublished: true });
    expect(groups.flatMap((g) => g.rows)).toEqual([
      expect.objectContaining({ id: 'a1382', name: 'wormholeMaxStableTime', unpublished: true }),
    ]);
  });
});
