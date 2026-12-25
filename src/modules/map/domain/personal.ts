/** 按角色的声望、技能、货物和军团资产算星图上的数，不碰网络；读数据的部分在 holdingsLoad.ts */
import { FIRST_UNKNOWN_SPACE_ID, lightYears } from '@/shared/route/jump';
import { displaySecurity } from '@/shared/route/security';
import type { MapSystem } from '@/shared/route/types';
import type { AssetLike } from './holdings';

/** public/sde/map-character.json，由 scripts/mapCharacter.mjs 生成 */
export interface CharacterIndex {
  agents: number[][];
  corporations: [corporationID: number, factionID: number][];
  contraband: [typeID: number, factionID: number, confiscate: number, attack: number][];
}

// ---------- 行星扫描范围 ----------
export const REMOTE_SENSING = 13279;
/** 遥测感应技术 0–5 级能扫描的光年数（SDE 技能说明）；没有技能时只能扫描所在星系 */
const SCAN_LY = [0, 1, 3, 5, 7, 9];

/** 虫洞没有星图上的距离，只算自己 */
export function scanRange(
  systems: ReadonlyMap<number, MapSystem>,
  here: number,
  level: number,
): Map<number, number> {
  const origin = systems.get(here);
  const out = new Map([[here, 1]]);
  if (!origin || here >= FIRST_UNKNOWN_SPACE_ID) return out;
  for (const system of systems.values())
    if (system.id < FIRST_UNKNOWN_SPACE_ID && lightYears(origin, system) <= SCAN_LY[level]!)
      out.set(system.id, 1);
  return out;
}

// ---------- 货物违禁 ----------
/** 舰船里（含其中的容器）装着的物品种类 */
export function cargoTypes(
  rows: readonly (AssetLike & { type_id: number })[],
  shipItemID: number,
): Set<number> {
  const inside = new Set([shipItemID]);
  const types = new Set<number>();
  // 父项可能排在后面，每多一层嵌套再扫一遍
  for (let found = true; found;) {
    found = false;
    for (const row of rows) {
      if (inside.has(row.item_id) || !inside.has(row.location_id)) continue;
      inside.add(row.item_id);
      types.add(row.type_id);
      found = true;
    }
  }
  return types;
}

/** 星系 → 会被海关没收的物品种类数 */
export function illegalCargo(
  systems: ReadonlyMap<number, MapSystem>,
  cargo: ReadonlySet<number>,
  contraband: CharacterIndex['contraband'],
): Map<number, number> {
  const rules = contraband.filter(([type]) => cargo.has(type));
  const out = new Map<number, number>();
  if (!rules.length) return out;
  for (const system of systems.values()) {
    const security = displaySecurity(system.security);
    const count = rules.filter(
      ([, faction, confiscate]) => faction === system.factionID && security >= confiscate,
    ).length;
    if (count) out.set(system.id, count);
  }
  return out;
}

// ---------- 声望 ----------
export interface Contact {
  contact_id: number;
  standing: number;
}
const byID = (rows: readonly Contact[]) => new Map(rows.map((r) => [r.contact_id, r.standing]));

export interface SystemHolder {
  factionID: number;
  corporationID?: number;
  allianceID?: number;
}

/**
 * 对占有者的声望。玩家占领的看联系人：个人的优先，其次军团、联盟的；自己的军团或联盟算 10。
 * NPC 势力看角色声望，不含技能加成。没有记录是 0。
 */
export function standingTo(
  self: { corporationID?: number; allianceID?: number },
  /** 依次是个人、军团、联盟的联系人 */
  contacts: readonly (readonly Contact[])[],
  factions: ReadonlyMap<number, number>,
): (holder: SystemHolder) => number | undefined {
  const lists = contacts.map(byID);
  return ({ factionID, corporationID, allianceID }) => {
    if (!allianceID) return factionID ? (factions.get(factionID) ?? 0) : undefined;
    if (allianceID === self.allianceID || corporationID === self.corporationID) return 10;
    for (const list of lists) {
      const found = list.get(corporationID ?? 0) ?? list.get(allianceID);
      if (found !== undefined) return found;
    }
    return 0;
  };
}

/** 五档，从好到坏：[下限（不含），颜色, 图例] */
export const STANDING_BANDS: readonly [number, string, string][] = [
  [5, '#2f6bff', '> 5'],
  [0, '#6fb1ff', '0 – 5'],
  [-0.001, '#9aa0ab', '0'],
  [-5.001, '#ff9f43', '-5 – 0'],
  [-Infinity, '#ff3b3b', '< -5'],
];
export const standingColor = (standing: number): string =>
  STANDING_BANDS.find(([above]) => standing > above)![1];

// ---------- 代理人 ----------
export const SOCIAL_SKILLS = { diplomacy: 3357, connections: 3359, criminal: 3361 } as const;
/** 用犯罪关系研究而不是关系学的势力：古斯塔斯、天使、血袭者、萨沙、天蛇 */
const CRIMINAL_FACTIONS = new Set([500010, 500011, 500012, 500019, 500020]);
/** 1–5 级代理人要求的声望，代理人、军团、势力有一个达到即可；1 级没有要求 */
const AGENT_STANDING = [-Infinity, -Infinity, 1, 3, 5, 7];
/** 三者有一个不高于它，就只能找 1 级代理人；代理人本身不高于它则都不行 */
const HOSTILE = -2;

/** 星系 → 现在能接任务的普通代理人数 */
export function availableAgents(
  { agents, corporations }: CharacterIndex,
  standings: ReadonlyMap<number, number>,
  skill: (typeID: number) => number,
): Map<number, number> {
  const factionOf = new Map(corporations);
  const out = new Map<number, number>();
  for (const [system, corporation, level, ...ids] of agents) {
    const faction = factionOf.get(corporation!) ?? 0;
    const friendly = CRIMINAL_FACTIONS.has(faction)
      ? SOCIAL_SKILLS.criminal
      : SOCIAL_SKILLS.connections;
    const effective = (id: number) => {
      const base = standings.get(id) ?? 0;
      if (!base) return 0;
      return base + (10 - base) * 0.04 * skill(base > 0 ? friendly : SOCIAL_SKILLS.diplomacy);
    };
    const shared = [effective(corporation!), effective(faction)];
    const count = ids.filter((id) => {
      const own = effective(id);
      if (level === 1) return own > HOSTILE;
      const all = [own, ...shared];
      return Math.min(...all) > HOSTILE && Math.max(...all) >= AGENT_STANDING[level!]!;
    }).length;
    if (count) out.set(system!, (out.get(system!) ?? 0) + count);
  }
  return out;
}

// ---------- 军团资产 ----------
export const CORPORATION_ASSETS = [
  'offices',
  'impounded',
  'property',
  'deliveries',
  'wraps',
] as const;
export type CorporationAsset = (typeof CORPORATION_ASSETS)[number];

/** 按游戏里军团资产的分类挑出条目；`property` 是直接放在太空中的 */
export const corporationAsset: Record<CorporationAsset, (row: AssetLike) => boolean> = {
  offices: (row) => row.location_flag === 'OfficeFolder',
  impounded: (row) => row.location_flag === 'Impounded',
  property: (row) => row.location_type === 'solar_system' && row.location_flag !== 'AssetSafety',
  deliveries: (row) => row.location_flag === 'CorpDeliveries',
  wraps: (row) => row.location_flag === 'AssetSafety',
};
