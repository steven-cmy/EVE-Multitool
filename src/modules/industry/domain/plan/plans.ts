/** 多份生产计划：本机存档的行、所有计划共用的选择、导出文件（纯数据，解析时逐字段校验） */
import { parseManualBlueprints } from './library';
import { parseUses, type SavedUse } from './conflicts';
import { strictest } from './deadline';
import { isProfile } from './profiles';
import { defaultPlanState, parsePlanState, SITE_FACILITY_ID, type PlanState } from './state';
import type { FacilityProfile } from './types';

/** 多份计划之前唯一的那一行；搬走后原样留着，退回旧版本还能用 */
export const LEGACY_PLAN_ID = 'current';
/** 所有计划共用的选择单独占一行 */
export const SHARED_ID = 'shared';
/** 囤货也是所有计划共用，单独一行 */
export const STOCKPILE_ID = 'stockpile';

/** 换计划时不变的部分：蓝图库、技能来源、价格档案 */
export type SharedChoices = Pick<PlanState, 'library' | 'characterId' | 'characterChosen' | 'priceId'>;

export interface SavedPlan {
  id: string;
  /** 空 = 没起过名字，界面按产物显示 */
  name: string;
  createdAt: number;
  updatedAt: number;
  state: PlanState;
  /** 没开始执行时，上次排出来各角色槽位什么时候在用；拿来和别的计划比 */
  uses?: SavedUse[];
}

export const newPlanId = (now = Date.now()) => `plan-${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const sharedOf = ({ library, characterId, characterChosen, priceId }: PlanState): SharedChoices => ({
  library,
  characterId,
  characterChosen,
  priceId,
});

const record = (raw: unknown): Record<string, unknown> => (raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {});
const time = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);
export const cleanName = (value: unknown): string => (typeof value === 'string' ? value.trim().slice(0, 80) : '');

export const parseShared = (raw: unknown): SharedChoices => sharedOf(parsePlanState(raw));

export function parseSavedPlan(id: string, raw: unknown): SavedPlan {
  const v = record(raw);
  const createdAt = time(v.createdAt);
  return { id, name: cleanName(v.name), createdAt, updatedAt: time(v.updatedAt) || createdAt, state: parsePlanState(v.state), uses: parseUses(v.uses) };
}

/**
 * 几份计划并成一份：同一种成品数量相加，优先级取高的，要求完工的时间取早的。
 * 任何一份里自制的组件都自制；其他设置两边都有时用第一份的，物流、库存和优化目标也用第一份的。
 * 手动指定的角色和执行进度不带过来。primaryId 是没选参与角色的计划实际用的那个角色
 */
export function mergePlans(base: PlanState, others: readonly PlanState[], primaryId: string): PlanState {
  const all = [base, ...others];
  const targets = new Map<number, number>();
  const goals: PlanState['goals'] = {};
  for (const plan of all) {
    for (const { typeID, quantity } of plan.targets) {
      goals[typeID] = targets.has(typeID) ? strictest(goals[typeID], plan.goals[typeID]) : { ...plan.goals[typeID] };
      targets.set(typeID, (targets.get(typeID) ?? 0) + quantity);
    }
  }
  const joined = <T>(pick: (plan: PlanState) => Record<number, T>): Record<number, T> => Object.assign({}, ...[...all].reverse().map(pick)) as Record<number, T>;
  const members = [...new Set(all.flatMap((plan) => (plan.crew.memberIds.length ? plan.crew.memberIds : [primaryId])))];
  return parsePlanState({
    ...base,
    targets: [...targets].map(([typeID, quantity]) => ({ typeID, quantity })),
    goals,
    salePrices: joined((plan) => plan.salePrices),
    overrides: joined((plan) => plan.overrides),
    selfSources: joined((plan) => plan.selfSources),
    inventions: joined((plan) => plan.inventions),
    blueprints: joined((plan) => plan.blueprints),
    cheapest: {},
    crew: { ...base.crew, memberIds: all.some((plan) => plan.crew.memberIds.length) ? members : [], manual: {} },
    run: undefined,
  });
}

/** 新计划沿用上一份的设施、角色、运输方式和库存来源，产物、组件来源和手填的数量从头开始 */
export function blankLike(state: PlanState): PlanState {
  return {
    ...defaultPlanState(),
    ...sharedOf(state),
    facilities: { ...state.facilities },
    siteChecked: state.siteChecked,
    objective: state.objective,
    jobHourValue: state.jobHourValue,
    targetMargin: state.targetMargin,
    buyEvery: state.buyEvery,
    crew: { ...state.crew, memberIds: [...state.crew.memberIds], manual: {}, rounds: 1 },
    freight: JSON.parse(JSON.stringify(state.freight)) as PlanState['freight'],
    ownedCharacterIds: [...state.ownedCharacterIds],
    stock: { ...state.stock, locationIds: [...state.stock.locationIds], pasted: {} },
  };
}

// ---- 导出文件 ----
const FILE_FORMAT = 'eve-multitool-plans';

export interface PlanFile {
  plans: Pick<SavedPlan, 'name' | 'state'>[];
  /** 计划用到的设施档案；换一台设备时要跟着走 */
  facilities: FacilityProfile[];
}

export function serializePlans(plans: readonly SavedPlan[], profiles: readonly FacilityProfile[]): string {
  const used = new Set(plans.flatMap(({ state }) => Object.values(state.facilities)).filter((id) => id !== SITE_FACILITY_ID));
  return JSON.stringify(
    {
      format: FILE_FORMAT,
      version: 1,
      plans: plans.map(({ name, state }) => ({ name, state })),
      facilities: profiles.filter((profile) => used.has(profile.id)),
    },
    null,
    2,
  );
}

/** 读导出文件；以前复制出来的单份计划 JSON 也认。不是计划就抛错，不拿默认值充数 */
export function parsePlanFile(text: string): PlanFile {
  const v = record(JSON.parse(text));
  if (v.format === FILE_FORMAT && Array.isArray(v.plans) && v.plans.length > 0) {
    return {
      plans: v.plans.map((entry) => ({ name: cleanName(record(entry).name), state: parsePlanState(record(entry).state) })),
      facilities: Array.isArray(v.facilities) ? v.facilities.filter((entry): entry is FacilityProfile => isProfile('facility', entry)) : [],
    };
  }
  if (v.format === undefined && Array.isArray(v.targets)) return { plans: [{ name: '', state: parsePlanState(v) }], facilities: [] };
  throw new Error('not a plan file');
}

/** 导入文件里的手填蓝图：本机已经填过的不动，只补没有的 */
export function addBlueprints(library: PlanState['library'], incoming: readonly PlanState[]): PlanState['library'] {
  const manual = new Map(library.manual.map((entry) => [entry.blueprintTypeID, entry] as const));
  for (const { library: other } of incoming)
    for (const entry of parseManualBlueprints(other.manual)) if (!manual.has(entry.blueprintTypeID)) manual.set(entry.blueprintTypeID, entry);
  return { ...library, manual: [...manual.values()] };
}
