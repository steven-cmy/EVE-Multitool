/**
 * 工业页的活动：制造、研究（材料 / 时间）、复制、发明、逆向、反应都在 /industry 里切换。
 * 活动写在 URL 的 `activity` 参数里；没有或不认识的值 = 制造。
 * 研究、复制、发明、逆向、反应各自的其它参数（blueprint、kind、outcome、relic、runs）沿用原来各工具的入口约定。
 * 旧的独立路径（/research 等）在路由里重定向到这里，旧链接继续有效。
 */
import type { BlueprintActivity } from '@/core/sde/types';

export const ACTIVITIES = ['manufacturing', 'research', 'copying', 'invention', 'reverse', 'reaction'] as const;
export type ActivityId = (typeof ACTIVITIES)[number];

const first = (value: unknown): string | undefined => (Array.isArray(value) ? first(value[0]) : typeof value === 'string' ? value : undefined);

export const parseActivity = (query: Record<string, unknown>): ActivityId => {
  const raw = first(query.activity);
  // 旧链接 /industry?type=…&activity=invention 带的是产物，走导入逻辑，不当作发明页
  if (first(query.type)) return 'manufacturing';
  return (ACTIVITIES as readonly string[]).includes(raw ?? '') ? (raw as ActivityId) : 'manufacturing';
};

/** 一张蓝图上哪些活动能在对应面板里直接打开（逆向读的是遗物，不由制造页的蓝图带入） */
export const blueprintHasActivity = (activities: Partial<Record<BlueprintActivity, unknown>>, id: ActivityId): boolean => {
  switch (id) {
    case 'manufacturing':
      return Boolean(activities.manufacturing);
    case 'research':
      return Boolean(activities.research_material || activities.research_time);
    case 'copying':
      return Boolean(activities.copying);
    case 'invention':
      return Boolean(activities.invention);
    case 'reaction':
      return Boolean(activities.reaction);
    default:
      return false;
  }
};

/** 活动栏上的按钮：研究拆成材料 / 时间两个 */
export type ActivityButton = 'manufacturing' | 'me' | 'te' | 'copying' | 'invention' | 'reverse' | 'reaction';

type ActivityMap = Partial<Record<BlueprintActivity, { products?: { typeID: number }[] } | undefined>>;

/**
 * 活动栏按钮哪些可点：按蓝图的活动表。
 * T2 蓝图自己没有发明活动，但它能被某张 T1 蓝图发明（inventionSource）：发明按钮同样可点，点了去那张 T1 蓝图。
 * 没有蓝图（activities 为空）时都可点，让用户先切过去再选蓝图。
 */
export const availableActivities = (activities?: ActivityMap, inventionSource?: number): Record<ActivityButton, boolean> => {
  if (!activities) return { manufacturing: true, me: true, te: true, copying: true, invention: true, reverse: true, reaction: true };
  return {
    manufacturing: Boolean(activities.manufacturing),
    me: Boolean(activities.research_material),
    te: Boolean(activities.research_time),
    copying: Boolean(activities.copying),
    invention: Boolean(activities.invention) || inventionSource !== undefined,
    reverse: true,
    reaction: Boolean(activities.reaction),
  };
};

export interface ManufactureCarry {
  typeID: number;
  me?: number;
  te?: number;
  /** 流程数；副本时就是副本剩余流程 */
  runs?: number;
  bpc?: boolean;
}

export interface ActivityCarry {
  blueprintTypeID: number;
  activities: ActivityMap;
  /** 当前蓝图的 ME / TE：带到研究（当前等级）和复制（继承） */
  me?: number;
  te?: number;
  /**
   * 去制造时带什么：不写就是当前蓝图自己的产物（带上面的 ME / TE）；
   * 发明、逆向产出的是另一张蓝图的副本，去制造的是它的产物。
   */
  manufacture?: ManufactureCarry;
  /** 当前蓝图是 T2 蓝图时，能发明它的 T1 蓝图 */
  inventionSource?: number;
}

/**
 * 切换活动的地址：
 * - 制造：蓝图有制造活动时带着产物回去（/industry?type=…），不然用不带参数的 /industry；
 * - 研究 / 复制：蓝图有这个活动时带上蓝图和当前 ME / TE；
 * - 发明：蓝图自己能发明就带它；否则带能发明它的 T1 蓝图，并用 outcome 选中当前这张 T2 蓝图；
 * - 逆向 / 反应：不带蓝图（读的是遗物 / 配方）。
 */
export const activityLocation = (next: ActivityId, carry?: ActivityCarry, kind?: 'material' | 'time') => {
  const query: Record<string, string> = {};
  if (next === 'manufacturing') {
    const own = carry?.activities.manufacturing?.products?.[0]?.typeID;
    const target: ManufactureCarry | undefined =
      carry?.manufacture ?? (own ? { typeID: own, me: carry?.me, te: carry?.te } : undefined);
    if (target) {
      query.type = String(target.typeID);
      query.activity = 'manufacturing';
      if (target.me !== undefined) query.me = String(target.me);
      if (target.te !== undefined) query.te = String(target.te);
      if (target.runs !== undefined) query.runs = String(target.runs);
      if (target.bpc) query.bpc = '1';
    }
    return { name: 'industry', query };
  }
  query.activity = next;
  if (carry && next === 'invention' && !carry.activities.invention && carry.inventionSource !== undefined) {
    query.blueprint = String(carry.inventionSource);
    query.outcome = String(carry.blueprintTypeID);
    return { name: 'industry', query };
  }
  if (carry && blueprintHasActivity(carry.activities, next)) {
    query.blueprint = String(carry.blueprintTypeID);
    if (next === 'research' || next === 'copying') {
      if (carry.me !== undefined) query.me = String(carry.me);
      if (carry.te !== undefined) query.te = String(carry.te);
    }
  }
  if (next === 'research' && kind) query.kind = kind;
  return { name: 'industry', query };
};
