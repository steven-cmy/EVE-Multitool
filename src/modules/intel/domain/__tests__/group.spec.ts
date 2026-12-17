import { describe, expect, it } from 'vitest';
import type { BattleKillmail } from '@/core/capabilities/kills/types';
import { cluster, doctrines, fleetKills, kneeValue, sorties } from '../doctrine';
import { allianceMoves, corpJoins, joinCandidates, memberSightings } from '../joins';

const CORP = 500;
const [HAC, LOGI, BOMBER, POD] = [100, 200, 300, 670];
const groupOf = (type: number) => ({ [HAC]: 358, [LOGI]: 832, [BOMBER]: 834, [POD]: 29 })[type];

/** `ships` 是本方出手的船，每条一个不同角色 */
const fight = (id: number, time: string, system: number, ships: number[]): BattleKillmail => ({
  killmailID: id,
  hash: '',
  time,
  solarSystemID: system,
  victim: { characterID: 9000 + id, corporationID: 900, shipTypeID: 587, damageTaken: 1 },
  attackers: ships.map((shipTypeID, i) => ({
    characterID: i + 1,
    corporationID: CORP,
    shipTypeID,
    damageDone: 1,
    finalBlow: false,
  })),
});

const armor = [HAC, HAC, HAC, HAC, LOGI, LOGI];
const bombers = [BOMBER, BOMBER, BOMBER, BOMBER, BOMBER, BOMBER];

const day = (n: number, hour = 20, minute = 0) =>
  `2026-12-${String(n).padStart(2, '0')}T${hour}:${String(minute).padStart(2, '0')}:00Z`;

describe('sorties', () => {
  it('人数低于中位数的击杀不算舰队击杀', () => {
    const kills = [
      fight(1, day(1), 1, armor),
      fight(2, day(2), 1, armor),
      fight(3, day(3), 1, [HAC]),
    ];
    expect(fleetKills(kills, CORP, 'corporationID').map((k) => k.killmailID)).toEqual([1, 2]);
  });

  it('同一星系相隔一小时内合成一次，组成按人算，不含太空舱', () => {
    const kills = [
      fight(1, day(1, 20, 0), 1, armor),
      fight(2, day(1, 20, 50), 1, [...armor, POD]),
      fight(3, day(1, 22, 30), 1, armor),
      fight(4, day(1, 20, 10), 2, armor),
    ];
    const found = sorties(kills, CORP, 'corporationID', groupOf);
    expect(found).toHaveLength(3);
    const merged = found.find((s) => s.systemID === 1 && s.start === Date.parse(day(1, 20, 0)))!;
    expect(merged.pilots).toBe(6);
    expect([...merged.ships]).toEqual([
      [HAC, 4],
      [LOGI, 2],
    ]);
    expect(merged.killmailID).toBe(2);
  });
});

describe('cluster', () => {
  it('阈值取相似度曲线的拐点', () => {
    expect(kneeValue([0.1, 0.11, 0.12, 0.13, 0.9, 0.95])).toBe(0.13);
    expect(kneeValue([0.5, 0.5])).toBe(0.5);
    expect(kneeValue([])).toBe(1);
  });

  it('两种组成分成两类，没有共同船型的不合并', () => {
    const armorOf = (size: number) =>
      new Map([
        [HAC, 2 * size],
        [LOGI, size],
      ]);
    const bomberOf = (size: number) => new Map([[BOMBER, size]]);
    const { groups } = cluster([armorOf(1), bomberOf(4), armorOf(2), bomberOf(3), armorOf(3)]);
    expect(groups.map((g) => [...g].sort()).sort()).toEqual([
      [0, 2, 4],
      [1, 3],
    ]);
  });

  it('按出勤次数排名，分出主力和配套', () => {
    const kills = [
      ...[1, 2, 3].map((n) => fight(n, day(n), 1, armor)),
      ...[4, 5].map((n) => fight(n, day(n), 1, bombers)),
    ];
    const found = doctrines(sorties(kills, CORP, 'corporationID', groupOf), groupOf);
    expect(found.sorties).toBe(5);
    expect(found.list.map((d) => d.times)).toEqual([3, 2]);
    const first = found.list[0]!;
    expect(first.main.map((s) => s.typeID)).toEqual([HAC]);
    expect(first.support).toEqual([{ typeID: LOGI, role: 'logi', average: 2 }]);
    expect(first.pilots).toBe(6);
    expect(first.lastAt).toBe(Date.parse(day(3)));
    expect(found.list[1]!.main[0]).toEqual({ typeID: BOMBER, role: 'bomber', average: 6 });
  });
});

describe('主力舰船', () => {
  it('指挥舰占多数时就是主力，零星的船不算第二主力', () => {
    const command = 400;
    const groups = (type: number) => (type === command ? 540 : groupOf(type));
    const ships = [command, command, command, command, LOGI, HAC];
    const kills = [1, 2, 3].map((n) =>
      fight(n, day(n), 1, n === 1 ? ships : ships.slice(0, 5).concat(command)),
    );
    const [first] = doctrines(sorties(kills, CORP, 'corporationID', groups), groups).list;
    expect(first!.main.map((s) => s.typeID)).toEqual([command]);
    expect(first!.support.map((s) => s.typeID)).toEqual([LOGI, HAC]);
  });
});

describe('joins', () => {
  it('候选按首次出现从晚到早，只要近 30 天出现过的', () => {
    const kills = [
      fight(1, '2026-09-01T00:00:00Z', 1, [HAC, HAC, HAC]),
      fight(2, day(1), 1, [HAC]),
      fight(3, day(10), 1, [HAC, HAC]),
    ];
    const seen = memberSightings(kills, CORP, 'corporationID');
    expect(joinCandidates(seen, Date.parse(day(12)))).toEqual([1, 2]);
    expect(seen.get(1)!.first).toBe(Date.parse('2026-09-01T00:00:00Z'));
  });

  it('军团加入日期和来源，已经离开的不列', () => {
    const entry = (record_id: number, corporation_id: number, start_date: string) => ({
      record_id,
      corporation_id,
      start_date,
    });
    const joins = corpJoins(
      new Map([
        [1, [entry(2, CORP, day(5)), entry(1, 7, day(1))]],
        [2, [entry(1, CORP, day(1)), entry(2, 7, day(5))]],
        [3, [entry(1, CORP, day(9))]],
      ]),
      CORP,
    );
    expect(joins).toEqual([
      { id: 3, date: day(9), from: undefined },
      { id: 1, date: day(5), from: 7 },
    ]);
  });

  it('联盟的加入和离开', () => {
    const entry = (record_id: number, alliance_id: number | undefined, start_date: string) => ({
      record_id,
      alliance_id,
      start_date,
    });
    const moves = allianceMoves(
      new Map([
        [1, [entry(1, 8, day(1)), entry(2, 99, day(3)), entry(3, 99, day(6))]],
        [2, [entry(1, 99, day(1)), entry(2, undefined, day(7))]],
        [3, [entry(1, 8, day(2))]],
      ]),
      99,
    );
    expect(moves.joined).toEqual([{ id: 1, date: day(3), from: 8 }]);
    expect(moves.left).toEqual([{ id: 2, date: day(7), to: undefined }]);
  });
});
