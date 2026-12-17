import { describe, expect, it } from 'vitest';
import type { BattleUnit } from '../analysis';
import type { BattleEnv } from '../env';
import { findOperationList } from '../operationList';
import type { BattleKill } from '../types';

const T0 = Date.parse('2026-12-01T18:00:00Z');
const env: BattleEnv = {
  isResidentialWormhole: () => false,
  structureTypeIDs: new Set(),
  nonPilotTypeIDs: new Set(),
};
const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

let nextID = 1;
/** `attackers` 这些角色（联盟 `by`）打掉联盟 `of` 的角色 `victim` */
const kill = (
  minute: number,
  by: number,
  attackers: number[],
  of: number,
  victim: number,
): BattleKill => ({
  killmailID: nextID++,
  hash: '',
  time: new Date(T0 + minute * 60_000).toISOString(),
  solarSystemID: 1,
  iskValue: 0,
  victim: { allianceID: of, characterID: victim, shipTypeID: 587, damageTaken: 1 },
  attackers: attackers.map((characterID) => ({
    allianceID: by,
    characterID,
    damageDone: 1,
    finalBlow: false,
  })),
});
const battle = (kills: BattleKill[]): BattleUnit => ({
  id: kills[0]!.killmailID,
  level: 'battle',
  systems: [1],
  startedAt: kills[0]!.time,
  endedAt: kills[kills.length - 1]!.time,
  kills,
});

/** 战报：联盟 1 的 `size` 人打掉联盟 2 的一个人 */
const report = (size: number) => battle([kill(0, 1, range(1000, size), 2, 2000)]);
/** 联盟 1 出 `ids` 打掉联盟 3 的一个人 */
const later = (minute: number, ids: number[]) => battle([kill(minute, 1, ids, 3, 3000 + minute)]);
const assignment = new Map([
  ['a:1', 'side-1'],
  ['a:2', 'side-2'],
]);
const list = (size: number, pool: BattleUnit[]) =>
  findOperationList(report(size), assignment, pool, {}, env);

describe('findOperationList', () => {
  it('回来的人占战报这一边 1/3 就列出，单封击杀也算', () => {
    const rows = list(9, [later(20, [...range(1000, 3), ...range(5000, 3)])]);
    expect(rows.map((row) => [row.returned, row.reportSideSize, row.theirSideSize])).toEqual([
      [3, 9, 6],
    ]);
    expect(rows[0]!.reportSideId).toBe('side-1');
    expect(rows[0]!.opponents).toEqual(['a:3']);
  });

  it('只回来 3 人又不到那场那一边的 1/4 → 不列', () => {
    expect(list(200, [later(20, [...range(1000, 3), ...range(5000, 38)])])).toEqual([]);
  });

  it('不到 1/3 但 ≥3 人且占那场那一边 1/4 → 列出', () => {
    expect(list(200, [later(20, [...range(1000, 14), ...range(5000, 33)])])).toHaveLength(1);
  });

  it('间隔超过 60 分钟不列；经中间那场串联起来的列', () => {
    const ids = range(1000, 5);
    expect(list(9, [later(61, ids)])).toEqual([]);
    expect(list(9, [later(50, ids), later(100, ids)])).toHaveLength(2);
  });

  it('链的总跨度超过 6 小时的那场不列', () => {
    const ids = range(1000, 5);
    const pool = range(1, 8).map((n) => later(n * 50, ids));
    expect(list(9, pool)).toHaveLength(7);
  });

  it('和战报有共同击杀的、纯 NPC 的不列', () => {
    const own = report(9);
    const npc = battle([
      {
        ...kill(20, 1, [], 1, 1000),
        attackers: [{ damageDone: 1, finalBlow: true }],
      },
    ]);
    expect(findOperationList(own, assignment, [own, npc], {}, env)).toEqual([]);
  });

  it('两边都有人出现在同一场 → 一行，取回来人数多的那一边', () => {
    const both = battle([kill(20, 1, range(1000, 4), 2, 2000)]);
    const rows = list(9, [both]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ reportSideId: 'side-1', returned: 4 });
  });
});
