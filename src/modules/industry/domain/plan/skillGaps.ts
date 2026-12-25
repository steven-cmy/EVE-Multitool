/**
 * 角色技能不够的提示，按技能合并：每个技能一条，写明需要几级、谁现在几级、影响哪些任务。
 *
 *  - blocked：参与的角色谁都开不了的任务。角色各缺各的时，按缺得最少的那个角色写；
 *  - partial：有的角色开不了，但别的角色能做，任务已经分给能做的；
 *  - slower：开得了工，等级只影响时间、成功率或产率，没到 5 级的才列。
 */
import { ADVANCED_INDUSTRY_SKILL_TYPE_ID, INDUSTRY_SKILL_TYPE_ID } from '@/modules/industry/domain/constants';
import { REACTION_SKILL } from '@/modules/industry/domain/jobs/reaction/reaction';
import { SCIENCE_SKILL } from '@/modules/industry/domain/blueprints/science';
import { requiredSkillsOf, skillGap, type CrewMember } from './assign';
import type { PlanJob, ResolvedPlan } from './resolve';
import type { RecipeBook } from './types';

type Member = Pick<CrewMember, 'id' | 'name' | 'level'>;

export interface SkillJobs {
  kind: PlanJob['kind'];
  typeID: number;
  /** 几个任务 */
  jobs: number;
  /** 做这个要几级 */
  level: number;
}
export interface SkillShort {
  typeID: number;
  /** 几处都要时取最高的 */
  level: number;
  /** 不够的角色，和现在几级 */
  lacking: { name: string; level: number }[];
  /** 这个技能够的角色 */
  capable: string[];
  /** 影响哪些产物，任务多的在前 */
  products: SkillJobs[];
  jobs: number;
}
export type SkillEffect = 'time' | 'success' | 'yield';
export interface SkillSlow {
  typeID: number;
  effects: SkillEffect[];
  levels: { name: string; level: number }[];
}
export interface SkillGaps {
  blocked: SkillShort[];
  /** 开不了工的任务一共几个；一个任务缺几个技能也只算一次 */
  blockedJobs: number;
  partial: SkillShort[];
  slower: SkillSlow[];
}

export function skillGaps(plan: ResolvedPlan, book: RecipeBook, members: readonly Member[], refiningSkills: readonly number[] = []): SkillGaps {
  // 同一种产物的任务要的技能都一样
  const groups = new Map<string, { job: PlanJob; jobs: number }>();
  for (const job of plan.jobs) {
    const key = `${job.kind}:${job.typeID}`;
    const group = groups.get(key);
    if (group) group.jobs += 1;
    else groups.set(key, { job, jobs: 1 });
  }

  const found = { blocked: new Map<number, SkillJobs[]>(), partial: new Map<number, SkillJobs[]>() };
  let blockedJobs = 0;
  for (const { job, jobs } of groups.values()) {
    const gaps = members.map((member) => skillGap(member, requiredSkillsOf(job, book)));
    if (gaps.every((gap) => gap.length === 0)) continue;
    const blocked = gaps.every((gap) => gap.length > 0);
    if (blocked) blockedJobs += jobs;
    const missing = blocked ? gaps.reduce((a, b) => (b.length < a.length ? b : a)) : [...new Map(gaps.flat().map((skill) => [skill.typeID, skill])).values()];
    const into = blocked ? found.blocked : found.partial;
    for (const { typeID, level } of missing) into.set(typeID, [...(into.get(typeID) ?? []), { kind: job.kind, typeID: job.typeID, jobs, level }]);
  }
  const listOf = (map: ReadonlyMap<number, SkillJobs[]>): SkillShort[] =>
    [...map]
      .map(([typeID, products]) => {
        const level = Math.max(...products.map((entry) => entry.level));
        return {
          typeID,
          level,
          lacking: members.filter((member) => member.level(typeID) < level).map((member) => ({ name: member.name, level: member.level(typeID) })),
          capable: members.filter((member) => member.level(typeID) >= level).map((member) => member.name),
          products: products.sort((a, b) => b.jobs - a.jobs || a.typeID - b.typeID),
          jobs: products.reduce((sum, entry) => sum + entry.jobs, 0),
        };
      })
      .sort((a, b) => b.jobs - a.jobs || a.typeID - b.typeID);

  // ---- 只影响快慢、成功率和产率的 ----
  const effects = new Map<number, Set<SkillEffect>>();
  const affects = (typeID: number | undefined, effect: SkillEffect) => typeID && effects.set(typeID, (effects.get(typeID) ?? new Set()).add(effect));
  for (const { job } of groups.values()) {
    if (job.kind === 'reaction') affects(REACTION_SKILL.reactions, 'time');
    else affects(ADVANCED_INDUSTRY_SKILL_TYPE_ID, 'time');
    if (job.kind === 'manufacturing') affects(INDUSTRY_SKILL_TYPE_ID, 'time');
    if (job.kind === 'copying') affects(SCIENCE_SKILL.science, 'time');
    if (job.kind === 'invention') {
      const skills = book.get(job.typeID)?.invention?.skills;
      for (const typeID of [skills?.encryption, ...(skills?.sciences ?? [])]) affects(typeID, 'success');
    }
  }
  // 精炼按第一个角色的技能算
  const refiner = members.slice(0, 1);
  for (const typeID of refiningSkills) affects(typeID, 'yield');
  const slower = [...effects].flatMap(([typeID, set]) => {
    const list = [...set];
    const levels = (list.includes('yield') ? refiner : members).map((member) => ({ name: member.name, level: member.level(typeID) })).filter((entry) => entry.level < 5);
    return levels.length ? [{ typeID, effects: list, levels }] : [];
  });
  return { blocked: listOf(found.blocked), blockedJobs, partial: listOf(found.partial), slower };
}
