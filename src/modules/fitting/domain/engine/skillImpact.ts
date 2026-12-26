import type { Calculation, Fit as EsfFit, ItemResult, Source } from '@eveshipfit/dogma-engine';
import type { RackKind } from '../model';
import { calculateFit } from './esf';

/**
 * 哪些技能影响一件装备的数值。
 *
 * 名单来自引擎给出的修正来源：从装备和弹药的每个属性往上找，经过船体加成、角色属性和
 * 其他装备，直到技能为止。再把每个技能单独降到 0 级重算，只留下数值真的变了的。
 */

export interface SkillEffect {
  attributeID: number;
  /** 装备自己的属性，还是装着的弹药的 */
  on: 'item' | 'charge';
  value: number;
  /** 只把这个技能降到 0 级时的数值 */
  without: number;
}

export interface AffectingSkill {
  typeID: number;
  level: number;
  effects: SkillEffect[];
}

const MAX_LEVEL = 5;
const DAMAGE_MULTIPLIER = 64;

const resultOf = (calculation: Calculation, from: Source['from']): ItemResult | undefined => {
  switch (from.type) {
    case 'ship':
      return calculation.ship;
    case 'mode':
      return calculation.mode;
    case 'character':
      return calculation.character;
    case 'item':
      return calculation.items[from.index];
    case 'charge':
      return calculation.items[from.index]?.charge;
    default:
      return undefined;
  }
};

/** 从这件装备的属性往上找到的所有技能；`calculation` 必须带来源 */
function skillsBehind(calculation: Calculation, index: number): Set<number> {
  const skills = new Set<number>();
  const seen = new Set<Source[]>();
  const queue: (Source[] | undefined)[] = [];
  for (const type of ['item', 'charge'] as const) {
    for (const attribute of resultOf(calculation, { type, index })?.attributes.values() ?? []) {
      queue.push(attribute.sources);
    }
  }
  for (let sources = queue.pop(); sources || queue.length > 0; sources = queue.pop()) {
    if (!sources || seen.has(sources)) {
      continue;
    }
    seen.add(sources);
    for (const { from, source_attribute_id: attributeID } of sources) {
      if (from.type === 'skill') {
        skills.add(from.type_id);
      } else if (attributeID !== undefined) {
        queue.push(resultOf(calculation, from)?.attributes.get(attributeID)?.sources);
      }
    }
  }
  return skills;
}

const differs = (a: number, b: number) =>
  Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** `fit` 是送去计算的装配（带角色技能）；`skillIDs` 是全部技能，用来找出还没学的 */
export function skillImpact(
  fit: EsfFit,
  slot: { kind: RackKind; index: number },
  skillIDs: number[],
): AffectingSkill[] {
  const index = fit.items.findIndex(
    (item) =>
      item.slot.type === slot.kind && 'index' in item.slot && item.slot.index === slot.index,
  );
  if (index < 0) {
    return [];
  }
  // 引擎整理过的装配里，技能表是 Map
  const given: unknown = fit.character?.skills ?? {};
  const levels: Record<number, number> =
    given instanceof Map ? Object.fromEntries(given) : { ...(given as Record<number, number>) };
  const calculate = (skills: Record<number, number>, sources = false) =>
    calculateFit({ ...fit, character: { ...fit.character, skills } } as EsfFit, {
      validate: false,
      sources,
    });
  const all = Object.fromEntries(skillIDs.map((id) => [id, MAX_LEVEL]));
  const candidates = skillsBehind(calculate(all, true), index);
  const now = calculate(levels);

  return [...candidates].flatMap((typeID) => {
    const level = levels[typeID] ?? 0;
    // 没学的技能和 5 级比，才知道它影响哪些属性
    const other = calculate({ ...levels, [typeID]: level > 0 ? 0 : MAX_LEVEL });
    const effects = (['item', 'charge'] as const).flatMap((on) => {
      const current = resultOf(now, { type: on, index })?.attributes;
      const changed = resultOf(other, { type: on, index })?.attributes;
      return [...(current ?? [])].flatMap(([attributeID, { value }]): SkillEffect[] => {
        const against = changed?.get(attributeID)?.value ?? value;
        // 负数是引擎自己算出来的中间值；弹药的伤害倍数不参与计算，伤害看装备的
        const counted = attributeID > 0 && !(on === 'charge' && attributeID === DAMAGE_MULTIPLIER);
        return counted && differs(value, against)
          ? [{ attributeID, on, value, without: level > 0 ? against : value }]
          : [];
      });
    });
    return effects.length > 0 ? [{ typeID, level, effects }] : [];
  });
}
