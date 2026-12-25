/**
 * 堵门：后端给近 24 小时有玩家被杀的每道星门一个热度（`/v1/kills/camps`），大型舰队战单独列出。
 * 这里再按最近一次击杀的时间和热度筛选。没有列出的星门不代表安全。
 */
import { backendBase, backendUrl } from '@/core/backend';
import { gateKey, NOTHING_TO_AVOID, type RouteAvoid } from '@/shared/route/routeAvoid';

export interface GateCamp {
  /** 星门所在的星系 */
  systemId: number;
  gateId: number;
  /** 星门通往的星系 */
  destinationId: number;
  /** 普通和立体炸弹可以同时有；舰队战单独一条 */
  kinds: CampKind[];
  heat: CampHeat;
  /** 近 24 小时的击杀次数，同一个人的船和太空舱算一次 */
  kills: number;
  /** 最近一段时间里的攻击者人数，大概数 */
  attackers: number;
  /** 他们的主要船型（SDE 分组），人多的在前 */
  ships: { groupId: number; pilots: number }[];
  /** 这伙人里有人近两周常在这道门击杀 */
  regulars: boolean;
  /** 这道门近两周常被蹲；只作参考，不影响热度 */
  often: boolean;
  /** 最近的击杀里有锚定的拦截泡泡 */
  anchoredBubble: boolean;
  /** 攻击者里有能放拦截泡泡的船 */
  bubbleShips: boolean;
  /** 秒级时间戳 */
  lastAt: number;
  /** 新的在前 */
  killIds: number[];
}

export interface GateCamps {
  generatedAt: number;
  windowSeconds: number;
  /** 从这个时间起的击杀是完整的 */
  coveredFrom: number;
  caughtUpAt: number;
  camps: GateCamp[];
}

export type CampKind = 'normal' | 'smartbomb' | 'fleet';
export const CAMP_KINDS: CampKind[] = ['normal', 'smartbomb', 'fleet'];
export const CAMP_COLOR: Record<CampKind, string> = {
  normal: '#ff5a5f',
  smartbomb: '#e06bff',
  fleet: '#f4f7ff',
};

/** 热度，热的在前。表示现在有没有人在蹲，按之后一小时内又有击杀的比例分档，见 server/crates/mod-kills/src/camps.rs */
export type CampHeat = 'high' | 'medium' | 'low' | 'faint';
export const CAMP_HEATS: CampHeat[] = ['high', 'medium', 'low', 'faint'];
export const atLeast = (heat: CampHeat, least: CampHeat): boolean =>
  CAMP_HEATS.indexOf(heat) <= CAMP_HEATS.indexOf(least);

/** 可选的时间范围，小时 */
export type CampRange = 1 | 3 | 6 | 24;
export const CAMP_RANGES: CampRange[] = [1, 3, 6, 24];

/** 后端的击杀数据落后这么多秒，就要提示用户 */
const BEHIND_SECONDS = 15 * 60;

export async function loadGateCamps(fetchImpl: typeof fetch = fetch): Promise<GateCamps> {
  if (!backendBase()) throw new Error('no backend');
  const response = await fetchImpl(backendUrl('/v1/kills/camps'));
  if (!response.ok) throw new Error(`backend ${response.status}`);
  return (await response.json()) as GateCamps;
}

/** 最近一次击杀在所选范围内、热度也够的；`now` 是秒 */
export const campsWithin = (
  camps: readonly GateCamp[],
  now: number,
  range: CampRange,
  least: CampHeat = 'faint',
): GateCamp[] =>
  camps.filter((camp) => now - camp.lastAt <= range * 3600 && atLeast(camp.heat, least));

/** 数据截止到什么时候：后端算的时间，和它收到击杀的时间，取较早的；后端还没追上时没有 */
export const campsAsOf = (data: GateCamps): number | undefined =>
  data.caughtUpAt ? Math.min(data.generatedAt, data.caughtUpAt) : undefined;

export const campsBehind = (data: GateCamps, now: number): boolean =>
  now - (campsAsOf(data) ?? 0) > BEHIND_SECONDS;

/** 后端的完整数据没有覆盖到所选范围的起点时，返回从什么时候起才完整 */
export const campsPartialSince = (
  data: GateCamps,
  now: number,
  range: CampRange,
): number | undefined =>
  data.coveredFrom - (now - range * 3600) > 60 && data.coveredFrom > data.generatedAt - range * 3600
    ? data.coveredFrom
    : undefined;

/** 选了要避开的种类时，这些星门两个方向都不走 */
export function campAvoid(camps: readonly GateCamp[], kinds: ReadonlySet<CampKind>): RouteAvoid {
  const gates = new Set(
    camps
      .filter((camp) => camp.kinds.some((kind) => kinds.has(kind)))
      .map((camp) => gateKey(camp.systemId, camp.destinationId)),
  );
  return gates.size ? { systems: new Set(), gates } : NOTHING_TO_AVOID;
}

export const sameGates = (a: RouteAvoid, b: RouteAvoid): boolean =>
  a.gates.size === b.gates.size && [...a.gates].every((key) => b.gates.has(key));

/** 依次过门的一串星系会经过哪几处堵门，按先后 */
export function campsOnPath(camps: readonly GateCamp[], systems: readonly number[]): GateCamp[] {
  const found = new Set<GateCamp>();
  for (let i = 1; i < systems.length; i++) {
    const [a, b] = [systems[i - 1]!, systems[i]!];
    for (const camp of camps) {
      if (
        (camp.systemId === a && camp.destinationId === b) ||
        (camp.systemId === b && camp.destinationId === a)
      )
        found.add(camp);
    }
  }
  return [...found];
}

/** 一段过门的路：避开堵门以后实际走的，和不避开时的 */
export interface GatePair {
  systems: readonly number[];
  /** 不避开堵门时的路线；本来就走不通时没有 */
  plain?: readonly number[];
}

/** 避开堵门的代价：多走几跳；`blocked` 是只因为避开堵门才走不通 */
export function campDetour(legs: readonly GatePair[]): { extra: number; blocked: boolean } {
  let extra = 0;
  let blocked = false;
  for (const { systems, plain } of legs) {
    if (!plain?.length) continue;
    if (systems.length) extra += systems.length - plain.length;
    else blocked = true;
  }
  return { extra, blocked };
}

// ---- 本机记住的选择 ----

// 改过默认值，换了键名
const KEY = 'map.gateCamps';

export interface CampSettings {
  /** 在图上显示 */
  layer: boolean;
  /** 图上和列表看多久以内的 */
  range: CampRange;
  /** 图上和列表从哪一档热度看起 */
  heat: CampHeat;
  /** 路线避开哪几种 */
  avoid: CampKind[];
  /** 路线避开多久以内的；空 = 和图上相同 */
  avoidRange: CampRange | null;
  /** 路线从哪一档热度开始避开 */
  avoidHeat: CampHeat;
}

/**
 * 图上默认不按热度筛选：时间范围内有过击杀的星门都标出，热度低的颜色淡。
 * 默认从“中”开始避开：在真实击杀上试算，能避开约 78% 的同一伙人接着杀的情况，平均多走约 1.4 跳。
 * 只避开“高”是约 66%、0.9 跳（贸易枢纽之间 1.2 跳）；从“低”开始是约 87%、2.1 跳，偶尔走不通。
 */
const DEFAULTS: CampSettings = {
  layer: true,
  range: 1,
  heat: 'faint',
  avoid: [],
  avoidRange: null,
  avoidHeat: 'medium',
};

const heatOf = (value: unknown) => CAMP_HEATS.find((heat) => heat === value);
const rangeOf = (value: unknown) => CAMP_RANGES.find((range) => range === value);

export const loadCampSettings = (
  storage: Pick<Storage, 'getItem'> = localStorage,
): CampSettings => {
  try {
    const value = JSON.parse(storage.getItem(KEY) ?? '{}') as Partial<CampSettings> | null;
    return {
      layer: value?.layer !== false,
      range: rangeOf(value?.range) ?? DEFAULTS.range,
      heat: heatOf(value?.heat) ?? DEFAULTS.heat,
      avoidHeat: heatOf(value?.avoidHeat) ?? DEFAULTS.avoidHeat,
      avoidRange: rangeOf(value?.avoidRange) ?? null,
      avoid: CAMP_KINDS.filter((kind) => Array.isArray(value?.avoid) && value.avoid.includes(kind)),
    };
  } catch {
    return { ...DEFAULTS };
  }
};

export const saveCampSettings = (
  settings: CampSettings,
  storage: Pick<Storage, 'setItem'> = localStorage,
): void => {
  try {
    storage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // 存储已满或被禁用：本次会话里仍然有效
  }
};
