import { describe, expect, it } from 'vitest';
import type { BattleKillmail, FitItem } from '@/core/capabilities/kills/types';
import { doctrineLosses } from '../doctrine';
import { clusterFits } from '../fitClusters';
import { mergeKills } from '../stats';
import { kill } from './fixtures';

// 1、2 是同组的两种炮；3 是盾；9 是弹药（认不出组）
const GROUPS: Record<number, number> = { 1: 100, 2: 100, 3: 200, 4: 300 };
const groupOf = (typeID: number) => GROUPS[typeID];
const item = (flag: number, typeID: number, quantity = 1): FitItem => ({ flag, typeID, quantity });
const loss = (id: number, day: number, fit?: FitItem[]): BattleKillmail => ({
  ...kill(id, { victim: 1, attackers: [9], time: `2026-12-0${day}T12:00:00Z` }),
  fit,
});

describe('clusterFits', () => {
  it('同组装备算同一套，弹药和无人机不看，展示最近一次', () => {
    const { clusters, missing } = clusterFits(
      [
        loss(1, 1, [item(27, 1), item(27, 9, 100), item(19, 3)]),
        loss(2, 3, [item(28, 2), item(20, 3), item(87, 4, 5)]),
        loss(3, 5, [item(27, 1), item(28, 1), item(19, 3)]),
        loss(4, 6),
      ],
      groupOf,
    );
    expect(missing).toBe(1);
    expect(clusters.map((c) => [c.count, c.kill.killmailID])).toEqual([
      [2, 2],
      [1, 3],
    ]);
  });

  it('次数相同时最近的排前面', () => {
    const { clusters } = clusterFits(
      [loss(1, 1, [item(27, 1)]), loss(2, 2, [item(19, 3)])],
      groupOf,
    );
    expect(clusters.map((c) => c.kill.killmailID)).toEqual([2, 1]);
  });
});

describe('doctrineLosses', () => {
  it('只算同一星系、出勤前后一小时内丢的这种船', () => {
    const at = (id: number, time: string, system = 31000001): BattleKillmail => ({
      ...kill(id, { victim: 1, attackers: [9], time, system }),
    });
    const members = [
      {
        systemID: 31000001,
        start: Date.parse('2026-12-01T12:00:00Z'),
        end: Date.parse('2026-12-01T13:00:00Z'),
      },
    ];
    const found = doctrineLosses(
      [
        at(1, '2026-12-01T11:00:00Z'),
        at(2, '2026-12-01T14:00:00Z'),
        at(3, '2026-12-01T14:00:01Z'),
        at(4, '2026-12-01T12:30:00Z', 31000002),
      ],
      1,
      'characterID',
      587,
      members,
    );
    expect(found.map((k) => k.killmailID)).toEqual([1, 2]);
  });
});

describe('mergeKills', () => {
  it('zKill 的那份不会盖掉本站库带来的装配', () => {
    const own = { ...loss(1, 1, [item(27, 1)]), items: [{ typeID: 1, quantity: 1 }] };
    const [merged] = mergeKills(1, 0, [[own], [loss(1, 1)]]);
    expect(merged!.fit).toEqual(own.fit);
    expect(merged!.items).toEqual(own.items);
  });
});
