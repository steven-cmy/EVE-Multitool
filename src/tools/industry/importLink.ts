/**
 * “从物品导入”的统一入口：任何页面（比如物品详情页）想把一个物品带进工业计算工具，
 * 都用 `industryImportLocation` 生成跳转目标，工业页用 `parseIndustryImport` 读回来。
 *
 * 约定（也写在 README 的“导入入口”一节）：
 *   /industry?type=<产物 typeID>&activity=manufacturing|invention[&me=0-10][&te=0-20][&runs=N][&bpc=1]
 *
 * `bpc=1` 表示带来的是蓝图副本（如发明产出）：流程数上限取传入的 runs，不是蓝图原件的 SDE 上限。
 *
 * type 永远是“产物”的 typeID（要造的东西），不是蓝图 ID；工业页自己会去找对应蓝图。
 * 目前工业页只实现了制造和发明；反应、拷贝、材料 / 时间研究还没有对应工具，
 * 所以 `importableActivity` 对它们返回 false，调用方不应为它们显示导入按钮。
 */
import type { RouteLocationRaw } from 'vue-router';
import type { BlueprintActivity } from '@/core/sde/types';

export type ImportActivity = 'manufacturing' | 'invention';

export interface IndustryImport {
  typeID: number;
  activity: ImportActivity;
  me?: number;
  te?: number;
  runs?: number;
  /** 蓝图副本：runs 就是副本剩余流程 */
  bpc?: boolean;
}

/** 蓝图活动是否有可以导入的计算工具 */
export const importableActivity = (activity: BlueprintActivity): activity is ImportActivity =>
  activity === 'manufacturing' || activity === 'invention';

export function industryImportLocation(request: IndustryImport): RouteLocationRaw {
  const query: Record<string, string> = {
    type: String(request.typeID),
    activity: request.activity,
  };
  if (request.me !== undefined) {
    query.me = String(request.me);
  }
  if (request.te !== undefined) {
    query.te = String(request.te);
  }
  if (request.runs !== undefined) {
    query.runs = String(request.runs);
  }
  if (request.bpc) {
    query.bpc = '1';
  }
  return { name: 'industry', query };
}

const firstValue = (value: unknown): string | undefined =>
  Array.isArray(value) ? firstValue(value[0]) : typeof value === 'string' ? value : undefined;

const parseInteger = (value: string | undefined, min: number, max: number): number | undefined => {
  if (value === undefined || !/^\d+$/.test(value)) {
    return undefined;
  }
  return Math.min(max, Math.max(min, Number(value)));
};

/** 读 /industry 的 query；没有有效的 type 时返回 undefined */
export function parseIndustryImport(query: Record<string, unknown>): IndustryImport | undefined {
  const typeID = parseInteger(firstValue(query.type), 0, Number.MAX_SAFE_INTEGER);
  if (!typeID) {
    return undefined;
  }
  return {
    typeID,
    activity: firstValue(query.activity) === 'invention' ? 'invention' : 'manufacturing',
    me: parseInteger(firstValue(query.me), 0, 10),
    te: parseInteger(firstValue(query.te), 0, 20),
    runs: parseInteger(firstValue(query.runs), 1, 1_000_000),
    bpc: firstValue(query.bpc) === '1' ? true : undefined,
  };
}
