/**
 * 开工条件（纯函数）：技能、材料、蓝图、任务槽位各自满足、缺少还是没有数据。
 * 示意图的连线颜色和悬停说明都由这里的结果决定。
 *
 * 原则：没有数据时一律是 unknown，不当成满足，也不当成缺少。
 */
import { isOriginal, type ManualBlueprint, type RawBlueprint, type Stock } from './plan/library';

/** ok 满足；missing 缺少；unknown 登录了但没有数据，无法判断；sim 没登录，只是模拟；idle 这里没有要判断的东西（没选蓝图、可选槽位空着） */
export type ReadyState = 'ok' | 'missing' | 'unknown' | 'sim' | 'idle';

/** 合并几项：有一项缺少就是缺少，否则有一项没数据就是没数据 */
export function combineStates(states: readonly ReadyState[]): ReadyState {
  if (states.includes('missing')) return 'missing';
  if (states.includes('unknown')) return 'unknown';
  if (states.includes('sim')) return 'sim';
  return states.includes('ok') ? 'ok' : 'idle';
}

export interface SkillCheck {
  typeID: number;
  need: number;
  /** 没有数据时为 undefined */
  have: number | undefined;
  state: ReadyState;
}

/** 同一技能出现多次（反应链的几级）时取最高要求；levelOf 返回 undefined 表示不知道 */
export function checkSkills(
  required: readonly { typeID: number; level: number }[],
  levelOf: (typeID: number) => number | undefined,
): SkillCheck[] {
  const needs = new Map<number, number>();
  for (const skill of required) needs.set(skill.typeID, Math.max(needs.get(skill.typeID) ?? 0, skill.level));
  return [...needs].map(([typeID, need]) => {
    const have = levelOf(typeID);
    return { typeID, need, have, state: have === undefined ? 'unknown' : have >= need ? 'ok' : 'missing' };
  });
}

/** 一种材料：stock 为 undefined 表示没有库存数据 */
export const checkStock = (stock: Readonly<Stock> | undefined, typeID: number, need: number): ReadyState =>
  stock === undefined ? 'unknown' : (stock[typeID] ?? 0) >= need ? 'ok' : 'missing';

/** 需要哪种蓝图：original 只能用原版（研究、复制）；copy 只能用拷贝（发明）；any 都行（制造、反应） */
export type BlueprintNeed = 'original' | 'copy' | 'any';

export interface BlueprintCheck {
  need: BlueprintNeed;
  runs: number;
  /** 有原版 */
  original: boolean;
  /** 拷贝剩余流程数合计 */
  copyRuns: number;
  state: ReadyState;
}

/**
 * 蓝图：rows 是角色蓝图（undefined = 没读过），manual 是手填的蓝图库。
 * 手填的能证明有，但没手填不能证明没有；所以没读过角色蓝图时，不够也只算没有数据。
 */
export function checkBlueprint(
  request: { typeID: number; need: BlueprintNeed; runs: number },
  rows: readonly RawBlueprint[] | undefined,
  manual: readonly ManualBlueprint[],
): BlueprintCheck {
  const mine = (rows ?? []).filter((row) => row.type_id === request.typeID);
  const filled = manual.filter((row) => row.blueprintTypeID === request.typeID);
  const original = mine.some(isOriginal) || filled.some((row) => row.original);
  // 同一张拷贝可能既读到又手填过：取大的，不相加
  const copyRuns = Math.max(
    mine.filter((row) => !isOriginal(row)).reduce((sum, row) => sum + Math.max(0, row.runs), 0),
    filled.filter((row) => !row.original).reduce((sum, row) => sum + row.runs, 0),
  );
  const enough =
    request.need === 'original' ? original : (request.need === 'any' && original) || copyRuns >= Math.max(1, request.runs);
  return {
    need: request.need,
    runs: request.runs,
    original,
    copyRuns,
    state: enough ? 'ok' : rows === undefined ? 'unknown' : 'missing',
  };
}

export interface SlotCheck {
  need: number;
  /** 槽位总数；不知道技能时为 undefined */
  max: number | undefined;
  /** 在跑任务占用的个数；没读过时为 undefined */
  running: number | undefined;
  state: ReadyState;
}

/** 槽位：总数都不够时，不用知道在跑任务也能判断为缺少 */
export function checkSlots(need: number, max: number | undefined, running: number | undefined): SlotCheck {
  let state: ReadyState = 'unknown';
  if (max !== undefined) {
    if (need > max) state = 'missing';
    else if (running !== undefined) state = need <= max - running ? 'ok' : 'missing';
  }
  return { need, max, running, state };
}
