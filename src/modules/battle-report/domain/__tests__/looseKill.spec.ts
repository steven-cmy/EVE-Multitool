import { describe, expect, it } from 'vitest';
import { leftoverIsolated, mergeBattles } from '../battle';
import { clusterEngagements } from '../engagement';
import type { BattleEnv } from '../env';
import { computeSideStats } from '../stats';
import { clusterSides } from '../sides';
import type { BattleKill } from '../types';
import { corpusTopology } from './corpus';
import { crew, kill, plainEnv } from './helpers';

const FORTIZAR = 35833;
const env: BattleEnv = { ...plainEnv, nonPilotTypeIDs: new Set([FORTIZAR]) };

const judge = (kills: BattleKill[]) => {
  const { engagements, isolated } = clusterEngagements(kills, { env });
  const battles = mergeBattles(engagements, corpusTopology(), { env }, isolated);
  return { battles, isolated: leftoverIsolated(isolated, battles) };
};

const fight = () => [
  kill(0, { a: 2, ch: 20 }, crew(1, 10, 3)),
  kill(2, { a: 1, ch: 10 }, crew(2, 20, 3)),
];
/** 同星系另一处，离主战场一亿公里 */
const far = { position: { x: 1e11, y: 0, z: 0 } };
const ids = (kills: BattleKill[]) => kills.map((k) => k.killmailID);

describe('同伙在星系另一处的击杀', () => {
  it('有本场飞行员出手、在时间范围内的单封并入，不改起止时间', () => {
    const away = kill(6, { a: 3, ch: 30 }, [{ a: 1, ch: 11 }], far);
    const { battles, isolated } = judge([...fight(), away]);
    expect(battles).toHaveLength(1);
    expect(ids(battles[0]!.kills)).toContain(away.killmailID);
    expect(battles[0]!.endedAt).toBe(fight()[1]!.time);
    expect(isolated).toEqual([]);
  });

  it('超过 5 分钟、别的星系、出手的人没出现过的不并', () => {
    const late = kill(20, { a: 3, ch: 30 }, [{ a: 1, ch: 11 }], far);
    const elsewhere = kill(1, { a: 3, ch: 31 }, [{ a: 1, ch: 11 }], {
      solarSystemID: 30_000_002,
    });
    const stranger = kill(1, { a: 4, ch: 32 }, [{ a: 1, ch: 99 }], {
      position: { x: -1e11, y: 0, z: 0 },
    });
    const { battles, isolated } = judge([...fight(), late, elsewhere, stranger]);
    expect(battles[0]!.kills).toHaveLength(2);
    expect(isolated).toHaveLength(3);
  });
});

describe('单封自成一场时也并', () => {
  it('和单封入口一样按 1 封成遭遇时，同伙的单封照样并入', () => {
    const away = kill(6, { a: 3, ch: 30 }, [{ a: 1, ch: 11 }], far);
    const { engagements, isolated } = clusterEngagements([...fight(), away], { env, minKills: 1 });
    const battles = mergeBattles(engagements, corpusTopology(), { env }, isolated);
    expect(battles.map((b) => b.kills.length)).toEqual([3]);
  });
});

describe('只有建筑动手的击杀', () => {
  const fort = (alliance: number) => [{ a: alliance, ship: FORTIZAR }];

  it('建筑属于参战方时并入本场，记那一方的击杀，不算飞行员', () => {
    const shots = [3, 4].map((m) => kill(m, { a: 2, ch: 40 + m }, fort(1), far));
    const { battles } = judge([...fight(), ...shots]);
    expect(battles).toHaveLength(1);
    expect(battles[0]!.kills).toHaveLength(4);
    const { assignment } = clusterSides(battles[0]!.kills, { env });
    const owner = computeSideStats(battles[0]!.kills, assignment).get(assignment.get('a:1')!)!;
    expect(owner).toMatchObject({ kills: 3, pilots: 3 });
  });

  it('建筑不属于任何参战方时保持原样', () => {
    const shots = [3, 4].map((m) => kill(m, { a: 4, ch: 40 + m }, fort(5), far));
    const { battles } = judge([...fight(), ...shots]);
    expect(battles.map((b) => b.kills.length).sort()).toEqual([2, 2]);
  });
});
