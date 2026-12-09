import type { BattleKill } from './types';

/**
 * 遭遇（Engagement）聚类：同星系、时间接近、位置在同一个 grid 附近的击杀。
 * 不跨星门/虫洞，也不把星系内相距很远的地点并在一起。
 *
 * 位置用 ESI 受害者坐标（米）。一个 grid 的范围是数万公里以上，所以距离阈值取 10 万 km，
 * 偏大一点好过把同一个战场拆开；真实战斗拿到后再按位置分布调参。
 */

export interface EngagementOptions {
  /** 间隔不超过它就连边（位置也要近） */
  maxGapMs: number;
  /** 间隔在 maxGapMs 与它之间时，还要有共同参战者才连边 */
  softGapMs: number;
  /** 两封击杀的位置距离上限，米 */
  maxDistanceMeters: number;
  /** 少于这个数量的聚类不算遭遇 */
  minKills: number;
}

export const DEFAULT_ENGAGEMENT_OPTIONS: EngagementOptions = {
  maxGapMs: 5 * 60_000,
  softGapMs: 10 * 60_000,
  maxDistanceMeters: 100_000_000,
  minKills: 2,
};

export interface Engagement {
  /** 第一封击杀的 ID */
  id: number;
  solarSystemID: number;
  startedAt: string;
  endedAt: string;
  /** 按时间从早到晚 */
  kills: BattleKill[];
}

export interface EngagementResult {
  engagements: Engagement[];
  /** 没凑够 minKills 的击杀（孤立击杀） */
  isolated: BattleKill[];
}

/** 参与者标识：角色 ID，用来判断两封击杀是不是同一批人 */
const participants = (kill: BattleKill): Set<number> => {
  const ids = new Set<number>();
  if (kill.victim.characterID) {
    ids.add(kill.victim.characterID);
  }
  for (const attacker of kill.attackers) {
    if (attacker.characterID) {
      ids.add(attacker.characterID);
    }
  }
  return ids;
};

const overlaps = (a: Set<number>, b: Set<number>): boolean => {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const id of small) {
    if (large.has(id)) {
      return true;
    }
  }
  return false;
};

const distance = (a: NonNullable<BattleKill['position']>, b: NonNullable<BattleKill['position']>) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** NPC 击杀、没有任何玩家参与的击杀不进战报 */
export const isPvpKill = (kill: BattleKill): boolean => {
  if (kill.zkb?.npc) {
    return false;
  }
  return kill.attackers.some((attacker) => attacker.characterID || attacker.corporationID);
};

export function clusterEngagements(
  kills: BattleKill[],
  overrides: Partial<EngagementOptions> = {},
): EngagementResult {
  const options = { ...DEFAULT_ENGAGEMENT_OPTIONS, ...overrides };

  const bySystem = new Map<number, BattleKill[]>();
  for (const kill of kills.filter(isPvpKill)) {
    const list = bySystem.get(kill.solarSystemID) ?? [];
    list.push(kill);
    bySystem.set(kill.solarSystemID, list);
  }

  const engagements: Engagement[] = [];
  const isolated: BattleKill[] = [];

  for (const [solarSystemID, list] of bySystem) {
    const sorted = list
      .map((kill) => ({ kill, at: Date.parse(kill.time), who: participants(kill) }))
      .sort((a, b) => a.at - b.at || a.kill.killmailID - b.kill.killmailID);

    const parent = sorted.map((_, index) => index);
    const find = (index: number): number => {
      let root = index;
      while (parent[root] !== root) {
        root = parent[root]!;
      }
      while (parent[index] !== root) {
        const next = parent[index]!;
        parent[index] = root;
        index = next;
      }
      return root;
    };

    for (let i = 0; i < sorted.length; i += 1) {
      const a = sorted[i]!;
      for (let j = i + 1; j < sorted.length; j += 1) {
        const b = sorted[j]!;
        const gap = b.at - a.at;
        if (gap > options.softGapMs) {
          break;
        }
        const shared = overlaps(a.who, b.who);
        let near: boolean;
        if (a.kill.position && b.kill.position) {
          near = distance(a.kill.position, b.kill.position) <= options.maxDistanceMeters;
        } else {
          // 缺坐标时没法比位置，只能靠共同参战者
          near = shared;
        }
        const linked = gap <= options.maxGapMs ? near : near && shared;
        if (linked) {
          parent[find(j)] = find(i);
        }
      }
    }

    const groups = new Map<number, BattleKill[]>();
    sorted.forEach((entry, index) => {
      const root = find(index);
      const group = groups.get(root) ?? [];
      group.push(entry.kill);
      groups.set(root, group);
    });

    for (const group of groups.values()) {
      if (group.length < options.minKills) {
        isolated.push(...group);
        continue;
      }
      engagements.push({
        id: group[0]!.killmailID,
        solarSystemID,
        startedAt: group[0]!.time,
        endedAt: group[group.length - 1]!.time,
        kills: group,
      });
    }
  }

  engagements.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id);
  return { engagements, isolated };
}

/** 找出包含指定击杀的遭遇 */
export const findEngagement = (
  engagements: Engagement[],
  killmailID: number,
): Engagement | undefined =>
  engagements.find((engagement) => engagement.kills.some((kill) => kill.killmailID === killmailID));
