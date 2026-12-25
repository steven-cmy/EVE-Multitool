/** 计划的可持久化状态（纯数据，解析时逐字段校验，损坏的存档退回默认值） */
import { DEFAULT_PLANETARY_DAYS } from './planetary';
import { parseManualBlueprints, parseStock, type ManualBlueprint, type Stock } from './library';
import { defaultFreight, parseFreight, type FreightState } from './freight';
import { defaultRefining, parseRefining, type RefiningState } from './refining';
import { parseSelfSource } from './supply';
import type { PlanTarget } from './resolve';
import { parseRun, type PlanRun } from './run';
import { parseGoals, type TargetGoals } from './deadline';
import { parseCheapest, type Process } from './process';
import { BLUEPRINT_WAYS, DEFAULT_INVENTION_PREFS } from './types';
import type { Activity, BlueprintPrefs, InventionPrefs, Objective, SelfSource } from './types';

export const PLAN_ACTIVITIES: readonly Activity[] = ['manufacturing', 'reaction', 'invention', 'copying'];

export const DEFAULT_FACILITY_ID = 'default-facility';
export const DEFAULT_REACTION_FACILITY_ID = 'plan-reaction-default';
/** 不是设施档案，表示跟随工业页选的生产地点 */
export const SITE_FACILITY_ID = 'production-site';

/** 多角色：哪些角色档案参与、任务手动指定、任务拆分与结转设置 */
export interface CrewState {
  /** 参与的角色档案 id；空 = 只用计划的基准角色。第一个是基准角色（税费与基准耗时） */
  memberIds: string[];
  /** 任务 key → 角色档案 id（没有 = 自动分配） */
  manual: Record<string, string>;
  /** 每个任务最长小时（0 = 只受蓝图流程数与 30 天限制） */
  maxJobHours: number;
  /** 把 ESI 在跑的制造 / 反应任务的产出算作库存 */
  countRunning: boolean;
  /** 批次数与是否把多余产物结转到下一轮 */
  rounds: number;
  carry: boolean;
}

export const MAX_ROUNDS = 50;

export const defaultCrew = (): CrewState => ({
  memberIds: [],
  manual: {},
  maxJobHours: 0,
  countRunning: false,
  rounds: 1,
  carry: true,
});

export function parseCrew(raw: unknown): CrewState {
  const fallback = defaultCrew();
  if (!raw || typeof raw !== 'object') return fallback;
  const v = raw as Record<string, unknown>;
  const manual: Record<string, string> = {};
  if (v.manual && typeof v.manual === 'object') {
    for (const [key, id] of Object.entries(v.manual)) if (key && typeof id === 'string' && id) manual[key] = id;
  }
  const rounds = typeof v.rounds === 'number' && Number.isFinite(v.rounds) ? Math.floor(v.rounds) : 1;
  return {
    memberIds: Array.isArray(v.memberIds)
      ? [...new Set(v.memberIds.filter((id): id is string => typeof id === 'string' && id.length > 0))]
      : [],
    manual,
    maxJobHours: finiteNonNegative(v.maxJobHours),
    countRunning: v.countRunning === true,
    rounds: Math.min(MAX_ROUNDS, Math.max(1, rounds)),
    carry: v.carry !== false,
  };
}

export interface PlanState {
  version: 1;
  targets: PlanTarget[];
  /** 成品的自定义单价，只在这份计划里代替市场价；同一种物品当材料用时不看它 */
  salePrices: Record<number, number>;
  /** 成品的优先级和要求完工的时间；没有就是普通、不限时间 */
  goals: TargetGoals;
  /** typeID → 买 / 造；自动不存 */
  overrides: Record<number, 'buy' | 'build'>;
  selfSources: Record<number, SelfSource>;
  /** 整个流程按省钱选过的，记下当时选了什么；后来改过就对不上了 */
  cheapest: Partial<Record<Process, string>>;
  /** 各活动用哪个设施档案；SITE_FACILITY_ID = 跟随工业页选的生产地点 */
  facilities: Record<Activity, string>;
  /** 已经检查过要不要改成跟随生产地点（只在有这个选项之前保存的计划上做一次） */
  siteChecked: boolean;
  characterId: string;
  /** 用户手选过角色档案；没选过时已登录的 ESI 角色优先 */
  characterChosen: boolean;
  priceId: string;
  /** 优化目标（推荐与「采用最优」按它来） */
  objective: Objective;
  /** 一个任务小时折多少 ISK（minCost / maxIskPerHour 用），0 = 不折 */
  jobHourValue: number;
  /** 最少资金占用时利润不能低于多少；没填就不限 */
  minProfit?: number;
  /** 想赚百分之几（利润 ÷ 成本）；没有就只看保本 */
  targetMargin?: number;
  /** 资金回报率最高时最高占用不能超过多少；没填就不限 */
  budget?: number;
  /** 每隔几天买一次材料，赶在用到之前买；0 就是一开始全部买齐 */
  buyEvery: number;
  /** 各 T2 产物的发明偏好 */
  inventions: Record<number, InventionPrefs>;
  /** 各组件的图纸从哪里来，按产物存；没有就是用已有的 */
  blueprints: Record<number, BlueprintPrefs>;
  crew: CrewState;
  /** 每段路怎么运 */
  freight: FreightState;
  /** 买压缩矿自己精炼 */
  refining: RefiningState;
  /** 行星上的生产打算用多少天 */
  planetaryDays: number;
  /** 成品备齐后多少天卖掉；没填就不估 */
  sellDays?: number;
  /** 开始执行以后的步骤和进度；没有就是还在规划 */
  run?: PlanRun;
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
    /** 先用囤货；和上面的抵扣分开 */
    usePile: boolean;
    /** 囤货地点；不填就是制造的地点 */
    pilePlace?: number;
  };
}

export const defaultPlanState = (): PlanState => ({
  version: 1,
  targets: [],
  salePrices: {},
  goals: {},
  overrides: {},
  selfSources: {},
  cheapest: {},
  facilities: {
    manufacturing: SITE_FACILITY_ID,
    reaction: SITE_FACILITY_ID,
    invention: SITE_FACILITY_ID,
    copying: SITE_FACILITY_ID,
  },
  siteChecked: true,
  characterId: 'default-character',
  characterChosen: false,
  priceId: 'default-price',
  objective: 'minCost',
  jobHourValue: 0,
  buyEvery: 0,
  inventions: {},
  blueprints: {},
  crew: defaultCrew(),
  freight: defaultFreight(),
  refining: defaultRefining(),
  planetaryDays: DEFAULT_PLANETARY_DAYS,
  ownedCharacterIds: [],
  library: { useEsi: true, manual: [] },
  stock: { useEsi: false, locationIds: [], pasted: {}, enabled: false, usePile: true },
});

const OBJECTIVES: readonly Objective[] = ['minCost', 'maxIskPerHour', 'minTime', 'minCapital', 'maxReturn'];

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
    relic: positiveInt(v.relic),
  };
}

/** 图纸来源的校验；来源不认识的整条丢掉 */
export function parseBlueprintPrefs(raw: unknown): BlueprintPrefs | undefined {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const way = BLUEPRINT_WAYS.find((entry) => entry === v.way);
  if (!way) return undefined;
  const level = (value: unknown, max: number) => (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max ? value : undefined);
  return { way, copyPrice: optionalPrice(v.copyPrice), originalPrice: optionalPrice(v.originalPrice), me: level(v.me, 10), te: level(v.te, 20), runs: positiveInt(v.runs) };
}

const positiveInt = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;

const finiteNonNegative = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;

/** 只留现在的成品的，0 和负数不算价格 */
function parseSalePrices(raw: unknown, targets: readonly PlanTarget[]): Record<number, number> {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(
    targets.flatMap(({ typeID }) => {
      const price = optionalPrice(v[typeID]);
      return price ? [[typeID, price]] : [];
    }),
  );
}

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
      const source = parseSelfSource(value);
      if (typeID && source) selfSources[typeID] = source;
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

  const blueprints: PlanState['blueprints'] = {};
  if (p.blueprints && typeof p.blueprints === 'object') {
    for (const [key, value] of Object.entries(p.blueprints)) {
      const typeID = positiveInt(Number(key));
      const prefs = parseBlueprintPrefs(value);
      if (typeID && prefs) blueprints[typeID] = prefs;
    }
  }

  const ids = (value: unknown): number[] =>
    Array.isArray(value) ? [...new Set(value.filter((x): x is number => Number.isInteger(x) && x > 0))] : [];
  const libraryRaw = (p.library && typeof p.library === 'object' ? p.library : {}) as Record<string, unknown>;
  const stockRaw = (p.stock && typeof p.stock === 'object' ? p.stock : {}) as Record<string, unknown>;

  return {
    version: 1,
    targets,
    salePrices: parseSalePrices(p.salePrices, targets),
    goals: parseGoals(p.goals, targets),
    overrides,
    selfSources,
    facilities,
    siteChecked: p.siteChecked === true,
    characterId: typeof p.characterId === 'string' && p.characterId ? p.characterId : fallback.characterId,
    characterChosen: p.characterChosen === true,
    priceId: typeof p.priceId === 'string' && p.priceId ? p.priceId : fallback.priceId,
    objective: OBJECTIVES.includes(p.objective as Objective) ? (p.objective as Objective) : fallback.objective,
    // 以前叫 slotHourValue，而且最低成本不看它；“最高利润”并进了最低成本，它的价值要留着
    jobHourValue: finiteNonNegative(p.jobHourValue ?? (p.objective === 'maxProfit' || p.objective === 'maxIskPerHour' ? (p as Record<string, unknown>).slotHourValue : 0)),
    cheapest: parseCheapest(p.cheapest),
    minProfit: optionalPrice(p.minProfit),
    targetMargin: optionalPrice(p.targetMargin),
    budget: optionalPrice(p.budget),
    buyEvery: finiteNonNegative(p.buyEvery),
    inventions,
    blueprints,
    crew: parseCrew(p.crew),
    freight: parseFreight(p.freight),
    refining: parseRefining(p.refining),
    planetaryDays: finiteNonNegative(p.planetaryDays) || DEFAULT_PLANETARY_DAYS,
    sellDays: optionalPrice(p.sellDays),
    run: parseRun(p.run),
    ownedCharacterIds: ids(p.ownedCharacterIds),
    library: { useEsi: libraryRaw.useEsi !== false, manual: parseManualBlueprints(libraryRaw.manual) },
    stock: {
      useEsi: stockRaw.useEsi === true,
      locationIds: ids(stockRaw.locationIds),
      pasted: parseStock(stockRaw.pasted),
      enabled: stockRaw.enabled === true,
      usePile: stockRaw.usePile !== false,
      pilePlace: positiveInt(stockRaw.pilePlace),
    },
  };
}
