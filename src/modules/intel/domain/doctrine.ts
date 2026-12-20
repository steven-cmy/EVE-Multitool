import type { BattleKillmail } from '@/core/capabilities/kills/types';
import type { Field } from './stats';

/**
 * 爱用建制：把该实体的“舰队击杀”按星系和时间合成一次次出勤，再按船型组成聚类。
 * 全部是纯函数，结果只是推测。
 */

/** 同一星系里相邻两封击杀不超过这么久算同一次出勤 */
export const SORTIE_GAP_MS = 3_600_000;
/** 聚类只看最近这么多次出勤（两两比较，量再大页面会卡） */
export const MAX_SORTIES = 2000;
/** 一种组成至少出现这么多次才算建制 */
export const MIN_SORTIES = 2;

const CAPSULE_GROUP = 29;

export type ShipRole =
  'logi' | 'ewar' | 'recon' | 'tackle' | 'interdiction' | 'command' | 'bomber' | 'capital' | 'line';

/** SDE 舰船分组 → 用途；没列的都算主战 */
const ROLE_GROUPS: Record<number, ShipRole> = {
  832: 'logi',
  1527: 'logi',
  1538: 'logi',
  893: 'ewar',
  833: 'recon',
  906: 'recon',
  831: 'tackle',
  541: 'interdiction',
  894: 'interdiction',
  540: 'command',
  1534: 'command',
  834: 'bomber',
  30: 'capital',
  485: 'capital',
  547: 'capital',
  659: 'capital',
  4594: 'capital',
};

export type GroupOf = (typeID: number) => number | undefined;

export const roleOf = (groupID: number | undefined): ShipRole =>
  (groupID !== undefined && ROLE_GROUPS[groupID]) || 'line';

export interface Sortie {
  systemID: number;
  start: number;
  end: number;
  /** 船型 → 人数 */
  ships: Map<number, number>;
  pilots: number;
  /** 这次出勤里本方出手人数最多的那封 */
  killmailID: number;
}

const pilotsOf = (kill: BattleKillmail, id: number, field: Field) =>
  new Set(kill.attackers.flatMap((a) => (a[field] === id && a.characterID ? [a.characterID] : [])))
    .size;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

/** 舰队击杀：本方出手人数不低于本方所有击杀出手人数的中位数 */
export function fleetKills(kills: BattleKillmail[], id: number, field: Field): BattleKillmail[] {
  const counted = kills
    .map((kill) => ({ kill, pilots: pilotsOf(kill, id, field) }))
    .filter((entry) => entry.pilots > 0);
  if (!counted.length) return [];
  const threshold = median(counted.map((entry) => entry.pilots));
  return counted.filter((entry) => entry.pilots >= threshold).map((entry) => entry.kill);
}

export function sorties(
  kills: BattleKillmail[],
  id: number,
  field: Field,
  groupOf: GroupOf,
): Sortie[] {
  const bySystem = new Map<number, BattleKillmail[]>();
  for (const kill of fleetKills(kills, id, field)) {
    const list = bySystem.get(kill.solarSystemID) ?? [];
    list.push(kill);
    bySystem.set(kill.solarSystemID, list);
  }
  const found: Sortie[] = [];
  const close = (group: BattleKillmail[]) => {
    // 一个人在一次出勤里换过船时，取用得最多的那条
    const flown = new Map<number, Map<number, number>>();
    for (const kill of group) {
      for (const a of kill.attackers) {
        if (a[field] !== id || !a.characterID || !a.shipTypeID) continue;
        if (groupOf(a.shipTypeID) === CAPSULE_GROUP) continue;
        const ships = flown.get(a.characterID) ?? new Map<number, number>();
        ships.set(a.shipTypeID, (ships.get(a.shipTypeID) ?? 0) + 1);
        flown.set(a.characterID, ships);
      }
    }
    if (!flown.size) return;
    const ships = new Map<number, number>();
    for (const used of flown.values()) {
      const [ship] = [...used].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]!;
      ships.set(ship, (ships.get(ship) ?? 0) + 1);
    }
    const biggest = [...group].sort((a, b) => pilotsOf(b, id, field) - pilotsOf(a, id, field))[0]!;
    found.push({
      systemID: biggest.solarSystemID,
      start: Date.parse(group[0]!.time),
      end: Date.parse(group[group.length - 1]!.time),
      ships,
      pilots: flown.size,
      killmailID: biggest.killmailID,
    });
  };
  for (const list of bySystem.values()) {
    list.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
    let group: BattleKillmail[] = [];
    for (const kill of list) {
      const last = group[group.length - 1];
      if (last && Date.parse(kill.time) - Date.parse(last.time) > SORTIE_GAP_MS) {
        close(group);
        group = [];
      }
      group.push(kill);
    }
    close(group);
  }
  return found.sort((a, b) => b.end - a.end);
}

export function cosine(a: Map<number, number>, b: Map<number, number>): number {
  let dot = 0;
  for (const [key, value] of a) dot += value * (b.get(key) ?? 0);
  if (!dot) return 0;
  const norm = (v: Map<number, number>) => Math.hypot(...v.values());
  return Math.min(1, dot / (norm(a) * norm(b)));
}

/** 升序曲线离首尾连线最远的那个值（拐点） */
export function kneeValue(sorted: ArrayLike<number>): number {
  const size = sorted.length;
  if (!size) return 1;
  const first = sorted[0]!;
  const rise = sorted[size - 1]! - first;
  let best = 0;
  let value = first;
  for (let i = 0; i < size; i++) {
    const distance = Math.abs(sorted[i]! - first - (rise * i) / Math.max(1, size - 1));
    if (distance > best + 1e-12) {
      best = distance;
      value = sorted[i]!;
    }
  }
  return value;
}

export interface Clustering {
  threshold: number;
  groups: number[][];
}

/**
 * 平均链接层次聚类（最近邻链，O(n²)）。阈值取非零两两相似度分布的拐点：
 * 完全没有共同船型的对子本来就不会合并，不参与定阈值。
 */
export function cluster(vectors: Map<number, number>[]): Clustering {
  const n = vectors.length;
  const sim = new Float64Array(n * n);
  const nonzero: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const value = cosine(vectors[i]!, vectors[j]!);
      sim[i * n + j] = value;
      sim[j * n + i] = value;
      if (value > 0) nonzero.push(value);
    }
  }
  const threshold = kneeValue(Float64Array.from(nonzero).sort());

  const parent = Array.from({ length: n }, (_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
  const size = Array<number>(n).fill(1);
  const active = new Set(parent);
  const chain: number[] = [];
  while (active.size > 1) {
    if (!chain.length) chain.push(active.values().next().value!);
    const top = chain[chain.length - 1]!;
    const previous = chain[chain.length - 2];
    let nearest = previous ?? -1;
    let value = previous === undefined ? -1 : sim[top * n + previous]!;
    for (const other of active) {
      if (other !== top && sim[top * n + other]! > value) {
        nearest = other;
        value = sim[top * n + other]!;
      }
    }
    if (nearest !== previous) {
      chain.push(nearest);
      continue;
    }
    chain.length -= 2;
    if (value > 0 && value >= threshold - 1e-12) parent[root(nearest)] = root(top);
    const total = size[top]! + size[nearest]!;
    for (const other of active) {
      const merged =
        (sim[top * n + other]! * size[top]! + sim[nearest * n + other]! * size[nearest]!) / total;
      sim[top * n + other] = merged;
      sim[other * n + top] = merged;
    }
    size[top] = total;
    active.delete(nearest);
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const key = root(i);
    const list = groups.get(key) ?? [];
    list.push(i);
    groups.set(key, list);
  }
  return { threshold, groups: [...groups.values()] };
}

/** 出勤前后这么久以内、同一星系的损失，算这次出勤里丢的 */
const LOSS_SLACK_MS = 3_600_000;

/** 这个建制的出勤里丢掉的某种船 */
export function doctrineLosses(
  kills: BattleKillmail[],
  id: number,
  field: Field,
  ship: number,
  members: Doctrine['members'],
): BattleKillmail[] {
  return kills.filter((kill) => {
    if (kill.victim[field] !== id || kill.victim.shipTypeID !== ship) return false;
    const time = Date.parse(kill.time);
    return members.some(
      (sortie) =>
        sortie.systemID === kill.solarSystemID &&
        time >= sortie.start - LOSS_SLACK_MS &&
        time <= sortie.end + LOSS_SLACK_MS,
    );
  });
}

export interface DoctrineShip {
  typeID: number;
  role: ShipRole;
  /** 每次出勤平均几条 */
  average: number;
}

export interface Doctrine {
  main: DoctrineShip[];
  support: DoctrineShip[];
  pilots: number;
  times: number;
  /** 总人次 = 出勤次数 × 平均人数 */
  attendance: number;
  lastAt: number;
  /** 代表战斗：组成最接近本类平均的那次 */
  killmailID: number;
  /** 归到这个建制的各次出勤 */
  members: Pick<Sortie, 'systemID' | 'start' | 'end'>[];
}

export interface Doctrines {
  list: Doctrine[];
  sorties: number;
  threshold: number;
}

const SUPPORT_ROLES = new Set<ShipRole>(['logi', 'ewar', 'recon', 'tackle', 'interdiction']);
const SUPPORT_SHIPS = 6;

export function doctrines(all: Sortie[], groupOf: GroupOf, limit = 3): Doctrines {
  const recent = all.slice(0, MAX_SORTIES);
  const { threshold, groups } = cluster(recent.map((sortie) => sortie.ships));
  const list = groups
    .filter((group) => group.length >= MIN_SORTIES)
    .map((group) => {
      const members = group.map((index) => recent[index]!);
      const total = new Map<number, number>();
      for (const member of members) {
        for (const [ship, count] of member.ships) total.set(ship, (total.get(ship) ?? 0) + count);
      }
      const ships = [...total]
        .map(([typeID, count]) => ({
          typeID,
          role: roleOf(groupOf(typeID)),
          average: count / members.length,
        }))
        .sort((a, b) => b.average - a.average || a.typeID - b.typeID);
      // 辅助用途的船不算主力（全是辅助船时除外）；第二种主力要平均每次至少一条
      const hulls = ships.filter((ship) => !SUPPORT_ROLES.has(ship.role));
      const [first, second] = hulls.length ? hulls : ships;
      const main = [first!, ...(second && second.average >= 1 ? [second] : [])];
      const example = [...members].sort(
        (a, b) => cosine(b.ships, total) - cosine(a.ships, total) || b.pilots - a.pilots,
      )[0]!;
      return {
        main,
        support: ships.filter((ship) => !main.includes(ship)).slice(0, SUPPORT_SHIPS),
        pilots: members.reduce((sum, m) => sum + m.pilots, 0) / members.length,
        times: members.length,
        attendance: members.reduce((sum, m) => sum + m.pilots, 0),
        lastAt: Math.max(...members.map((m) => m.end)),
        killmailID: example.killmailID,
        members: members.map(({ systemID, start, end }) => ({ systemID, start, end })),
      };
    })
    .sort((a, b) => b.attendance - a.attendance || b.times - a.times)
    .slice(0, limit);
  return { list, sorties: recent.length, threshold };
}
