import { describe, expect, it } from 'vitest';
import { buildKillList, zkillKillUrl } from '../killList';
import type { BattleKill } from '../types';

const kill = (id: number, time: string, victim: BattleKill['victim'], zkb = true): BattleKill => ({
  killmailID: id,
  hash: 'h',
  time,
  solarSystemID: 5,
  victim,
  attackers: [],
  iskValue: 7,
  zkb: zkb
    ? { totalValue: 1000 + id, points: 3, npc: false, solo: false, awox: false, labels: [] }
    : undefined,
});

describe('buildKillList', () => {
  const kills = [
    kill(3, '2026-12-01T18:02:00Z', { allianceID: 2, shipTypeID: 12, damageTaken: 1 }),
    kill(1, '2026-12-01T18:00:00Z', { corporationID: 9, shipTypeID: 11, damageTaken: 1 }),
    kill(2, '2026-12-01T18:00:00Z', { shipTypeID: 13, damageTaken: 1 }, false),
  ];
  const rows = buildKillList(
    kills,
    new Map([
      ['a:2', 'side-2'],
      ['c:9', 'side-1'],
    ]),
  );

  it('按时间排序，同一时刻按击毁 ID', () => {
    expect(rows.map((row) => row.killmailID)).toEqual([1, 2, 3]);
  });

  it('带上受害者的拨、zKill 的 ISK 和点数，以及 zKill 链接', () => {
    expect(rows[0]).toMatchObject({
      victimParty: 'c:9',
      sideId: 'side-1',
      isk: 1001,
      points: 3,
      url: 'https://zkillboard.com/kill/1/',
    });
    expect(rows[2]!.sideId).toBe('side-2');
  });

  it('没有联盟军团、没有 zKill 数据时不报错', () => {
    expect(rows[1]).toMatchObject({ victimParty: undefined, sideId: undefined, isk: 7, points: 0 });
    expect(zkillKillUrl(5)).toBe('https://zkillboard.com/kill/5/');
  });
});
