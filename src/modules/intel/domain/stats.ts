import type { BattleKillmail } from '@/core/capabilities/kills/types';

/**
 * 从击杀样本算角色画像。全部是纯函数；样本由调用方给（去重后的击杀，含损失）。
 * 数据不足时返回 `undefined`，页面显示“数据不足”。
 */

/** 参与方式、热力图、关联至少需要这么多封击杀 */
export const MIN_KILLS = 10;

export type EntityKind = 'character' | 'corporation' | 'alliance';
export type Field = `${EntityKind}ID`;

export const killedBy = (kill: BattleKillmail, id: number, field: Field = 'characterID'): boolean =>
  kill.attackers.some((attacker) => attacker[field] === id);

export const involves = (kill: BattleKillmail, id: number, field: Field = 'characterID'): boolean =>
  kill.victim[field] === id || killedBy(kill, id, field);

/** 按击杀 ID 合并去重，只留与该角色有关、不早于 `sinceMs` 的，新到旧 */
export function mergeKills(
  id: number,
  sinceMs: number,
  lists: BattleKillmail[][],
  field: Field = 'characterID',
): BattleKillmail[] {
  const byId = new Map<number, BattleKillmail>();
  for (const list of lists) {
    for (const kill of list) {
      if (Date.parse(kill.time) >= sinceMs && involves(kill, id, field)) {
        // zKill 的那份没有本站库才有的物品和装配，别被它盖掉
        const known = byId.get(kill.killmailID);
        byId.set(kill.killmailID, {
          ...kill,
          ...(known?.items && !kill.items ? { items: known.items } : {}),
          ...(known?.fit && !kill.fit ? { fit: known.fit } : {}),
        });
      }
    }
  }
  return [...byId.values()].sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
}

export interface GangProfile {
  kills: number;
  solo: number;
  /** 0–1 */
  soloShare: number;
  /** 每封击杀的平均玩家参战人数 */
  avgPilots: number;
}

/** 跟队还是 solo：只看他作为攻击者的击杀；参战人数只数玩家（NPC 没有角色 ID） */
export function gangProfile(
  kills: BattleKillmail[],
  id: number,
  field: Field = 'characterID',
): GangProfile | undefined {
  const own = kills.filter((kill) => killedBy(kill, id, field));
  if (own.length < MIN_KILLS) return undefined;
  let solo = 0;
  let pilots = 0;
  for (const kill of own) {
    const count = new Set(kill.attackers.flatMap((a) => (a.characterID ? [a.characterID] : [])))
      .size;
    pilots += count;
    if (count === 1) solo += 1;
  }
  return { kills: own.length, solo, soloShare: solo / own.length, avgPilots: pilots / own.length };
}

/** 7 行（周一在前）× 24 列（EVE 时间，即 UTC） */
export function activityHeatmap(kills: BattleKillmail[]): number[][] {
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const kill of kills) {
    const at = new Date(kill.time);
    if (Number.isNaN(at.getTime())) continue;
    grid[(at.getUTCDay() + 6) % 7]![at.getUTCHours()]! += 1;
  }
  return grid;
}

export interface Count {
  id: number;
  count: number;
}

const bump = (map: Map<number, number>, id: number | undefined) => {
  if (id) map.set(id, (map.get(id) ?? 0) + 1);
};

export const topCounts = (map: Map<number, number>, limit: number): Count[] =>
  [...map]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count || a.id - b.id)
    .slice(0, limit);

export interface Relations {
  characters: Count[];
  corporations: Count[];
  alliances: Count[];
}

export interface Associations {
  /** 和他一起出手的 */
  allies: Relations;
  /** 他常打的（受害方） */
  targets: Relations;
}

/** 共同击杀次数：同一封里同一个军团/联盟只算一次 */
export function associations(
  kills: BattleKillmail[],
  id: number,
  limit = 10,
  field: Field = 'characterID',
): Associations | undefined {
  const own = kills.filter((kill) => killedBy(kill, id, field));
  if (own.length < MIN_KILLS) return undefined;
  const side = () => ({
    characters: new Map<number, number>(),
    corporations: new Map<number, number>(),
    alliances: new Map<number, number>(),
  });
  const allies = side();
  const targets = side();
  for (const kill of own) {
    const others = kill.attackers.filter((a) => a[field] !== id);
    for (const [key, map] of [
      ['characterID', allies.characters],
      ['corporationID', allies.corporations],
      ['allianceID', allies.alliances],
    ] as const) {
      for (const value of new Set(others.map((a) => a.characterID && a[key]))) bump(map, value);
    }
    bump(targets.characters, kill.victim.characterID);
    bump(targets.corporations, kill.victim.corporationID);
    bump(targets.alliances, kill.victim.allianceID);
  }
  const top = (maps: ReturnType<typeof side>): Relations => ({
    characters: topCounts(maps.characters, limit),
    corporations: topCounts(maps.corporations, limit),
    alliances: topCounts(maps.alliances, limit),
  });
  return { allies: top(allies), targets: top(targets) };
}

export interface Tenure {
  corporationID: number;
  start: string;
  /** 现任军团没有结束时间 */
  end?: string;
  days: number;
}

/** 雇佣记录（新到旧）：每段的结束就是下一段的开始 */
export function tenures(
  history: { corporation_id: number; record_id: number; start_date: string }[],
  nowMs: number,
): Tenure[] {
  const sorted = [...history].sort((a, b) => a.record_id - b.record_id);
  return sorted
    .map((entry, index) => {
      const end = sorted[index + 1]?.start_date;
      const until = end ? Date.parse(end) : nowMs;
      return {
        corporationID: entry.corporation_id,
        start: entry.start_date,
        end,
        days: Math.max(0, Math.floor((until - Date.parse(entry.start_date)) / 86_400_000)),
      };
    })
    .reverse();
}

/** 超过这个分母就不写具体数字 */
export const CHANCE_LIMIT = 1_000_000;

/** 偶然概率写成“约 1/x”；比百万分之一还小只给上限 */
export function chanceOdds(chance: number): { rare: boolean; x: number } {
  if (chance < 1 / CHANCE_LIMIT) return { rare: true, x: CHANCE_LIMIT };
  return { rare: false, x: Math.max(1, Math.round(1 / chance)) };
}
