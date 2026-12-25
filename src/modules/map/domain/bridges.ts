/**
 * 跳桥（安塞波跳跃桥接，Ansiblex）。ESI 和 SDE 都没有公开的列表，由用户自己填，或用角色权限搜索建筑名。
 * 是联盟内部信息：只存在这台浏览器里，不发给后端，也不写进地址栏。
 *
 * 规则来自 CCP：
 * - 建筑说明（type 35841）：两座配对，距离上限 5 光年（属性 867），一个星系最多一座；
 * - 24.01 更新说明（2026-09-22）：旗舰不能用，长须鲸、货舰和战略货舰可以；只有所属联盟的成员能用。
 *   https://www.eveonline.com/news/view/patch-notes-version-24-01
 * 每次使用消耗跳桥自己的电容；剩多少查不到，路线里没有计入。
 */
import { esiAuthedGet } from '@/core/esi/authed';
import { getStructureInfo } from '@/core/esi/industryFacilities';
import { SCOPE_SEARCH_STRUCTURES, SCOPE_STRUCTURES } from '@/core/esi/scopes';
import type { EsiGet } from '@/core/esi/types';
import type { GateGraph } from '@/core/sde/gateRoute';
import { lightYears } from '@/shared/route/jump';
import type { RouteLeg } from '@/shared/route/mixedRoute';
import type { RouteShip } from '@/shared/route/shipSpec';
import type { MapSystem } from '@/shared/route/types';

export const BRIDGE_TYPE = 35841;
export const BRIDGE_RANGE = 5;
/** 图上的颜色，和游戏里一致：能用的绿色，不能用的红色 */
export const BRIDGE_COLOR = { open: '#4ade80', closed: '#e0524a' };
export const BRIDGE_SCOPES = [SCOPE_SEARCH_STRUCTURES, SCOPE_STRUCTURES];

export type Link = readonly [a: number, b: number];
export interface Bridge {
  a: number;
  b: number;
  /** 自己能不能用 */
  access: boolean;
}
/** 画在图上的：全部、只画有权限的、不画 */
export const BRIDGE_LAYERS = ['all', 'access', 'none'] as const;
export type BridgeLayer = (typeof BRIDGE_LAYERS)[number];
export interface BridgeSettings {
  rows: Bridge[];
  show: BridgeLayer;
  /** 路线走有权限的 */
  use: boolean;
}

/** 两个方向是同一条 */
export const bridgeKey = (a: number, b: number): string => `${Math.min(a, b)}-${Math.max(a, b)}`;

// ---- 本机保存 ----
const KEY = 'map.bridges';
const isID = (value: unknown): value is number => Number.isInteger(value) && Number(value) > 0;

export function loadBridges(storage: Pick<Storage, 'getItem'> = localStorage): BridgeSettings {
  try {
    const saved = JSON.parse(storage.getItem(KEY) ?? '{}') as Partial<BridgeSettings>;
    const show: unknown = saved.show;
    const rows = Array.isArray(saved.rows) ? saved.rows : [];
    return {
      rows: rows
        .filter((row) => isID(row?.a) && isID(row.b) && row.a !== row.b)
        .map(({ a, b, access }) => ({ a, b, access: access !== false })),
      // 以前存的是画或不画
      show: BRIDGE_LAYERS.find((id) => id === show) ?? (show === false ? 'none' : 'all'),
      use: saved.use !== false,
    };
  } catch {
    return { rows: [], show: 'all', use: true };
  }
}
/** 存不进去时返回 false */
export function saveBridges(
  settings: BridgeSettings,
  storage: Pick<Storage, 'setItem'> = localStorage,
): boolean {
  try {
    storage.setItem(KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

// ---- 列表 ----
/** 加进列表；已经有的保持原样 */
export function mergeBridges(rows: readonly Bridge[], more: readonly Bridge[]) {
  const known = new Set(rows.map(({ a, b }) => bridgeKey(a, b)));
  const added = more.filter(({ a, b }) => {
    const key = bridgeKey(a, b);
    return !known.has(key) && known.add(key);
  });
  return { rows: [...rows, ...added], added: added.length, kept: more.length - added.length };
}

/** far：超过距离上限；twice：其中一个星系已经在另一条里，一个星系只能有一座 */
export function bridgeProblem(
  row: Bridge,
  rows: readonly Bridge[],
  systems: ReadonlyMap<number, MapSystem>,
): 'far' | 'twice' | undefined {
  const [a, b] = [systems.get(row.a), systems.get(row.b)];
  if (a && b && lightYears(a, b) > BRIDGE_RANGE) return 'far';
  const ends = [row.a, row.b];
  return rows.some((other) => other !== row && (ends.includes(other.a) || ends.includes(other.b)))
    ? 'twice'
    : undefined;
}

// ---- 粘贴和导出 ----
const ARROW = /\s*(?:»|«|→|↔|⇄|⇔|<?[-=]+>|[\t|,;])\s*/;
const NO_ACCESS = '[no access]';

export interface ParsedBridges {
  bridges: Bridge[];
  /** 认不出来的行 */
  bad: { line: number; text: string }[];
}

/**
 * 每行一条：`A » B`、`A --> B` 等，前后可以带建筑 ID 或建筑名里的其他文字；空行和 # 开头的行跳过。
 * idOf：按小写的名字查星系，各语言都要认。
 */
export function parseBridges(
  text: string,
  idOf: (name: string) => number | undefined,
  access = true,
): ParsedBridges {
  const bridges: Bridge[] = [];
  const bad: ParsedBridges['bad'] = [];
  // 星系名里可能有空格：左边从后往前、右边从前往后，取最长的能认出来的一段
  const find = (words: string[], last: boolean) => {
    for (let drop = 0; drop < words.length; drop++) {
      const part = last ? words.slice(drop) : words.slice(0, words.length - drop);
      const id = idOf(part.join(' ').toLowerCase());
      if (id) return id;
    }
    return undefined;
  };
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const [left = '', right = ''] = line.split(ARROW).filter(Boolean);
    const a = find(left.split(/\s+/), true);
    const b = find(right.split(/\s+/), false);
    if (!a || !b || a === b) bad.push({ line: index + 1, text: line });
    else bridges.push({ a, b, access: access && !line.toLowerCase().includes(NO_ACCESS) });
  });
  return { bridges, bad };
}

export const bridgesText = (rows: readonly Bridge[], nameOf: (id: number) => string): string =>
  rows
    .map(({ a, b, access }) => `${nameOf(a)} » ${nameOf(b)}${access ? '' : ` ${NO_ACCESS}`}`)
    .join('\n');

// ---- 路线 ----
const GROUPS_ALLOWED = new Set([
  513, // 货舰
  902, // 战略货舰
  883, // 长须鲸
]);
/** 没选船时当作能用 */
export const canUseBridges = (ship: Pick<RouteShip, 'groupID' | 'limits'> | undefined): boolean =>
  !ship?.limits.capitalSize || GROUPS_ALLOWED.has(ship.groupID);

/** 星门图加上跳桥：路线里跳桥和星门一样算一跳 */
export function withBridges(graph: GateGraph, links: readonly Link[]): GateGraph {
  if (!links.length) return graph;
  const out = new Map(graph);
  const add = (from: number, to: number) => {
    const next = out.get(from) ?? [];
    if (!next.includes(to)) out.set(from, [...next, to]);
  };
  for (const [a, b] of links) {
    add(a, b);
    add(b, a);
  }
  return out;
}

/** 过门段里不经过星门的相邻两站，就是跳桥 */
export const bridgesIn = (leg: RouteLeg, gates: GateGraph): Link[] =>
  leg.kind === 'gate'
    ? leg.systems
        .slice(1)
        .map((to, index): Link => [leg.systems[index]!, to])
        .filter(([from, to]) => !gates.get(from)?.includes(to))
    : [];

// ---- 用角色查找 ----
/**
 * 跳桥的名字是「所在星系 » 目的地 - 自定义名」。搜索只返回角色看得到的建筑，再逐个读类型和星系。
 * ESI 至少要 3 个字符，所以带上两边的空格。
 */
export async function findBridges(
  characterId: number,
  idOf: (name: string) => number | undefined,
): Promise<Bridge[]> {
  const { data } = await esiAuthedGet<EsiGet<'/characters/{character_id}/search'>>(
    `/characters/${characterId}/search/`,
    {
      characterId,
      scope: SCOPE_SEARCH_STRUCTURES,
      params: { categories: 'structure', search: ' » ' },
    },
  );
  const found = await Promise.all(
    (data.structure ?? []).map((id) => getStructureInfo(characterId, id)),
  );
  return found.flatMap((info) => {
    if (info?.typeId !== BRIDGE_TYPE) return [];
    const [bridge] = parseBridges(info.name, idOf).bridges;
    return bridge && info.systemId ? [{ ...bridge, a: info.systemId }] : [];
  });
}
