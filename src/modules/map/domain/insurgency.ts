/**
 * 海盗入侵的腐败和镇压（后端 `/v1/warzone/insurgency`）。ESI 没有这份数据，后端定时从 EVE 官网取；
 * 官网取不到时后端给的是上一次的，所以要看 `fetchedAt`，太旧的不用。
 */
import { backendBase, backendUrl } from '@/core/backend';
import type { components } from '@/core/backend/schema';
import { securityClass } from '@/shared/route/security';

export type Insurgencies = components['schemas']['Insurgencies'];
export type InsurgencyLevel = components['schemas']['InsurgencyLevel'];
export interface SystemInsurgency {
  /** 海盗势力 */
  factionID: number;
  corruption: InsurgencyLevel;
  suppression: InsurgencyLevel;
}

export const MAX_STAGE = 5;
/** 超过这么久（秒）的数据不再显示；正常约 10 分钟更新一次 */
const TOO_OLD = 3 * 3600;

export async function loadInsurgencies(fetchImpl: typeof fetch = fetch): Promise<Insurgencies> {
  if (!backendBase()) throw new Error('no backend');
  const response = await fetchImpl(backendUrl('/v1/warzone/insurgency'));
  if (!response.ok) throw new Error(`backend ${response.status}`);
  return (await response.json()) as Insurgencies;
}

export const tooOld = (data: Insurgencies, now: number): boolean => now - data.fetchedAt > TOO_OLD;

export const insurgencyBySystem = (data: Insurgencies): Map<number, SystemInsurgency> =>
  new Map(
    data.campaigns.flatMap(({ factionId, systems }) =>
      systems.map(({ systemId, corruption, suppression }) => [
        systemId,
        { factionID: factionId, corruption, suppression },
      ]),
    ),
  );

/**
 * 低安平时不能放拦截泡泡；腐败到最高级后可以（CCP 官方文章 Pirate Insurgencies & Alignment：
 * 拦截泡泡发射器、重型拦截舰的泡泡和炸弹发射器）。
 */
export const allowsBubbles = (security: number, row: SystemInsurgency | undefined): boolean =>
  securityClass(security) === 'low' && row?.corruption.stage === MAX_STAGE;
