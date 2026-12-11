import { describe, expect, it } from 'vitest';
import { buildCurves } from '../curves';
import type { BattleKill } from '../types';

const kill = (id: number, minute: number, victim: number, attacker: number, dmg: number, isk: number): BattleKill => ({
  killmailID: id,
  hash: 'h',
  time: new Date(Date.UTC(2026, 11, 1, 18, minute)).toISOString(),
  solarSystemID: 1,
  victim: { allianceID: victim, characterID: id, shipTypeID: 587, damageTaken: 1 },
  attackers: [{ allianceID: attacker, characterID: 500 + id, shipTypeID: 588, damageDone: dmg, finalBlow: true }],
  iskValue: isk,
  zkb: { totalValue: isk, points: 1, npc: false, solo: false, awox: false, labels: [] },
});

describe('buildCurves', () => {
  const assignment = new Map([
    ['a:1', 'side-1'],
    ['a:2', 'side-2'],
  ]);
  const kills = [kill(1, 0, 1, 2, 100, 10), kill(2, 4, 2, 1, 50, 20), kill(3, 6, 1, 2, 30, 5)];
  const curves = buildCurves(kills, assignment, ['side-1', 'side-2']);

  it('累计伤害按击杀时刻整笔计入攻击者一方，损失 ISK 计入受害者一方', () => {
    const one = curves.bySide.get('side-1')!;
    const two = curves.bySide.get('side-2')!;
    expect(one.isk.map((p) => p.value)).toEqual([0, 10, 10, 15, 15]);
    expect(two.damage.map((p) => p.value)).toEqual([0, 100, 100, 130, 130]);
    expect(one.damage[one.damage.length - 1]!.value).toBe(50);
    expect(two.isk[two.isk.length - 1]!.value).toBe(20);
  });

  it('点数曲线按击杀时刻计入攻击者一方（受害者自己一拨不分）', () => {
    const withPoints = kills.map((k, i) => ({ ...k, zkb: { ...k.zkb!, points: [4, 2, 1][i]! } }));
    const c = buildCurves(withPoints, assignment, ['side-1', 'side-2']);
    expect(c.bySide.get('side-2')!.points.map((p) => p.value)).toEqual([0, 4, 4, 5, 5]);
    expect(c.bySide.get('side-1')!.points.map((p) => p.value)).toEqual([0, 0, 2, 2, 2]);
  });

  it('击毁 ISK 曲线是对方损失价值按伤害占比分摊，和损失曲线互为镜像', () => {
    const c = buildCurves(kills, assignment, ['side-1', 'side-2']);
    expect(c.bySide.get('side-2')!.killed.map((p) => p.value)).toEqual([0, 10, 10, 15, 15]);
    expect(c.bySide.get('side-1')!.killed.map((p) => p.value)).toEqual([0, 0, 20, 20, 20]);
  });

  it('每条曲线都从起点 0 开始、延伸到终点', () => {
    for (const side of curves.bySide.values()) {
      expect(side.damage[0]).toEqual({ at: curves.startMs, value: 0 });
      expect(side.damage[side.damage.length - 1]!.at).toBe(curves.endMs);
    }
    expect(curves.endMs - curves.startMs).toBe(6 * 60_000);
  });

  it('没有击杀时是空曲线', () => {
    const empty = buildCurves([], assignment, ['side-1']);
    expect(empty.bySide.get('side-1')!.isk).toHaveLength(2);
  });
});
