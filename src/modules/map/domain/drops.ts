/**
 * 疑似投送（hot drop）：后端按近 7 天的击杀推断，只给次数和最近一次的时间（`/v1/kills/drops`）。
 * 没有列出的星系不代表安全；次数多的星系也可能只是跳的船多。
 */
import { backendBase, backendUrl } from '@/core/backend';
import type { components } from '@/core/backend/schema';

export type KillDrops = components['schemas']['KillDrops'];
export type SystemDrops = components['schemas']['SystemDrops'];

export async function loadDrops(fetchImpl: typeof fetch = fetch): Promise<KillDrops> {
  if (!backendBase()) throw new Error('no backend');
  const response = await fetchImpl(backendUrl('/v1/kills/drops'));
  if (!response.ok) throw new Error(`suspected drops: HTTP ${response.status}`);
  return (await response.json()) as KillDrops;
}

/** 后端的击杀不满 7 天时，返回从什么时候（秒）起是完整的；差一小时以内不算 */
export const dropsPartialSince = (data: KillDrops): number | undefined =>
  data.coveredFrom > data.generatedAt - data.windowSeconds + 3600 ? data.coveredFrom : undefined;
