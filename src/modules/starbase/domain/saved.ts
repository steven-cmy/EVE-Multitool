import { parsePlan, planQuery, type StarbasePlan } from './plan';

/** 上次编辑的配置：不带参数打开页面，或从物品详情页加建筑时接着用 */
const KEY = 'starbase-plan-v1';

export const readSavedPlan = (): StarbasePlan => {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return parsePlan((value ?? {}) as Record<string, unknown>);
  } catch {
    return parsePlan({});
  }
};

export const savePlan = (plan: StarbasePlan): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify(planQuery(plan)));
  } catch {
    // 存不了就只留在网址里
  }
};
