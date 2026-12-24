/**
 * 堵门：后端从近 24 小时的击杀里找出在同一道星门上反复击杀过路人的同一伙人（`/v1/kills/camps`），
 * 停手很久再来的算另一次。这里再按最近一次击杀的时间筛选要看的范围。
 * 没有列出的星门不代表安全。
 */
import { backendBase, backendUrl } from '@/core/backend';
import { gateKey, NOTHING_TO_AVOID, type RouteAvoid } from '@/shared/route/routeAvoid';

export interface GateCamp {
  /** 星门所在的星系 */
  systemId: number;
  gateId: number;
  /** 星门通往的星系 */
  destinationId: number;
  kills: number;
  /** 互相独立的击杀次数 */
  incidents: number;
  victims: number;
  attackers: number;
  /** 用立体炸弹的击杀数；后端暂时查不到武器资料时没有 */
  smartbombKills?: number;
  /** 攻击者里有拦截舰或重型拦截巡洋舰的击杀数 */
  interdictorKills?: number;
  /** 秒级时间戳 */
  firstAt: number;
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

export type CampKind = 'normal' | 'smartbomb';
export const CAMP_KINDS: CampKind[] = ['normal', 'smartbomb'];
export const CAMP_COLOR: Record<CampKind, string> = { normal: '#ff5a5f', smartbomb: '#e06bff' };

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

/** 一处可以两种都是：有人用立体炸弹，也有人用普通武器 */
export function campKinds(camp: GateCamp): CampKind[] {
  const bombs = camp.smartbombKills ?? 0;
  const smartbomb = bombs >= 2 || bombs * 2 > camp.kills;
  const normal = !smartbomb || camp.kills - bombs >= 2;
  return [...(smartbomb ? (['smartbomb'] as const) : []), ...(normal ? (['normal'] as const) : [])];
}

/** 最近一次击杀在所选范围内的；`now` 是秒 */
export const campsWithin = (
  camps: readonly GateCamp[],
  now: number,
  range: CampRange,
): GateCamp[] => camps.filter((camp) => now - camp.lastAt <= range * 3600);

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
      .filter((camp) => campKinds(camp).some((kind) => kinds.has(kind)))
      .map((camp) => gateKey(camp.systemId, camp.destinationId)),
  );
  return gates.size ? { systems: new Set(), gates } : NOTHING_TO_AVOID;
}

/** 每道门只留最近的一次，`earlier` 是范围内更早的次数；列表要新的在前 */
export function latestPerGate(camps: readonly GateCamp[]): { camp: GateCamp; earlier: number }[] {
  const byGate = new Map<number, { camp: GateCamp; earlier: number }>();
  for (const camp of camps) {
    const row = byGate.get(camp.gateId);
    if (row) row.earlier += 1;
    else byGate.set(camp.gateId, { camp, earlier: 0 });
  }
  return [...byGate.values()];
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

const KEY = 'map.camps';

export interface CampSettings {
  /** 在图上显示 */
  layer: boolean;
  /** 图上和列表看多久以内的 */
  range: CampRange;
  /** 路线避开哪几种 */
  avoid: CampKind[];
  /** 路线避开多久以内的；空 = 和图上相同 */
  avoidRange: CampRange | null;
}

const rangeOf = (value: unknown) => CAMP_RANGES.find((range) => range === value);

export const loadCampSettings = (
  storage: Pick<Storage, 'getItem'> = localStorage,
): CampSettings => {
  try {
    const value = JSON.parse(storage.getItem(KEY) ?? '{}') as Partial<CampSettings> | null;
    return {
      layer: value?.layer !== false,
      range: rangeOf(value?.range) ?? 1,
      avoidRange: rangeOf(value?.avoidRange) ?? null,
      avoid: CAMP_KINDS.filter((kind) => Array.isArray(value?.avoid) && value.avoid.includes(kind)),
    };
  } catch {
    return { layer: true, range: 1, avoid: [], avoidRange: null };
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
