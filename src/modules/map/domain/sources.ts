/**
 * 星图的数据源注册表。每个源是一个“无参数、带自己缓存”的加载函数，
 * 返回 星系 ID → 值 的映射（或别的整体数据）。新增数据源 = 在 SOURCES 里加一项，
 * 然后在 coloring.ts 的 COLORINGS 里用 `needs` 声明依赖，页面的加载、失败处理自动带上。
 * 各源自己负责缓存头、限流（走 esiFetch）和失败后不留脏缓存。
 */
import { loadSovereignty, loadSystemJumps, loadSystemKills } from './activity';

export const SOURCES = {
  kills: loadSystemKills,
  jumps: loadSystemJumps,
  sovereignty: loadSovereignty,
};

export type SourceKey = keyof typeof SOURCES;
export type SourceValues = {
  [K in SourceKey]: Awaited<ReturnType<(typeof SOURCES)[K]>>;
};
export type SourceStatus = 'idle' | 'loading' | 'ready' | 'failed';
