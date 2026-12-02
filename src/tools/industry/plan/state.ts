/** 计划的可持久化状态（纯数据，解析时逐字段校验，损坏的存档退回默认值） */
import type { PlanTarget } from './resolve';
import type { Activity } from './types';
import type { SelfSource } from './types';

export const PLAN_ACTIVITIES: readonly Activity[] = ['manufacturing', 'reaction', 'invention', 'copying'];

export const DEFAULT_FACILITY_ID = 'default-facility';
export const DEFAULT_REACTION_FACILITY_ID = 'plan-reaction-default';

export interface PlanState {
  version: 1;
  targets: PlanTarget[];
  /** typeID → 买 / 造；自动不存 */
  overrides: Record<number, 'buy' | 'build'>;
  selfSources: Record<number, SelfSource>;
  /** 各活动用哪个设施档案 */
  facilities: Record<Activity, string>;
  characterId: string;
  /** 用户手选过角色档案；没选过时已登录的 ESI 角色优先 */
  characterChosen: boolean;
  priceId: string;
}

export const defaultPlanState = (): PlanState => ({
  version: 1,
  targets: [],
  overrides: {},
  selfSources: {},
  facilities: {
    manufacturing: DEFAULT_FACILITY_ID,
    reaction: DEFAULT_REACTION_FACILITY_ID,
    invention: DEFAULT_FACILITY_ID,
    copying: DEFAULT_FACILITY_ID,
  },
  characterId: 'default-character',
  characterChosen: false,
  priceId: 'default-price',
});

const positiveInt = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;

const finiteNonNegative = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;

export function parsePlanState(raw: unknown): PlanState {
  const fallback = defaultPlanState();
  if (!raw || typeof raw !== 'object') return fallback;
  const p = raw as Record<string, unknown>;

  const targets: PlanTarget[] = [];
  if (Array.isArray(p.targets)) {
    for (const entry of p.targets) {
      const t = entry as Record<string, unknown> | null;
      const typeID = positiveInt(t?.typeID);
      const quantity = positiveInt(t?.quantity);
      if (typeID && quantity && !targets.some((target) => target.typeID === typeID)) targets.push({ typeID, quantity });
    }
  }

  const overrides: PlanState['overrides'] = {};
  if (p.overrides && typeof p.overrides === 'object') {
    for (const [key, value] of Object.entries(p.overrides)) {
      const typeID = positiveInt(Number(key));
      if (typeID && (value === 'buy' || value === 'build')) overrides[typeID] = value;
    }
  }

  const selfSources: PlanState['selfSources'] = {};
  if (p.selfSources && typeof p.selfSources === 'object') {
    for (const [key, value] of Object.entries(p.selfSources)) {
      const typeID = positiveInt(Number(key));
      const v = value as Record<string, unknown> | null;
      if (typeID && v && typeof v === 'object') {
        selfSources[typeID] = { unitCost: finiteNonNegative(v.unitCost), perHour: finiteNonNegative(v.perHour) };
      }
    }
  }

  const facilities = { ...fallback.facilities };
  if (p.facilities && typeof p.facilities === 'object') {
    const f = p.facilities as Record<string, unknown>;
    for (const activity of PLAN_ACTIVITIES) {
      if (typeof f[activity] === 'string' && f[activity]) facilities[activity] = f[activity] as string;
    }
  }

  return {
    version: 1,
    targets,
    overrides,
    selfSources,
    facilities,
    characterId: typeof p.characterId === 'string' && p.characterId ? p.characterId : fallback.characterId,
    characterChosen: p.characterChosen === true,
    priceId: typeof p.priceId === 'string' && p.priceId ? p.priceId : fallback.priceId,
  };
}
