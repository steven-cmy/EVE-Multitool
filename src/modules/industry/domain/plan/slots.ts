/**
 * 工业槽位（纯函数）：制造 / 科研 / 反应三个槽位池。
 * 槽位 = 1 + 相关技能等级（游戏通行规则，每个技能最高 V；本应用没有在游戏里逐项核对，界面标「估算」）：
 *   制造 = 1 + Mass Production + Advanced Mass Production
 *   科研 = 1 + Laboratory Operation + Advanced Laboratory Operation（拷贝 / 发明 / 研究共用）
 *   反应 = 1 + Mass Reactions + Advanced Mass Reactions
 * 技能的 typeID 不写死：按英文名在 SDE 查（见 usePlanCrew），查不到的技能按 0 级计，并在界面上标出。
 */
import type { JobKind } from './types';

export type SlotPool = 'manufacturing' | 'science' | 'reaction';
export const SLOT_POOLS: readonly SlotPool[] = ['manufacturing', 'science', 'reaction'];

/** 槽位技能的 SDE 英文名 */
export const SLOT_SKILL_NAMES = {
  massProduction: 'Mass Production',
  advancedMassProduction: 'Advanced Mass Production',
  laboratoryOperation: 'Laboratory Operation',
  advancedLaboratoryOperation: 'Advanced Laboratory Operation',
  massReactions: 'Mass Reactions',
  advancedMassReactions: 'Advanced Mass Reactions',
} as const;
export type SlotSkillKey = keyof typeof SLOT_SKILL_NAMES;
export type SlotSkillIds = Partial<Record<SlotSkillKey, number>>;

export type SlotCounts = Record<SlotPool, number>;

/** 哪些技能决定哪个槽位池 */
export const POOL_SKILLS: Record<SlotPool, readonly [SlotSkillKey, SlotSkillKey]> = {
  manufacturing: ['massProduction', 'advancedMassProduction'],
  science: ['laboratoryOperation', 'advancedLaboratoryOperation'],
  reaction: ['massReactions', 'advancedMassReactions'],
};

/** 任务类型占用哪个槽位池：拷贝 / 发明占科研槽位 */
export const poolOf = (kind: JobKind): SlotPool =>
  kind === 'manufacturing' ? 'manufacturing' : kind === 'reaction' ? 'reaction' : 'science';

const clampLevel = (level: number) => Math.min(5, Math.max(0, Math.floor(Number.isFinite(level) ? level : 0)));

/** 角色的槽位总数：1 + 两个技能的等级；技能 typeID 缺失（SDE 没查到）按 0 级 */
export function slotCounts(level: (skillID: number) => number, ids: SlotSkillIds): SlotCounts {
  const of = (key: SlotSkillKey) => (ids[key] === undefined ? 0 : clampLevel(level(ids[key]!)));
  const count = (pool: SlotPool) => 1 + of(POOL_SKILLS[pool][0]) + of(POOL_SKILLS[pool][1]);
  return { manufacturing: count('manufacturing'), science: count('science'), reaction: count('reaction') };
}

/** 槽位技能里 SDE 没查到 typeID 的（界面提示槽位是按 1 估算的） */
export const missingSlotSkills = (ids: SlotSkillIds): SlotSkillKey[] =>
  (Object.keys(SLOT_SKILL_NAMES) as SlotSkillKey[]).filter((key) => ids[key] === undefined);

/** 一份计划里各槽位池的任务总秒数（槽位 × 秒） */
export function poolSeconds(jobs: readonly { kind: JobKind; seconds: number }[]): SlotCounts {
  const total: SlotCounts = { manufacturing: 0, science: 0, reaction: 0 };
  for (const job of jobs) total[poolOf(job.kind)] += job.seconds;
  return total;
}
