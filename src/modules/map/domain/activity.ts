/**
 * 全宇宙的近期数据（ESI 公开接口，免登录）：近 1 小时击杀和跳跃、主权归属。
 * 缓存到响应的 Expires；限流按 429 / Retry-After 处理（esiFetch）。
 * 近 24 小时的全图击杀 ESI 不提供，要后端汇总接口才能做。
 */
import { ESI_BASE, TENANT } from '@/core/esi/constants';
import { esiFetch } from '@/core/esi/rateLimit';

export interface SystemKills {
  ships: number;
  pods: number;
  npc: number;
}

export interface Sovereignty {
  allianceID?: number;
  corporationID?: number;
  factionID?: number;
}

const FALLBACK_TTL_MS = 5 * 60_000;

const cached = <T>(path: string, parse: (body: never) => T) => {
  let value: Promise<T> | undefined;
  let expires = 0;
  return (): Promise<T> => {
    if (value && Date.now() < expires) return value;
    expires = Date.now() + FALLBACK_TTL_MS;
    value = esiFetch(`${ESI_BASE}${path}?datasource=${TENANT}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(`ESI ${response.status}`);
        const until = Date.parse(response.headers.get('expires') ?? '');
        if (until > Date.now()) expires = until;
        return parse((await response.json()) as never);
      })
      .catch((error) => {
        value = undefined;
        throw error;
      });
    return value;
  };
};

export const loadSystemKills = cached(
  '/universe/system_kills/',
  (rows: { system_id: number; ship_kills: number; pod_kills: number; npc_kills: number }[]) =>
    new Map<number, SystemKills>(
      rows.map((r) => [r.system_id, { ships: r.ship_kills, pods: r.pod_kills, npc: r.npc_kills }]),
    ),
);

export const loadSystemJumps = cached(
  '/universe/system_jumps/',
  (rows: { system_id: number; ship_jumps: number }[]) =>
    new Map<number, number>(rows.map((r) => [r.system_id, r.ship_jumps])),
);

export const loadSovereignty = cached(
  '/sovereignty/map/',
  (
    rows: {
      system_id: number;
      alliance_id?: number;
      corporation_id?: number;
      faction_id?: number;
    }[],
  ) =>
    new Map<number, Sovereignty>(
      rows.map((r) => [
        r.system_id,
        { allianceID: r.alliance_id, corporationID: r.corporation_id, factionID: r.faction_id },
      ]),
    ),
);
