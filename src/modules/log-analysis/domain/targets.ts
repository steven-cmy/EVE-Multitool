import type { Player } from './players';
import type { Tagged } from './pairing';
import { effectiveDamage } from './structureCaps';
import type { LogActor } from './types';

/** 目标的稳定键：飞行员名/NPC 名加舰船（有就加），同名不同船分开。 */
export const targetKey = (who: LogActor | undefined): string => {
  if (!who) return '?';
  return who.ship && who.ship !== who.name ? `${who.name} (${who.ship})` : who.name;
};

export interface TargetStat {
  key: string;
  /** 全队对它的有效伤害（建筑目标已扣去 deflected）。 */
  damage: number;
  /** 各玩家的贡献（玩家 ID → 伤害）。 */
  byPlayer: Map<string, number>;
  hits: number;
  first: number;
  last: number;
  /** 被建筑伤害上限削掉的部分。 */
  deflected: number;
}

/** 按目标分组统计我方输出；`events` 用各角色自己的全部事件（不要用配对去重后的）。 */
export function damageByTarget(events: Tagged[], players: Player[]): TargetStat[] {
  const owner = new Map<string, string>();
  for (const p of players) for (const c of p.characters) owner.set(c, p.id);
  const map = new Map<string, TargetStat>();
  for (const { char, event: e } of events) {
    if (e.kind !== 'dmgOut') continue;
    const key = targetKey(e.who);
    let s = map.get(key);
    if (!s) map.set(key, (s = { key, damage: 0, byPlayer: new Map(), hits: 0, first: e.t, last: e.t, deflected: 0 }));
    const v = effectiveDamage(e);
    s.damage += v;
    s.hits++;
    s.deflected += e.deflected ?? 0;
    s.first = Math.min(s.first, e.t);
    s.last = Math.max(s.last, e.t);
    const pid = owner.get(char) ?? char;
    s.byPlayer.set(pid, (s.byPlayer.get(pid) ?? 0) + v);
  }
  return [...map.values()].sort((a, b) => b.damage - a.damage);
}

export interface FocusRate {
  /**
   * 集火率 = 全队输出里落在受伤害最多的那个目标上的占比：
   * 全队伤害都打在同一个目标上是 100%，平均分在 N 个目标上是 1/N。
   * 用的是实际打出的伤害，不是理论 DPS。
   */
  rate: number;
  /** 受到全队伤害不少于 `minShare` 的目标个数。 */
  targets: number;
  total: number;
  top?: string;
}

export function focusRate(stats: TargetStat[], minShare = 0.05): FocusRate {
  const total = stats.reduce((a, s) => a + s.damage, 0);
  if (total <= 0) return { rate: 0, targets: 0, total: 0 };
  const top = stats.reduce((a, s) => (s.damage > a.damage ? s : a), stats[0]);
  return { rate: top.damage / total, targets: stats.filter((s) => s.damage / total >= minShare).length, total, top: top.key };
}

/**
 * 滑动时间片上的集火率：每个窗口里最大目标占窗口内总伤害的比例，再按窗口伤害加权平均。
 * 比整场的单个数字更能反映“有没有统一换目标”（先后打不同目标时，整场数字会偏低）。
 */
export function focusRateWindowed(events: Tagged[], windowSec = 10): number | undefined {
  const dmg = events.filter((x) => x.event.kind === 'dmgOut');
  if (dmg.length === 0) return undefined;
  const w = windowSec * 1000;
  const wins = new Map<number, Map<string, number>>();
  for (const { event: e } of dmg) {
    const b = Math.floor(e.t / w);
    let m = wins.get(b);
    if (!m) wins.set(b, (m = new Map()));
    const k = targetKey(e.who);
    m.set(k, (m.get(k) ?? 0) + effectiveDamage(e));
  }
  let num = 0;
  let den = 0;
  for (const m of wins.values()) {
    const vals = [...m.values()];
    const sum = vals.reduce((a, b) => a + b, 0);
    if (sum <= 0) continue;
    num += Math.max(...vals);
    den += sum;
  }
  return den > 0 ? num / den : undefined;
}
