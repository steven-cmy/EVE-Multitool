import { isPvpKill } from './engagement';
import { OTHER_SIDE, partyKeyOf, type PartyKey } from './sides';
import type { BattleKill } from './types';

/** 一条累计曲线：(时间, 累计值) 的阶梯点，第一个点是起点的 0 */
export type CurvePoints = { at: number; value: number }[];

export interface SideCurves {
  /** 累计造成的伤害（按击杀发生的时刻计入） */
  damage: CurvePoints;
  /** 累计损失的 ISK */
  isk: CurvePoints;
  /** 累计击毁的 ISK：每封击杀的价值按攻击方伤害占比分摊，和统计里的"击毁 ISK"一致 */
  killed: CurvePoints;
  /** 累计赢得的 zKill 点数（和统计里一样，按各拨伤害占比分摊，受害者自己一拨不分） */
  points: CurvePoints;
}

export interface Curves {
  startMs: number;
  endMs: number;
  bySide: Map<string, SideCurves>;
}

/**
 * 各方随时间累计的总伤害与损失 ISK。
 * 只有每封击杀里每个攻击者的伤害总量，没有逐次伤害，所以伤害在该击杀发生的时刻整笔计入攻击者所在的一方。
 */
export function buildCurves(
  allKills: BattleKill[],
  assignment: ReadonlyMap<PartyKey, string>,
  sideIds: string[],
): Curves {
  const kills = allKills
    .filter((kill) => isPvpKill(kill) && !kill.zkb?.awox)
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID);
  const sideOf = (who: { allianceID?: number; corporationID?: number }) => {
    const party = partyKeyOf(who);
    return party ? (assignment.get(party) ?? OTHER_SIDE) : OTHER_SIDE;
  };
  const startMs = kills.length ? Date.parse(kills[0]!.time) : 0;
  const endMs = kills.length ? Date.parse(kills[kills.length - 1]!.time) : 0;

  const totals = new Map(sideIds.map((id) => [id, { damage: 0, isk: 0, killed: 0, points: 0 }]));
  const bySide = new Map<string, SideCurves>(
    sideIds.map((id) => [id, {
        damage: [{ at: startMs, value: 0 }],
        isk: [{ at: startMs, value: 0 }],
        killed: [{ at: startMs, value: 0 }],
        points: [{ at: startMs, value: 0 }],
      }]),
  );
  for (const kill of kills) {
    const at = Date.parse(kill.time);
    const touched = new Set<string>();
    const victim = sideOf(kill.victim);
    const lost = totals.get(victim);
    if (lost) {
      lost.isk += kill.zkb?.totalValue ?? kill.iskValue;
      touched.add(victim);
    }
    const damageBySide = new Map<string, number>();
    const headsBySide = new Map<string, number>();
    for (const attacker of kill.attackers) {
      const side = sideOf(attacker);
      const entry = totals.get(side);
      if (!entry) continue;
      entry.damage += attacker.damageDone;
      touched.add(side);
      if (side === victim) continue;
      damageBySide.set(side, (damageBySide.get(side) ?? 0) + attacker.damageDone);
      headsBySide.set(side, (headsBySide.get(side) ?? 0) + 1);
    }
    const points = kill.zkb?.points ?? 0;
    const totalDamage = [...damageBySide.values()].reduce((sum, v) => sum + v, 0);
    const totalHeads = [...headsBySide.values()].reduce((sum, v) => sum + v, 0);
    for (const [side, damage] of damageBySide) {
      const share = totalDamage > 0 ? damage / totalDamage : (headsBySide.get(side) ?? 0) / (totalHeads || 1);
      totals.get(side)!.points += points * share;
      totals.get(side)!.killed += (kill.zkb?.totalValue ?? kill.iskValue) * share;
    }
    for (const id of touched) {
      const curves = bySide.get(id)!;
      const total = totals.get(id)!;
      curves.damage.push({ at, value: total.damage });
      curves.isk.push({ at, value: total.isk });
      curves.killed.push({ at, value: total.killed });
      curves.points.push({ at, value: total.points });
    }
  }
  // 每条曲线延伸到终点，画出来才等长
  for (const [id, curves] of bySide) {
    const total = totals.get(id)!;
    curves.damage.push({ at: endMs, value: total.damage });
    curves.isk.push({ at: endMs, value: total.isk });
    curves.killed.push({ at: endMs, value: total.killed });
    curves.points.push({ at: endMs, value: total.points });
  }
  return { startMs, endMs, bySide };
}
