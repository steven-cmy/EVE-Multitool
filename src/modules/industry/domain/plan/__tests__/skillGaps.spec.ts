import { describe, expect, it } from 'vitest';
import { skillGaps } from '../skillGaps';
import type { PlanJob, ResolvedPlan } from '../resolve';
import type { Recipe, RecipeBook } from '../types';

const [SHIP, GUN] = [10, 20];
const [HULL, WEAPON] = [101, 102];
const job = (typeID: number, key: string) => ({ key, kind: 'manufacturing', typeID, runs: 1 }) as unknown as PlanJob;
const plan = { jobs: [job(SHIP, 'a'), job(SHIP, 'b'), job(GUN, 'c')] } as unknown as ResolvedPlan;
const recipe = (requiredSkills: { typeID: number; level: number }[]) => ({ requiredSkills }) as unknown as Recipe;
const book: RecipeBook = new Map([
  [SHIP, recipe([{ typeID: HULL, level: 5 }, { typeID: WEAPON, level: 1 }])],
  [GUN, recipe([{ typeID: HULL, level: 3 }, { typeID: WEAPON, level: 4 }])],
]);
const member = (name: string, levels: Record<number, number>, other = 5) => ({ id: name, name, level: (id: number) => levels[id] ?? other });

describe('技能不够的提示', () => {
  it('同一个技能合成一条，取最高的要求，写清影响哪些任务', () => {
    const gaps = skillGaps(plan, book, [member('A', { [HULL]: 2 })]);
    expect(gaps.blocked).toEqual([
      {
        typeID: HULL,
        level: 5,
        lacking: [{ name: 'A', level: 2 }],
        capable: [],
        products: [
          { kind: 'manufacturing', typeID: SHIP, jobs: 2, level: 5 },
          { kind: 'manufacturing', typeID: GUN, jobs: 1, level: 3 },
        ],
        jobs: 3,
      },
    ]);
    expect([gaps.blockedJobs, gaps.partial]).toEqual([3, []]);
  });

  it('有别的角色能做的单独列，写谁缺、谁能做；一个任务缺几个技能只算一次', () => {
    const gaps = skillGaps(plan, book, [member('A', { [HULL]: 2, [WEAPON]: 0 }), member('B', { [WEAPON]: 1 })]);
    // A 和 B 都做不了 GUN，B 缺得少，按 B 写
    expect(gaps.blocked.map((skill) => [skill.typeID, skill.level, skill.jobs])).toEqual([[WEAPON, 4, 1]]);
    expect(gaps.blockedJobs).toBe(1);
    expect(gaps.partial.map((skill) => [skill.typeID, skill.lacking.map((entry) => entry.name), skill.capable])).toEqual([
      [HULL, ['A'], ['B']],
      [WEAPON, ['A'], ['B']],
    ]);
    expect(skillGaps(plan, book, [member('A', { [HULL]: 2 }, 0)]).blockedJobs).toBe(3);
  });

  it('全 V 时什么都不提示；没到 5 级的只说影响什么', () => {
    expect(skillGaps(plan, book, [member('A', {})], [3385])).toEqual({ blocked: [], blockedJobs: 0, partial: [], slower: [] });
    const { blocked, slower } = skillGaps(plan, book, [member('A', { 3380: 4 }), member('B', { 3385: 0 })], [3385]);
    expect(blocked).toEqual([]);
    // 精炼只按第一个角色算
    expect(slower).toEqual([{ typeID: 3380, effects: ['time'], levels: [{ name: 'A', level: 4 }] }]);
  });
});
