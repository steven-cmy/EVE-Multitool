/**
 * 全宇宙的近期数据（ESI 公开接口，免登录）：近 1 小时击杀和跳跃、主权归属。
 * 缓存到响应的 Expires；限流按 429 / Retry-After 处理（esiFetch）。
 * 近 24 小时的全图击杀 ESI 不提供，要后端汇总接口才能做。
 */
import { ESI_BASE, ESI_ROOT, TENANT } from '@/core/esi/constants';
import { esiFetch } from '@/core/esi/rateLimit';
import type { EsiGet, GetPath } from '@/core/esi/types';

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

const cached = <P extends GetPath, T>(
  path: P,
  parse: (body: EsiGet<P>) => T,
  base: string = ESI_BASE,
) => {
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
        return parse((await response.json()) as EsiGet<P>);
      })
      .catch((error) => {
        value = undefined;
        throw error;
      });
    return value;
  };
};

export const loadSystemKills = cached(
  '/universe/system_kills',
  (rows) =>
    new Map<number, SystemKills>(
      rows.map((r) => [r.system_id, { ships: r.ship_kills, pods: r.pod_kills, npc: r.npc_kills }]),
    ),
);

export const loadSystemJumps = cached(
  '/universe/system_jumps',
  (rows) => new Map<number, number>(rows.map((r) => [r.system_id, r.ship_jumps])),
);

/** `/sovereignty/systems` 取代了已下线的 `/sovereignty/map`：多了发展指数和脆弱窗口。整表约 1.3 MB，缓存 5 分钟 */
export const loadSovereignty = cached(
  '/sovereignty/systems',
  (body) =>
    new Map<number, Sovereignty>(
      body.solar_systems.map(({ solar_system_id: id, claim }) => {
        const a = 'alliance' in claim ? claim.alliance : undefined;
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
        return [id, { factionID: 'faction' in claim ? claim.faction?.faction_id : undefined }];
      }),
    ),
  ESI_ROOT,
);

export interface Skyhook {
  planetID: number;
  start: string;
  end: string;
}
/** 现在或即将可以劫掠的天钩（公开数据） */
export const loadSkyhooks = cached(
  '/skyhooks/raidable',
  ({ skyhooks }) => {
    const map = new Map<number, Skyhook[]>();
    for (const { solar_system_id: id, planet_id: planetID, theft_vulnerability } of skyhooks)
      map.set(id, [...(map.get(id) ?? []), { planetID, ...theft_vulnerability }]);
    for (const rows of map.values()) rows.sort((a, b) => a.start.localeCompare(b.start));
    return map;
  },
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

export const loadIncursions = cached('/incursions', (rows) => {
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
});

export interface FwSystem {
  owner: number;
  occupier: number;
  contested: string;
  points: number;
  threshold: number;
}

export const loadFactionWarfare = cached(
  '/fw/systems',
  (rows) =>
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

export const loadSovCampaigns = cached('/sovereignty/campaigns', (rows) => {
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
});

/** 全服物品均价（`/markets/prices`，公开，约 1 MB，缓存 1 小时）：给资产估值用，优先市场均价，没有再用调整价 */
export const loadMarketPrices = cached(
  '/markets/prices',
  (rows) =>
    new Map<number, number>(
      rows.flatMap((r) => {
        const price = r.average_price || r.adjusted_price;
        return price ? [[r.type_id, price] as [number, number]] : [];
      }),
    ),
);
