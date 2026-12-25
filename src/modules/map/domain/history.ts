/**
 * 后端自己攒的历史（`/v1/warzone/npc-kills`、`/v1/warzone/sovereignty-changes`）：ESI 只给近 1 小时的
 * NPC 被毁数和现在的主权归属。后端刚部署时记录还短，界面上要写明从什么时候开始记，不能把没记到的当成 0。
 */
import { backendBase, backendUrl } from '@/core/backend';
import type { components } from '@/core/backend/schema';

export type SovereigntyChange = components['schemas']['SovereigntyChange'];

/** 近 24 小时被毁的海盗和警察舰船 */
export interface NpcDay {
  /** 从什么时候算起，秒级时间戳 */
  from: number;
  /** 其中有几个小时的数据；不到 24 时不完整 */
  hours: number;
  systems: ReadonlyMap<number, number>;
}
export interface SovereigntyHistory {
  /** 从什么时候开始记录，秒级时间戳 */
  from: number;
  /** 星系 → 变更，新的在前 */
  systems: ReadonlyMap<number, readonly SovereigntyChange[]>;
}

export const FULL_DAY = 24;
/** 后端保留的天数 */
const KEPT_DAYS = 90;
/** 和后端的 `max-age` 一致 */
const TTL_MS = 300_000;

const cached = <B, T>(path: string, parse: (body: B) => T) => {
  let value: Promise<T> | undefined;
  let at = 0;
  return (fetchImpl: typeof fetch = fetch): Promise<T> => {
    if (!backendBase()) return Promise.reject(new Error('no backend'));
    if (value && Date.now() - at < TTL_MS) return value;
    at = Date.now();
    value = fetchImpl(backendUrl(path))
      .then(async (response) => {
        if (!response.ok) throw new Error(`backend ${response.status}`);
        return parse((await response.json()) as B);
      })
      .catch((error) => {
        value = undefined;
        throw error;
      });
    return value;
  };
};

export const loadNpcDay = cached(
  '/v1/warzone/npc-kills',
  ({ from, hours, systems }: components['schemas']['NpcKills']): NpcDay => ({
    from,
    hours,
    systems: new Map(systems.map(({ systemId, kills }) => [systemId, kills])),
  }),
);

export const loadSovereigntyHistory = cached(
  '/v1/warzone/sovereignty-changes',
  ({ from, changes }: components['schemas']['SovereigntyChanges']): SovereigntyHistory => {
    const systems = new Map<number, SovereigntyChange[]>();
    for (const row of changes)
      systems.set(row.systemId, [...(systems.get(row.systemId) ?? []), row]);
    return { from, systems };
  },
);

/** 记录还不满 90 天时，返回开始的时间（秒）；差一天以内不算 */
export const recordedSince = (from: number, now: number): number | undefined =>
  from > now - (KEPT_DAYS - 1) * 86_400 ? from : undefined;
