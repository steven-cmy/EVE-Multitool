import { describe, expect, it } from 'vitest';
import type { BattleUnit } from '../analysis';
import { buildChildList, buildKillList, commonLocation, intelEntityPath, intelPartyPath, zkillKillUrl, zkillShipUrl } from '../killList';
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
    kill(1, '2026-12-01T18:00:00Z', { characterID: 77, corporationID: 9, allianceID: 5, shipTypeID: 11, damageTaken: 1 }),
    kill(2, '2026-12-01T18:00:00Z', { shipTypeID: 13, damageTaken: 1 }, false),
  ];
  const rows = buildKillList(
    kills,
    new Map([
      ['a:2', 'side-2'],
      ['a:5', 'side-1'],
    ]),
  );

  it('按时间排序，同一时刻按击毁 ID', () => {
    expect(rows.map((row) => row.killmailID)).toEqual([1, 2, 3]);
  });

  it('带上受害者的拨、zKill 的 ISK 和点数，以及 zKill 链接', () => {
    expect(rows[0]).toMatchObject({
      victimParty: 'a:5',
      sideId: 'side-1',
      isk: 1001,
      points: 3,
      url: 'https://zkillboard.com/kill/1/',
    });
    expect(rows[2]!.sideId).toBe('side-2');
  });

  it('受害者的飞行员、军团、联盟都带上，页面三者全显示', () => {
    expect(rows[0]).toMatchObject({ victimCharacterID: 77, victimCorporationID: 9, victimAllianceID: 5 });
  });

  it('没有联盟军团、没有 zKill 数据时不报错', () => {
    expect(rows[1]).toMatchObject({ victimParty: undefined, sideId: undefined, isk: 7, points: 0 });
    expect(zkillKillUrl(5)).toBe('https://zkillboard.com/kill/5/');
  });
});

describe('buildChildList', () => {
  const unit = (id: number, time: string, system: number, x: number, children?: BattleUnit[]) =>
    ({
      id,
      level: children ? 'battle' : 'engagement',
      systems: [system],
      startedAt: time,
      endedAt: time,
      kills: [
        {
          ...kill(id, time, { allianceID: 1, shipTypeID: 1, damageTaken: 1 }),
          position: { x, y: 0, z: 0 },
        },
      ],
      children,
    }) as BattleUnit;

  it('按时间排序，同一星系的多处遭遇给出与第一处的距离', () => {
    const parent = unit(9, '2026-12-01T18:00:00Z', 5, 0, [
      unit(3, '2026-12-01T18:10:00Z', 5, 300_000_000),
      unit(1, '2026-12-01T18:00:00Z', 5, 0),
      unit(2, '2026-12-01T18:05:00Z', 6, 0),
    ]);
    const rows = buildChildList(parent);
    expect(rows.map((row) => row.id)).toEqual([1, 2, 3]);
    expect(rows.map((row) => row.offsetKm)).toEqual([undefined, undefined, 300_000]);
    expect(rows[2]).toMatchObject({ kills: 1, isk: 1003, url: 'https://zkillboard.com/kill/3/' });
  });

  it('没有下一级时为空', () => {
    expect(buildChildList(unit(1, '2026-12-01T18:00:00Z', 5, 0))).toEqual([]);
  });
});

describe('commonLocation', () => {
  const at = (id: number, locationID?: number): BattleKill => ({
    ...kill(id, '2026-12-01T18:00:00Z', { shipTypeID: 11, damageTaken: 1 }),
    zkb: { totalValue: 1, points: 1, npc: false, solo: false, awox: false, labels: [], locationID },
  });

  it('取 zKill 标出的最近天体里出现最多的；并列取编号小的；都没有时为空', () => {
    expect(commonLocation([at(1, 40), at(2, 41), at(3, 41)])).toBe(41);
    expect(commonLocation([at(1, 42), at(2, 41)])).toBe(41);
    expect(commonLocation([at(1), at(2)])).toBeUndefined();
    expect(commonLocation([])).toBeUndefined();
  });
});

describe('zKill 站点链接', () => {
  it('角色、军团、联盟和击杀的页面地址', () => {
    expect(intelEntityPath('character', 5)).toBe('/intel/5');
    expect(intelEntityPath('corporation', 6)).toBe('/intel/corporation/6');
    expect(intelEntityPath('alliance', 7)).toBe('/intel/alliance/7');
    expect(intelPartyPath('a:7')).toBe('/intel/alliance/7');
    expect(intelPartyPath('c:8')).toBe('/intel/corporation/8');
    expect(intelPartyPath('p:9')).toBe('/intel/9');
    expect(zkillShipUrl(587)).toBe('https://zkillboard.com/ship/587/');
    expect(zkillKillUrl(9)).toBe('https://zkillboard.com/kill/9/');
  });
});
