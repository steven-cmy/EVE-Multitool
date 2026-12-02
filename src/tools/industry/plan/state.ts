/** 计划的可持久化状态（纯数据，解析时逐字段校验，损坏的存档退回默认值） */
import { parseManualBlueprints, parseStock, type ManualBlueprint, type Stock } from './library';
import type { PlanTarget } from './resolve';
import { DEFAULT_INVENTION_PREFS } from './types';
import type { Activity, InventionPrefs, Objective, SelfSource } from './types';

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
  /** 优化目标（推荐与「采用最优」按它来） */
  objective: Objective;
  /** 一个任务小时折多少 ISK（maxProfit / maxIskPerHour 用） */
  slotHourValue: number;
  /** 各 T2 产物的发明偏好 */
  inventions: Record<number, InventionPrefs>;
  /** 蓝图库与库存读哪些已登录角色（空 = 只用当前角色） */
  ownedCharacterIds: number[];
  library: {
    /** 用 ESI 角色蓝图（需要授权 esi-characters.read_blueprints.v1） */
    useEsi: boolean;
    /** 手填 / 粘贴 / JSON 导入的蓝图（同一张蓝图手填优先） */
    manual: ManualBlueprint[];
  };
  stock: {
    /** 用 ESI 资产抵扣（需要授权 esi-assets.read_assets.v1） */
    useEsi: boolean;
    /** 只算这些位置里的资产（空 = 不限位置） */
    locationIds: number[];
    /** 粘贴的库存 */
    pasted: Stock;
    /** 是否启用抵扣（关闭 = 完全不扣，保留数据） */
    enabled: boolean;
  };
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
  objective: 'minCost',
  slotHourValue: 0,
  inventions: {},
  ownedCharacterIds: [],
  library: { useEsi: true, manual: [] },
  stock: { useEsi: false, locationIds: [], pasted: {}, enabled: false },
});

const OBJECTIVES: readonly Objective[] = ['minCost', 'maxProfit', 'maxIskPerHour', 'minTime'];

const optionalPrice = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

/** 单个发明偏好的校验（损坏的字段退回默认） */
export function parseInventionPrefs(raw: unknown): InventionPrefs {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const decryptor = v.decryptor;
  return {
    t2: v.t2 === 'buy' || v.t2 === 'invent' || v.t2 === 'auto' ? v.t2 : DEFAULT_INVENTION_PREFS.t2,
    t1: v.t1 === 'buy' || v.t1 === 'copy' || v.t1 === 'auto' ? v.t1 : DEFAULT_INVENTION_PREFS.t1,
    decryptor:
      decryptor === 'none' || decryptor === 'auto'
        ? decryptor
        : typeof decryptor === 'number' && Number.isInteger(decryptor) && decryptor > 0
          ? decryptor
          : DEFAULT_INVENTION_PREFS.decryptor,
    t2Price: optionalPrice(v.t2Price),
    t1Price: optionalPrice(v.t1Price),
  };
}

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

  const inventions: PlanState['inventions'] = {};
  if (p.inventions && typeof p.inventions === 'object') {
    for (const [key, value] of Object.entries(p.inventions)) {
      const typeID = positiveInt(Number(key));
      if (typeID) inventions[typeID] = parseInventionPrefs(value);
    }
  }

  const ids = (value: unknown): number[] =>
    Array.isArray(value) ? [...new Set(value.filter((x): x is number => Number.isInteger(x) && x > 0))] : [];
  const libraryRaw = (p.library && typeof p.library === 'object' ? p.library : {}) as Record<string, unknown>;
  const stockRaw = (p.stock && typeof p.stock === 'object' ? p.stock : {}) as Record<string, unknown>;

  return {
    version: 1,
    targets,
    overrides,
    selfSources,
    facilities,
    characterId: typeof p.characterId === 'string' && p.characterId ? p.characterId : fallback.characterId,
    characterChosen: p.characterChosen === true,
    priceId: typeof p.priceId === 'string' && p.priceId ? p.priceId : fallback.priceId,
    objective: OBJECTIVES.includes(p.objective as Objective) ? (p.objective as Objective) : fallback.objective,
    slotHourValue: finiteNonNegative(p.slotHourValue),
    inventions,
    ownedCharacterIds: ids(p.ownedCharacterIds),
    library: { useEsi: libraryRaw.useEsi !== false, manual: parseManualBlueprints(libraryRaw.manual) },
    stock: {
      useEsi: stockRaw.useEsi === true,
      locationIds: ids(stockRaw.locationIds),
      pasted: parseStock(stockRaw.pasted),
      enabled: stockRaw.enabled === true,
    },
  };
}
