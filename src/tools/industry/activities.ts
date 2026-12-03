/**
 * 工业页的活动：制造、研究（材料 / 时间）、复制、发明、逆向、反应都在 /industry 里切换。
 * 活动写在 URL 的 `activity` 参数里；没有或不认识的值 = 制造。
 * 研究、复制、发明、逆向、反应各自的其它参数（blueprint、kind、outcome、relic、runs）沿用原来各工具的入口约定。
 * 旧的独立路径（/research 等）在路由里重定向到这里，旧链接继续有效。
 */
import type { BlueprintActivity } from '@/api/sde/types';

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

/** 切换活动的地址：制造用不带参数的 /industry；其它活动带上当前蓝图（该蓝图有这个活动时） */
export const activityLocation = (
  next: ActivityId,
  carry?: { blueprintTypeID: number; activities: Partial<Record<BlueprintActivity, unknown>> },
  kind?: 'material' | 'time',
) => {
  const query: Record<string, string> = {};
  if (next !== 'manufacturing') query.activity = next;
  if (carry && blueprintHasActivity(carry.activities, next) && next !== 'manufacturing') query.blueprint = String(carry.blueprintTypeID);
  if (next === 'research' && kind) query.kind = kind;
  return { name: 'industry', query };
};
