import { describe, expect, it } from 'vitest';
import type { FitViolation } from '../engine/compute';
import { groupViolations } from '../violationGroups';

const of = (rule: object, typeID?: number, chargeTypeID?: number) =>
  ({ rule, target: { type: 'item', index: 0 }, typeID, chargeTypeID }) as unknown as FitViolation;
const group = (violations: FitViolation[]) =>
  groupViolations(
    violations,
    ({ rule }) => rule.type,
    (id) => `#${id}`,
  );

describe('groupViolations', () => {
  it('技能不足合并成一条，按技能取最高等级，同名装备计数', () => {
    const skill = (type_id: number, required: number) => ({
      type: 'skill',
      type_id,
      required,
      level: 1,
    });
    expect(
      group([of(skill(1, 3), 10), of(skill(1, 5), 11), of(skill(1, 3), 10), of(skill(2, 4), 10, 20)]),
    ).toEqual([
      {
        key: 'skill',
        label: 'skill',
        count: 2,
        lines: [
          { title: '#1 L1/5', items: ['#10 ×2', '#11'] },
          { title: '#2 L1/4', items: ['#10 · #20'] },
        ],
      },
    ]);
  });

  it('其他警告按类型合并，资源按种类分开，没有物品就没有明细', () => {
    const groups = group([
      of({ type: 'max_group' }, 10),
      of({ type: 'max_group' }, 10),
      of({ type: 'resource', resource: 'cpu' }),
      of({ type: 'resource', resource: 'power' }),
    ]);
    expect(groups.map(({ key, count, lines }) => [key, count, lines])).toEqual([
      ['max_group', 2, [{ items: ['#10 ×2'] }]],
      ['resource:cpu', 1, []],
      ['resource:power', 1, []],
    ]);
  });
});
