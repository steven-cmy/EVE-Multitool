/**
 * 全宇宙的近期数据（ESI 公开接口，免登录）：近 1 小时击杀和跳跃、主权归属。
 * 缓存到响应的 Expires；限流按 429 / Retry-After 处理（esiFetch）。
 * 近 24 小时的全图击杀 ESI 不提供，要后端汇总接口才能做。
 */
import { ESI_BASE, TENANT } from '@/core/esi/constants';

/** 新版 ESI 的接口不带 /latest（`/sovereignty/systems` 等只在这个根下有） */
const ESI_ROOT = ESI_BASE.replace(/\/latest$/, '');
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
  /** 占领时间（ISO），联盟占领才有 */
  claimedSince?: string;
  capital?: boolean;
  /** 发展指数 0–5 */
  development?: { military: number; industrial: number; strategic: number };
  /** 主权枢纽的脆弱窗口（ISO）；没有表示枢纽正处于战役中 */
  vulnerability?: { start: string; end: string };
}

const FALLBACK_TTL_MS = 5 * 60_000;

const cached = <T>(path: string, parse: (body: never) => T, base = ESI_BASE) => {
  let value: Promise<T> | undefined;
  let expires = 0;
  return (): Promise<T> => {
    if (value && Date.now() < expires) return value;
    expires = Date.now() + FALLBACK_TTL_MS;
    value = esiFetch(`${base}${path}?datasource=${TENANT}`)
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

/** `/sovereignty/systems` 取代了已下线的 `/sovereignty/map`：多了发展指数和脆弱窗口。整表约 1.3 MB，缓存 5 分钟 */
export const loadSovereignty = cached(
  '/sovereignty/systems',
  (body: {
    solar_systems: {
      solar_system_id: number;
      claim: {
        faction?: { faction_id: number };
        alliance?: {
          alliance_id: number;
          corporation_id: number;
          claimed_since: string;
          is_capital_system: boolean;
          development: {
            military_level: number;
            industrial_level: number;
            strategic_level: number;
          };
          sovereignty_hub: { vulnerability_window?: { start: string; end: string } };
        };
      };
    }[];
  }) =>
    new Map<number, Sovereignty>(
      body.solar_systems.map(({ solar_system_id: id, claim }) => {
        const a = claim.alliance;
        if (a) {
          return [
            id,
            {
              allianceID: a.alliance_id,
              corporationID: a.corporation_id,
              claimedSince: a.claimed_since,
              capital: a.is_capital_system,
              development: {
                military: a.development.military_level,
                industrial: a.development.industrial_level,
                strategic: a.development.strategic_level,
              },
              vulnerability: a.sovereignty_hub.vulnerability_window,
            },
          ];
        }
        return [id, { factionID: claim.faction?.faction_id }];
      }),
    ),
  ESI_ROOT,
);

export type IncursionRole = 'staging' | 'infested';
export interface IncursionSystem {
  role: IncursionRole;
  state: string;
  influence: number;
  hasBoss: boolean;
  factionID: number;
}

export const loadIncursions = cached(
  '/incursions',
  (
    rows: {
      faction_id: number;
      has_boss: boolean;
      infested_solar_systems: number[];
      influence: number;
      staging_solar_system_id: number;
      state: string;
    }[],
  ) => {
    const map = new Map<number, IncursionSystem>();
    for (const r of rows) {
      const base = {
        state: r.state,
        influence: r.influence,
        hasBoss: r.has_boss,
        factionID: r.faction_id,
      };
      for (const id of r.infested_solar_systems) map.set(id, { ...base, role: 'infested' });
      map.set(r.staging_solar_system_id, { ...base, role: 'staging' });
    }
    return map;
  },
);

export interface FwSystem {
  owner: number;
  occupier: number;
  contested: string;
  points: number;
  threshold: number;
}

export const loadFactionWarfare = cached(
  '/fw/systems',
  (
    rows: {
      solar_system_id: number;
      owner_faction_id: number;
      occupier_faction_id: number;
      contested: string;
      victory_points: number;
      victory_points_threshold: number;
    }[],
  ) =>
    new Map<number, FwSystem>(
      rows.map((r) => [
        r.solar_system_id,
        {
          owner: r.owner_faction_id,
          occupier: r.occupier_faction_id,
          contested: r.contested,
          points: r.victory_points,
          threshold: r.victory_points_threshold,
        },
      ]),
    ),
);

export interface SovCampaign {
  type: string;
  start: string;
  defenderID?: number;
  defenderScore?: number;
  attackersScore?: number;
}

export const loadSovCampaigns = cached(
  '/sovereignty/campaigns',
  (
    rows: {
      solar_system_id: number;
      event_type: string;
      start_time: string;
      defender_id?: number;
      defender_score?: number;
      attackers_score?: number;
    }[],
  ) => {
    const map = new Map<number, SovCampaign[]>();
    for (const r of rows) {
      const list = map.get(r.solar_system_id) ?? [];
      list.push({
        type: r.event_type,
        start: r.start_time,
        defenderID: r.defender_id,
        defenderScore: r.defender_score,
        attackersScore: r.attackers_score,
      });
      map.set(r.solar_system_id, list);
    }
    return map;
  },
);

/** 全服物品均价（`/markets/prices`，公开，约 1 MB，缓存 1 小时）：给资产估值用，优先市场均价，没有再用调整价 */
export const loadMarketPrices = cached(
  '/markets/prices',
  (rows: { type_id: number; average_price?: number; adjusted_price?: number }[]) =>
    new Map<number, number>(
      rows.flatMap((r) => {
        const price = r.average_price || r.adjusted_price;
        return price ? [[r.type_id, price] as [number, number]] : [];
      }),
    ),
);
