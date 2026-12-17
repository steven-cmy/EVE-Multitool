import { describe, expect, it } from 'vitest';
import type { BattleKillmail } from '@/core/capabilities/kills/types';
import {
  activityHeatmap,
  associations,
  chanceOdds,
  gangProfile,
  mergeKills,
  tenures,
} from '../stats';
import { kill } from './fixtures';

const ME = 1;
const many = (count: number, attackers: number[], extra: Partial<BattleKillmail> = {}, from = 0) =>
  Array.from({ length: count }, (_, i) => ({ ...kill(from + i + 1, { attackers }), ...extra }));

describe('mergeKills', () => {
  it('按击杀 ID 去重，丢掉太早的和无关的，新到旧', () => {
    const old = kill(1, { attackers: [ME], time: '2026-01-01T00:00:00Z' });
    const a = kill(2, { attackers: [ME], time: '2026-12-01T00:00:00Z' });
    const b = kill(3, { victim: ME, attackers: [9], time: '2026-12-02T00:00:00Z' });
    const other = kill(4, { attackers: [9], time: '2026-12-02T00:00:00Z' });
    const merged = mergeKills(ME, Date.parse('2026-09-01T00:00:00Z'), [
      [a, old, other],
      [a, b],
    ]);
    expect(merged.map((k) => k.killmailID)).toEqual([3, 2]);
  });
});

describe('gangProfile', () => {
  it('区分单人和多人击杀，只数玩家，损失不算', () => {
    const kills = [
      // NPC 没有角色 ID，不让单人击杀变成多人
      ...many(4, [ME, 0]),
      ...many(6, [ME, 2, 3], {}, 100),
      kill(200, { victim: ME, attackers: [5, 6] }),
    ];
    expect(gangProfile(kills, ME)).toEqual({
      kills: 10,
      solo: 4,
      soloShare: 0.4,
      avgPilots: (4 + 18) / 10,
    });
  });

  it('击杀少于 10 封时数据不足', () => {
    expect(gangProfile(many(9, [ME]), ME)).toBeUndefined();
  });
});

describe('activityHeatmap', () => {
  it('按 UTC 星期（周一在前）和小时计数', () => {
    const grid = activityHeatmap([
      // 2026-12-14 是周一，12-13 是周日
      kill(1, { attackers: [ME], time: '2026-12-14T00:30:00Z' }),
      kill(2, { attackers: [ME], time: '2026-12-13T23:59:00Z' }),
      kill(3, { attackers: [ME], time: '2026-12-13T23:00:00Z' }),
    ]);
    expect(grid[0]![0]).toBe(1);
    expect(grid[6]![23]).toBe(2);
    expect(grid.flat().reduce((a, b) => a + b)).toBe(3);
  });
});

describe('associations', () => {
  it('同一封里同一军团只算一次，自己不算队友', () => {
    const result = associations(many(10, [ME, 2, 3]), ME)!;
    expect(result.allies.characters).toEqual([
      { id: 2, count: 10 },
      { id: 3, count: 10 },
    ]);
    // 夹具里队友都在军团 500
    expect(result.allies.corporations).toEqual([{ id: 500, count: 10 }]);
    expect(result.targets.corporations).toEqual([{ id: 900, count: 10 }]);
  });
});

describe('tenures', () => {
  it('每段结束于下一段开始，新到旧', () => {
    const list = tenures(
      [
        { corporation_id: 20, record_id: 2, start_date: '2026-01-11T00:00:00Z' },
        { corporation_id: 10, record_id: 1, start_date: '2026-01-01T00:00:00Z' },
      ],
      Date.parse('2026-01-16T00:00:00Z'),
    );
    expect(list).toEqual([
      { corporationID: 20, start: '2026-01-11T00:00:00Z', end: undefined, days: 5 },
      {
        corporationID: 10,
        start: '2026-01-01T00:00:00Z',
        end: '2026-01-11T00:00:00Z',
        days: 10,
      },
    ]);
  });
});

describe('chanceOdds', () => {
  it('换算成几分之一，超过百万只给上限', () => {
    expect(chanceOdds(0.004)).toEqual({ rare: false, x: 250 });
    expect(chanceOdds(1)).toEqual({ rare: false, x: 1 });
    expect(chanceOdds(1e-6)).toEqual({ rare: false, x: 1_000_000 });
    expect(chanceOdds(9e-7)).toEqual({ rare: true, x: 1_000_000 });
    expect(chanceOdds(0)).toEqual({ rare: true, x: 1_000_000 });
  });
});
