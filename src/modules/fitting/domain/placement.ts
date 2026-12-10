import type { Rule, Violation } from '@eveshipfit/dogma-engine';

/**
 * 装配位置校验：只有"结构性/船体限制"才阻断放置。
 * CPU/PG/技能不足在游戏里允许装上去（只提示），所以不在这里阻断。
 */

export const BLOCKING_RULES = new Set<Rule['type']>([
  'ship_restricted',
  'capital_item',
  'structure_item',
  'ship_item',
  'wrong_slot',
  'wrong_slot_index',
  'rig_size',
  'not_a_module',
  'slot_taken',
  'subsystem_taken',
  'max_group',
  'max_type',
]);

export function blockingViolation(violations: Violation[]): Violation | undefined {
  return violations.find((violation) => BLOCKING_RULES.has(violation.rule.type));
}
