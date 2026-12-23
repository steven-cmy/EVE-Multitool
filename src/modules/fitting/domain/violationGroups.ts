import type { FitViolation } from './engine/compute';

export interface ViolationLine {
  /** 技能名和等级；其他警告没有，直接列物品 */
  title?: string;
  /** 涉及的装备，同名的合并成 `名称 ×数量` */
  items: string[];
}

export interface ViolationGroup {
  key: string;
  label: string;
  count: number;
  lines: ViolationLine[];
}

type Rule = {
  type: string;
  resource?: string;
  type_id?: number;
  required?: number;
  level?: number;
};

const tally = (names: string[]): string[] => {
  const counts = new Map<string, number>();
  for (const name of names) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name));
};

/**
 * 同类警告合并成一条。技能不足全部放在一条里，按技能列出：现有等级 / 所需的最高等级，
 * 以及受影响的装备；资源不足按资源分开。
 */
export function groupViolations(
  violations: FitViolation[],
  labelOf: (violation: FitViolation) => string,
  typeName: (typeID: number) => string,
): ViolationGroup[] {
  const groups = new Map<string, { label: string; violations: FitViolation[] }>();
  for (const violation of violations) {
    const rule = violation.rule as Rule;
    const key = rule.type === 'resource' ? `resource:${rule.resource}` : rule.type;
    const group = groups.get(key) ?? { label: labelOf(violation), violations: [] };
    group.violations.push(violation);
    groups.set(key, group);
  }
  const itemName = ({ typeID, chargeTypeID }: FitViolation): string[] =>
    typeID === undefined
      ? []
      : [
          chargeTypeID === undefined
            ? typeName(typeID)
            : `${typeName(typeID)} · ${typeName(chargeTypeID)}`,
        ];

  return [...groups].map(([key, group]) => {
    if (key !== 'skill') {
      const items = tally(group.violations.flatMap(itemName));
      return {
        key,
        label: group.label,
        count: group.violations.length,
        lines: items.length > 0 ? [{ items }] : [],
      };
    }
    const skills = new Map<number, { level: number; required: number; names: string[] }>();
    for (const violation of group.violations) {
      const { type_id = 0, level = 0, required = 0 } = violation.rule as Rule;
      const skill = skills.get(type_id) ?? { level, required, names: [] };
      skill.required = Math.max(skill.required, required);
      skill.names.push(...itemName(violation));
      skills.set(type_id, skill);
    }
    return {
      key,
      label: group.label,
      count: skills.size,
      lines: [...skills].map(([typeID, { level, required, names }]) => ({
        title: `${typeName(typeID)} L${level}/${required}`,
        items: tally(names),
      })),
    };
  });
}
