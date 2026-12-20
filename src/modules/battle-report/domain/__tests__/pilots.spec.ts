import { describe, expect, it } from 'vitest';
import { computePilots, mainPod } from '../pilots';
import type { BattleKill } from '../types';

const kill = (
  id: number,
  time: string,
  victim: { ch: number; a: number; ship: number; taken?: number },
  attackers: { ch?: number; a: number; ship: number; dmg: number }[],
  value = 100,
): BattleKill => ({
  killmailID: id,
  hash: 'h',
  time,
  solarSystemID: 1,
  iskValue: value,
  zkb: { totalValue: value, points: 1, npc: false, solo: false, awox: false, labels: [] },
  victim: {
    characterID: victim.ch,
    allianceID: victim.a,
    shipTypeID: victim.ship,
    damageTaken: victim.taken ?? 50,
  },
  attackers: attackers.map((a) => ({
    characterID: a.ch,
    allianceID: a.a,
    shipTypeID: a.ship,
    damageDone: a.dmg,
    finalBlow: false,
  })),
});

const kills = [
  kill(1, '2026-12-01T18:00:00Z', { ch: 91, a: 2, ship: 10 }, [
    { ch: 11, a: 1, ship: 20, dmg: 300 },
    { ch: 12, a: 1, ship: 21, dmg: 100 },
  ]),
  kill(2, '2026-12-01T18:03:00Z', { ch: 92, a: 2, ship: 670 }, [
    { ch: 11, a: 1, ship: 22, dmg: 50 },
  ]),
  kill(
    3,
    '2026-12-01T18:04:00Z',
    { ch: 11, a: 1, ship: 20, taken: 700 },
    [
      { ch: 91, a: 2, ship: 10, dmg: 80 },
      { a: 2, ship: 99, dmg: 20 },
    ],
    900,
  ),
];
const assignment = new Map([
  ['a:1', 'side-1'],
  ['a:2', 'side-2'],
]);

describe('computePilots', () => {
  const report = computePilots(kills, assignment);
  const one = report.get('side-1')!;
  const two = report.get('side-2')!;

  it('按伤害排飞行员，统计击杀、损失和损失价值', () => {
    expect(one.pilots.map((p) => p.characterID)).toEqual([11, 12]);
    expect(one.pilots[0]).toMatchObject({
      damage: 350,
      kills: 2,
      losses: 1,
      lostValue: 900,
      tanked: 700,
      lostShips: [20],
    });
    expect(one.pilots[0]!.ships).toEqual([20, 22]);
  });

  it('胶囊损失不算损失舰船；没有角色 ID 的攻击者只计入拨的伤害', () => {
    expect(two.pilots.find((p) => p.characterID === 92)).toMatchObject({
      losses: 1,
      lostShips: [],
    });
    expect(two.damage).toBe(100);
    expect(two.pilots.reduce((sum, p) => sum + p.damage, 0)).toBe(80);
  });

  it('舰种伤害给出飞行员数和占比，联盟分组给出人数', () => {
    expect(one.ships[0]).toMatchObject({ shipTypeID: 20, pilots: 1, damage: 300 });
    expect(one.ships[0]!.share).toBeCloseTo(300 / 450);
    expect(one.groups).toEqual([
      { party: 'a:1', pilots: 2, damage: one.pilots.reduce((sum, p) => sum + p.damage, 0) },
    ]);
  });

  it('同一人换了多个船体时，逐船给出伤害、击毁和损失', () => {
    const pilot = one.pilots.find((row) => row.characterID === 11)!;
    expect(pilot.ships).toEqual([20, 22]);
    expect(pilot.shipUse.map((u) => u.shipTypeID)).toEqual([20, 22]);
    expect(pilot.shipUse[0]).toEqual({
      shipTypeID: 20,
      damage: 300,
      kills: 1,
      losses: 1,
      lostValue: 900,
      lossKillID: 3,
    });
    expect(pilot.shipUse[1]).toMatchObject({ shipTypeID: 22, damage: 50, kills: 1, losses: 0 });
  });

  it('多个船体：先死的在前（不看损失大小），没死的按伤害排在后面', () => {
    const rows = computePilots(
      [
        kill(1, '2026-12-01T18:00:00Z', { ch: 91, a: 2, ship: 10 }, [{ ch: 11, a: 1, ship: 30, dmg: 500 }]),
        kill(3, '2026-12-01T18:02:00Z', { ch: 11, a: 1, ship: 32 }, [{ ch: 91, a: 2, ship: 10, dmg: 10 }], 900),
        kill(2, '2026-12-01T18:01:00Z', { ch: 11, a: 1, ship: 31 }, [{ ch: 91, a: 2, ship: 10, dmg: 10 }], 100),
      ],
      assignment,
    );
    const pilot = rows.get('side-1')!.pilots.find((row) => row.characterID === 11)!;
    expect(pilot.shipUse.map((u) => u.shipTypeID)).toEqual([31, 32, 30]);
    expect(pilot.ships[0]).toBe(31);
    expect(pilot.shipUse.map((u) => u.lossKillID)).toEqual([2, 3, undefined]);
  });

  it('同一种船死几次就几行，各链到自己的击杀；舰种数仍按唯一计', () => {
    const rows = computePilots(
      [
        kill(1, '2026-12-01T18:00:00Z', { ch: 91, a: 2, ship: 10 }, [{ ch: 11, a: 1, ship: 30, dmg: 500 }]),
        kill(5, '2026-12-01T18:05:00Z', { ch: 11, a: 1, ship: 31 }, [{ ch: 91, a: 2, ship: 10, dmg: 10 }], 300),
        kill(2, '2026-12-01T18:01:00Z', { ch: 11, a: 1, ship: 31 }, [{ ch: 91, a: 2, ship: 10, dmg: 10 }], 100),
      ],
      assignment,
    );
    const pilot = rows.get('side-1')!.pilots.find((row) => row.characterID === 11)!;
    expect(pilot.shipUse.map((u) => u.shipTypeID)).toEqual([31, 30]);
    expect(pilot.shipRows.map((r) => [r.shipTypeID, r.killmailID, r.lostValue])).toEqual([
      [31, 2, 100],
      [31, 5, 300],
      [30, undefined, 0],
    ]);
    expect(pilot.shipRows[1]).toMatchObject({ damage: 0, kills: 0, losses: 1 });
  });

  it('船体维度：每种船的人数、伤害、击毁人次、损失次数与价值', () => {
    const ship20 = one.ships.find((s) => s.shipTypeID === 20)!;
    expect(ship20).toMatchObject({
      pilots: 1,
      damage: 300,
      kills: 1,
      losses: 1,
      lostValue: 900,
      points: 1,
    });
    const ship21 = one.ships.find((s) => s.shipTypeID === 21)!;
    expect(ship21).toMatchObject({ losses: 0, lostValue: 0 });
  });
});

describe('逃生舱归属', () => {
  const POD = 670;
  const lose = (id: number, minute: number, ship: number, value = 100) =>
    kill(
      id,
      `2026-12-01T18:${String(minute).padStart(2, '0')}:00Z`,
      { ch: 11, a: 1, ship },
      [{ ch: 91, a: 2, ship: 10, dmg: 10 }],
      value,
    );
  const run = (list: BattleKill[], battleOf?: (id: number) => number) =>
    computePilots(list, assignment, battleOf)
      .get('side-1')!
      .pilots.find((row) => row.characterID === 11)!;
  const rowsOf = (pilot: ReturnType<typeof run>) =>
    pilot.shipRows.map((r) => [r.shipTypeID, r.lostValue, r.pod?.killmailID]);

  it('船和舱：算一种船体，舱并在船那一行，个人合计含舱', () => {
    const pilot = run([lose(1, 0, 30, 500), lose(2, 1, POD, 40)]);
    expect(pilot.ships).toEqual([30]);
    expect(pilot.shipUse).toHaveLength(1);
    expect(rowsOf(pilot)).toEqual([[30, 500, 2]]);
    expect(pilot.lostValue).toBe(540);
    expect(pilot.losses).toBe(2);
    expect(mainPod(pilot)?.value).toBe(40);
  });

  it('只丢了舱：舱单独一行，主图标是舱；开着船出过手的话主图标是船', () => {
    expect(rowsOf(run([lose(1, 0, POD)]))).toEqual([[POD, 100, undefined]]);
    const flew = run([
      kill(1, '2026-12-01T18:00:00Z', { ch: 91, a: 2, ship: 10 }, [
        { ch: 11, a: 1, ship: 30, dmg: 5 },
      ]),
      lose(2, 1, POD),
    ]);
    expect(flew.ships).toEqual([30, POD]);
    expect(mainPod(flew)).toBeUndefined();
  });

  it('连丢两个舱：第二个单独一行，算两种船体', () => {
    const pilot = run([lose(1, 0, 30), lose(2, 1, POD, 40), lose(3, 2, POD, 50)]);
    expect(pilot.shipUse.map((u) => u.shipTypeID)).toEqual([30, POD]);
    expect(pilot.shipUse[1]).toMatchObject({ losses: 1, lostValue: 50, lossKillID: 3 });
    expect(rowsOf(pilot)).toEqual([
      [30, 100, 2],
      [POD, 50, undefined],
    ]);
  });

  it('两艘船后一个舱：并到后一艘；船型合计仍记着舱的损失', () => {
    const list = [lose(1, 0, 30), lose(2, 1, 31), lose(3, 2, POD)];
    const pilot = run(list);
    expect(rowsOf(pilot)).toEqual([
      [30, 100, undefined],
      [31, 100, 3],
    ]);
    const ships = computePilots(list, assignment).get('side-1')!.ships;
    expect(ships.find((s) => s.shipTypeID === POD)).toMatchObject({ losses: 1 });
  });

  it('船在第一场、舱在第二场：不并', () => {
    const pilot = run([lose(1, 0, 30), lose(2, 1, POD)], (id) => id);
    expect(pilot.shipUse.map((u) => u.shipTypeID)).toEqual([30, POD]);
    expect(rowsOf(pilot)).toEqual([
      [30, 100, undefined],
      [POD, 100, undefined],
    ]);
  });
});
