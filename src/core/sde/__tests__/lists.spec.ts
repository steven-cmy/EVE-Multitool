import { afterEach, describe, expect, it } from 'vitest';
import { createListsCollector, LIST_ATTRIBUTES } from '../../../../scripts/sdeLists.mjs';
import { SHIP_BONUS_DEFS as GAS_BONUS_DEFS, hasPlausibleGasBonus } from '@/modules/mining/domain/harvest/catalog';
import {
  DESTROYER_YIELD_SHIPS,
  MINING_SHIP_ATTRIBUTES,
  SHIP_BONUS_DEFS as MINING_BONUS_DEFS,
  parseShip,
} from '@/modules/mining/domain/catalog';
import {
  REACTION_RIGS,
  mergeReactionRigDefs,
  reactionKindOfGroup,
  reactionRigDefsFromRows,
  setReactionFormulaKinds,
} from '@/modules/industry/domain/jobs/reaction/reaction';
import { kindOfAsteroidGroup, registerAsteroidKinds } from '@/core/sde/asteroidKinds';
import { mergeIds } from '../lists';

const dogma = (pairs: Record<number, number>, effects: number[] = []) => ({
  dogmaAttributes: Object.entries(pairs).map(([id, value]) => ({ attributeID: Number(id), value })),
  dogmaEffects: effects.map((effectID) => ({ effectID })),
});

describe('构建期清单收集器（合成数据）', () => {
  const effects = new Map([
    [1, { name: 'rigReactionCompTimeBonus', modifierInfo: [{ modifyingAttributeID: 2713, modifiedAttributeID: 2717 }] }],
    [2, { name: 'shipMiningYieldBonusOreDestroyer1', modifierInfo: [{ modifyingAttributeID: 5820, modifiedAttributeID: 77 }] }],
    [3, { name: 'shipIceMiningCriticalHitChanceBonusOreDestroyer1', modifierInfo: [{ modifyingAttributeID: 5820, modifiedAttributeID: 5967 }] }],
  ]);

  it('按属性收录物品，值为 0 的不收', () => {
    const collector = createListsCollector({ effects });
    collector.addDogma({ typeID: 10, ...dogma({ 3181: 5 }) });
    collector.addDogma({ typeID: 11, ...dogma({ 3181: 0, 1842: 4 }) });
    const lists = collector.finish({ marketGroupParent: new Map() });
    expect(lists.attrs['3181']).toEqual([10]);
    expect(lists.attrs['1842']).toEqual([11]);
  });

  it('按效果的修改关系收录：5820 改采矿量才算产量加成', () => {
    const collector = createListsCollector({ effects });
    collector.addDogma({ typeID: 20, ...dogma({ 5820: 10 }, [2]) });
    collector.addDogma({ typeID: 21, ...dogma({ 5820: 10 }, [3]) });
    const lists = collector.finish({ marketGroupParent: new Map() });
    expect(lists.modifiers['5820:77']).toEqual([20]);
  });

  it('反应改装件：尺寸、档次、类型来自属性与效果名；没有类型效果的当作全部类型', () => {
    const collector = createListsCollector({ effects });
    collector.addDogma({ typeID: 30, ...dogma({ 2713: -20, 1547: 2, 422: 1 }, [1]) });
    collector.addDogma({ typeID: 31, ...dogma({ 2713: -24, 2714: -2.4, 1547: 3, 422: 2 }) });
    const { reactionRigs } = collector.finish({ marketGroupParent: new Map() });
    expect(reactionRigs).toEqual([
      [30, 2, 1, 1, -20, 0],
      [31, 3, 2, 7, -24, -2.4],
    ]);
  });

  it('压缩矿：每份个数、精炼技能和一份的产出；原矿和没有产出的不收', () => {
    const collector = createListsCollector({ effects });
    collector.addType(40, 462, 30, 25, { name: 'Compressed Veldspar', portionSize: 100 });
    collector.addType(41, 462, 30, 25, { name: 'Veldspar', portionSize: 100 });
    collector.addType(42, 462, 30, 25, { name: 'Compressed Nothing', portionSize: 100 });
    collector.addMaterials({ typeID: 40, materials: [{ materialTypeID: 34, quantity: 400 }] });
    collector.addMaterials({ typeID: 41, materials: [{ materialTypeID: 34, quantity: 400 }] });
    collector.addDogma({ typeID: 40, ...dogma({ 790: 60377 }) });
    expect(collector.finish({ marketGroupParent: new Map() }).compressedOres).toEqual([[40, 100, 60377, 34, 400]]);
  });

  it('小行星组按市场分组祖先分类：冰、月矿、其余为矿石；新增的月矿组自动归对', () => {
    const parents = new Map<number, number | undefined>([
      [10, 1855], // 冰矿子分组 → Ice Ores
      [20, 2395], // 月矿子分组 → Moon Ores
      [30, 54], // 普通矿
      [1855, 1031],
      [2395, 1031],
      [54, 1031],
    ]);
    const collector = createListsCollector({ effects });
    collector.addType(1, 465, 10, 25);
    collector.addType(2, 9999, 20, 25); // 未来才有的月矿组
    collector.addType(3, 462, 30, 25);
    collector.addType(4, 462, undefined, 25);
    collector.addType(5, 7, 10, 6); // 不是小行星分类，忽略
    const { asteroidKinds } = collector.finish({ marketGroupParent: parents });
    expect(asteroidKinds).toEqual({ 462: 'ore', 465: 'ice', 9999: 'moon' });
  });

  it('反应配方组按组名前缀分类，认不出的不登记', () => {
    const collector = createListsCollector({ effects });
    collector.addGroup(1888, 9, 'Composite Reaction Formulas');
    collector.addGroup(1889, 9, 'Polymer Reaction Formulas');
    collector.addGroup(1890, 9, 'Biochemical Reaction Formulas');
    collector.addGroup(4097, 9, 'Molecular-Forged Reaction Formulas');
    collector.addGroup(5, 6, 'Composite Reaction Formulas'); // 不是蓝图分类
    const { reactionFormulaKinds } = collector.finish({ marketGroupParent: new Map() });
    expect(reactionFormulaKinds).toEqual({ 1888: 'composite', 1889: 'hybrid', 1890: 'biochemical', 4097: 'biochemical' });
  });
});

describe('登记的加成属性都在构建期索引里（改了一边没改另一边会在这里提醒）', () => {
  it('采矿 / 采气舰船加成属性', () => {
    for (const def of [...MINING_BONUS_DEFS, ...GAS_BONUS_DEFS]) {
      expect(LIST_ATTRIBUTES).toContain(def.attributeID);
    }
    for (const id of MINING_SHIP_ATTRIBUTES) expect(LIST_ATTRIBUTES).toContain(id);
  });
});

describe('mergeIds', () => {
  it('写死的后备在前保持顺序，SDE 多出来的接在后面，去重', () => {
    expect(mergeIds([3, 1, 2], [2, 5, 1, 4])).toEqual([3, 1, 2, 5, 4]);
    expect(mergeIds([3, 1], [])).toEqual([3, 1]);
  });
});

describe('以 SDE 为准、写死后备', () => {
  afterEach(() => {
    registerAsteroidKinds({});
    setReactionFormulaKinds({});
  });

  it('矿石分类：登记的优先，没登记的用后备组 id', () => {
    expect(kindOfAsteroidGroup(1884)).toBe('moon');
    expect(kindOfAsteroidGroup(9999)).toBe('ore');
    registerAsteroidKinds({ 9999: 'moon' });
    expect(kindOfAsteroidGroup(9999)).toBe('moon');
    expect(kindOfAsteroidGroup(465)).toBe('ice');
  });

  it('反应配方组：登记的优先，没登记的用后备', () => {
    expect(reactionKindOfGroup(1889)).toBe('hybrid');
    expect(reactionKindOfGroup(4097)).toBe('biochemical');
    expect(reactionKindOfGroup(9999)).toBeUndefined();
    setReactionFormulaKinds({ 4097: 'composite' });
    expect(reactionKindOfGroup(4097)).toBe('composite');
  });

  it('反应改装件：行 → 定义，只认 M / L 与 I / II；与后备合并不丢项', () => {
    const defs = reactionRigDefsFromRows([
      [46497, 3, 2, 7, -24, -2.4],
      [46484, 2, 1, 1, -20, 0],
      [99999, 4, 1, 7, -30, -3], // XL：暂不支持
      [99998, 2, 3, 1, -30, 0], // 未知档次
    ]);
    expect(defs.map((d) => d.typeID)).toEqual([46484, 46497]);
    expect(defs[0]).toMatchObject({ size: 'M', tier: 1, kinds: ['composite'], fallbackTime: -20 });
    expect(defs[1]).toMatchObject({ size: 'L', tier: 2, kinds: ['composite', 'hybrid', 'biochemical'] });
    const merged = mergeReactionRigDefs(defs);
    expect(merged).toHaveLength(REACTION_RIGS.length);
    expect(merged.slice(0, 2).map((d) => d.typeID)).toEqual([46484, 46497]);
  });

  it('采矿驱逐舰产量加成：用 SDE 读到的舰船清单，不给就用后备', () => {
    const d = dogma({ 5820: 10 });
    expect(parseShip(89240, 420, d).bonuses).toHaveLength(1);
    expect(parseShip(91174, 420, d).bonuses).toHaveLength(0);
    expect(parseShip(91174, 420, d, [...DESTROYER_YIELD_SHIPS, 91174]).bonuses).toHaveLength(1);
  });

  it('采气加成要有合理的正负号：Perseverance 的 5822 = +20 不是采气周期', () => {
    expect(hasPlausibleGasBonus({ bonuses: [{ attributeID: 5822, kind: 'duration', value: 20 }] })).toBe(false);
    expect(hasPlausibleGasBonus({ bonuses: [{ attributeID: 5822, kind: 'duration', value: -5 }] })).toBe(true);
    expect(hasPlausibleGasBonus({ bonuses: [{ attributeID: 3239, kind: 'yield', value: 100 }] })).toBe(true);
    expect(hasPlausibleGasBonus({ bonuses: [] })).toBe(false);
  });
});
