import { describe, expect, it } from 'vitest';
import type { BattleUnit } from '../analysis';
import { clusterSides, partyKeyOf } from '../sides';
import { bigBattles, CORPUS_IDS, corpusEnv, runCorpus, type CorpusResult } from './corpus';

/** 语料夹具：12-15 收集的 30 场真实击杀，用真实星门图和坐标跑完整的 遭遇 → 战斗 → 相似分组。时间都是 UTC */

const cache = new Map<string, CorpusResult>();
const run = (id: string): CorpusResult => {
  let result = cache.get(id);
  if (!result) {
    result = runCorpus(id);
    cache.set(id, result);
  }
  return result;
};

const hhmm = (battle: BattleUnit) => battle.startedAt.slice(11, 16);
const endHhmm = (battle: BattleUnit) => battle.endedAt.slice(11, 16);

/** 指定开始时间（HH:MM）的战斗，击杀数 >= 3；多个时取击杀最多的 */
const battleAt = (id: string, start: string): BattleUnit => {
  const found = bigBattles(run(id).battles)
    .filter((battle) => hhmm(battle) === start)
    .sort((a, b) => b.kills.length - a.kills.length);
  expect(found.length, `${id} ${start} 开始的战斗`).toBeGreaterThan(0);
  return found[0]!;
};

const sameGroup = (id: string, ...battles: BattleUnit[]) =>
  run(id).similar.some((group) => battles.every((battle) => group.battleIds.includes(battle.id)));

describe('语料：战斗判定（V2）', () => {
  it('1. c01 J105433 撤退整队后再打：一场 40 封，01:45 到 03:10', () => {
    const battles = bigBattles(run('c01').battles);
    expect(battles).toHaveLength(1);
    expect(battles[0]!.kills).toHaveLength(40);
    expect(hhmm(battles[0]!)).toBe('01:45');
    expect(endHhmm(battles[0]!)).toBe('03:10');
  });

  it('2. c02 Siseide：03:16 起一场 81 封到 04:50，03:50 和 04:35 两段都在里面', () => {
    const battle = battleAt('c02', '03:16');
    expect(battle.kills).toHaveLength(81);
    expect(endHhmm(battle)).toBe('04:50');
    const times = battle.kills.map((kill) => kill.time.slice(11, 16));
    expect(times.some((t) => t >= '03:50' && t < '03:55')).toBe(true);
    expect(times.some((t) => t >= '04:35' && t < '04:40')).toBe(true);
  });

  it('3. c04：18:59 起 14 封（含 19:36 补刀），20:01 的 2 封不在里面', () => {
    const battle = battleAt('c04', '18:59');
    expect(battle.kills).toHaveLength(14);
    expect(battle.kills.some((kill) => kill.time.slice(11, 16) >= '20:00')).toBe(false);
  });

  it('4. c06 Amamake：23:50 起 17 封；02:13 起 27 封并与 03:49、04:21 同组', () => {
    const first = battleAt('c06', '23:50');
    expect(first.kills).toHaveLength(17);
    expect(endHhmm(first)).toBe('00:25');
    const main = battleAt('c06', '02:13');
    expect(main.kills).toHaveLength(27);
    expect(endHhmm(main)).toBe('03:11');
    expect(sameGroup('c06', main, battleAt('c06', '03:49'), battleAt('c06', '04:21'))).toBe(true);
  });

  it('5. c12：19:10 到 19:53 的大战正好 382 封，16:14 开始的那场 8 封', () => {
    const battle = battleAt('c12', '19:10');
    expect(battle.kills).toHaveLength(382);
    expect(endHhmm(battle)).toBe('19:53');
    expect(battle.kills.some((kill) => kill.killmailID === 140504079)).toBe(true);
    const militia = battleAt('c12', '16:14');
    expect(militia.kills).toHaveLength(8);
    const { assignment } = clusterSides(militia.kills, { env: corpusEnv });
    const sideOfCorp = (corporationID: number) => {
      const who = militia.kills
        .flatMap((kill) => [kill.victim, ...kill.attackers])
        .find((entry) => entry.corporationID === corporationID)!;
      return assignment.get(partyKeyOf(who)!);
    };
    const caldari = [98631060, 98399497, 98832942, 98520878].map(sideOfCorp);
    expect(new Set(caldari).size).toBe(1);
    expect(sideOfCorp(1000181)).toBe(sideOfCorp(98715717));
    expect(sideOfCorp(1000181)).not.toBe(caldari[0]);
  });

  it('6. c13：00:38 到 01:58 是同一场共 501 封', () => {
    const battles = bigBattles(run('c13').battles);
    expect(battles).toHaveLength(1);
    expect(battles[0]!.kills).toHaveLength(501);
    expect(hhmm(battles[0]!)).toBe('00:38');
    expect(endHhmm(battles[0]!)).toBe('01:58');
  });

  it('7. c14：19:19 到 20:55 是一场 314 封，21:17 的 5 封单独一场', () => {
    const main = battleAt('c14', '19:19');
    expect(main.kills).toHaveLength(314);
    expect(endHhmm(main)).toBe('20:55');
    expect(battleAt('c14', '21:17').kills).toHaveLength(5);
    expect(run('c14').similar).toEqual([]);
  });

  it('8. c03：20:35 和 22:17 两场，同在一个相似组', () => {
    const a = battleAt('c03', '20:35');
    const b = battleAt('c03', '22:17');
    expect(a.id).not.toBe(b.id);
    expect(sameGroup('c03', a, b)).toBe(true);
  });

  it('9. c10：09:25 起跨 5 个星系共 27 封，和 12:16 起的 12 封同组', () => {
    const battle = battleAt('c10', '09:25');
    expect(battle.kills).toHaveLength(27);
    expect(battle.systems).toHaveLength(5);
    const later = battleAt('c10', '12:16');
    expect(later.kills).toHaveLength(12);
    expect(sameGroup('c10', battle, later)).toBe(true);
  });

  it('10. c20：15:22 的 117 封和 18:48 的 29 封是两场，在同一个相似组', () => {
    // 之前那几封建筑击杀和后面的大战没有混战连续性，仍单独成单元
    const a = battleAt('c20', '15:22');
    const b = battleAt('c20', '18:48');
    expect(a.kills).toHaveLength(117);
    expect(b.kills).toHaveLength(29);
    expect(endHhmm(b)).toBe('19:24');
    expect(sameGroup('c20', a, b)).toBe(true);
  });

  it('11. c16 Amamake 一整天背景击杀：一个相似组，19:48 的 36 封和 20:52 的 18 封', () => {
    expect(run('c16').similar).toHaveLength(1);
    const a = battleAt('c16', '19:48');
    const b = battleAt('c16', '20:52');
    expect([a.kills.length, b.kills.length]).toEqual([36, 18]);
    expect(sameGroup('c16', a, b)).toBe(true);
  });

  it('12. c08：30005196 的大战不含任何 Jita 的击杀，也和 Jita 的战斗不同组；Jita 的 7 场同组', () => {
    const big = bigBattles(run('c08').battles).filter((battle) => battle.kills.length > 100);
    expect(big).toHaveLength(1);
    expect(hhmm(big[0]!)).toBe('02:56');
    expect(big[0]!.kills).toHaveLength(197);
    expect(big[0]!.kills.every((kill) => kill.solarSystemID !== 30_000_142)).toBe(true);
    const jita = bigBattles(run('c08').battles).filter((battle) =>
      battle.kills.every((kill) => kill.solarSystemID === 30_000_142),
    );
    expect(jita.length).toBeGreaterThanOrEqual(7);
    const groups = run('c08').similar;
    expect(groups.some((group) => group.battleIds.includes(big[0]!.id))).toBe(false);
    expect(groups.some((group) => group.battleIds.length === 7)).toBe(true);
  });

  it('13. c09：01:53 起跨 3 个星系共 32 封（星门游荡）', () => {
    const battle = battleAt('c09', '01:53');
    expect(battle.kills).toHaveLength(32);
    expect(battle.systems).toHaveLength(3);
  });

  it('14. c11：19:42 到 20:51 一场 51 封；20:37 起跨 2 个星系共 19 封，20:27 那 2 封单独', () => {
    const main = battleAt('c11', '19:42');
    expect(main.kills).toHaveLength(51);
    expect(endHhmm(main)).toBe('20:51');
    const chase = battleAt('c11', '20:37');
    expect(chase.kills).toHaveLength(19);
    expect(chase.systems).toHaveLength(2);
    const before = run('c11').battles.find((battle) => hhmm(battle) === '20:27')!;
    expect(before.kills).toHaveLength(2);
  });

  it('15. c07：01:18 起跨 2 个虫洞星系共 11 封，49 分钟后那一封单独', () => {
    const battle = battleAt('c07', '01:18');
    expect(battle.kills).toHaveLength(11);
    expect(battle.systems).toHaveLength(2);
    expect(run('c07').isolated.some((kill) => kill.time.slice(11, 16) === '02:54')).toBe(true);
  });
});

/**
 * 全量快照：每场语料的 `battles`（击杀数 >= 3 的战斗数）和 `similar`（每个相似组的战斗数）。
 * 预期表来自统筹用同样规则的复算。
 */
const PLAN: Record<string, { battles: number; similar: number[] }> = {
  c01: { battles: 1, similar: [] },
  c02: { battles: 3, similar: [2] },
  c03: { battles: 3, similar: [2] },
  c04: { battles: 1, similar: [] },
  c05: { battles: 9, similar: [] },
  c06: { battles: 9, similar: [3] },
  c07: { battles: 1, similar: [] },
  c08: { battles: 13, similar: [7] },
  c09: { battles: 2, similar: [] },
  c10: { battles: 2, similar: [2] },
  c11: { battles: 3, similar: [] },
  c12: { battles: 8, similar: [2, 2] },
  c13: { battles: 1, similar: [] },
  c14: { battles: 2, similar: [] },
  c15: { battles: 1, similar: [] },
  c16: { battles: 16, similar: [2] },
  c17: { battles: 4, similar: [4] },
  c18: { battles: 4, similar: [3] },
  c19: { battles: 6, similar: [] },
  c20: { battles: 2, similar: [2] },
  c21: { battles: 2, similar: [] },
  c22: { battles: 3, similar: [] },
  c23: { battles: 8, similar: [4, 2] },
  c24: { battles: 3, similar: [2] },
  c25: { battles: 3, similar: [2] },
  c26: { battles: 4, similar: [] },
  c27: { battles: 0, similar: [] },
  c28: { battles: 1, similar: [] },
  c29: { battles: 2, similar: [] },
  c30: { battles: 3, similar: [3] },
};

describe('语料：全量快照（V3）', () => {
  it('c16 20:24 前后的单方击杀按同样两方续战并进 19:48 那场', () => {
    const battle = battleAt('c16', '19:48');
    const ids = new Set(battle.kills.map((k) => k.killmailID));
    for (const id of [140287980, 140288010, 140287986, 140288233]) expect(ids.has(id)).toBe(true);
  });

  it.each(CORPUS_IDS)('%s', (id) => {
    const plan = PLAN[id]!;
    const result = run(id);
    expect(bigBattles(result.battles)).toHaveLength(plan.battles);
    expect(result.similar.map((group) => group.battleIds.length)).toEqual(plan.similar);
  });
});
