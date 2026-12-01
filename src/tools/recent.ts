/** 最近打开过的工具，只存在本机 */
import { toolForRoute, type Tool } from '@/tools/registry';

const KEY = 'recent-tools';
const LIMIT = 4;

const readRoutes = (): unknown[] => {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};

/** 新的在前；已经下线的工具会被忽略 */
export const recentTools = (): Tool[] =>
  readRoutes()
    .map((name) => toolForRoute(name))
    .filter((tool) => tool !== undefined)
    .slice(0, LIMIT);

export const recordRecent = (routeName: unknown) => {
  const tool = toolForRoute(routeName);
  if (!tool) return;
  const others = readRoutes().filter((name) => name !== tool.route);
  try {
    localStorage.setItem(KEY, JSON.stringify([tool.route, ...others].slice(0, LIMIT)));
  } catch {
    // 存储不可用时只是不记录
  }
};
