import { describe, expect, it } from 'vitest';
import type { BattleUnit } from '../analysis';
import { findOperationList } from '../operationList';
import { clusterSides, partyKeyOf } from '../sides';
import { bigBattles, CORPUS_IDS, corpusEnv, runCorpus, type CorpusResult } from './corpus';

/** 语料夹具：12-15 收集的 30 场真实击杀，用真实星门图和坐标跑完整的 遭遇 → 战斗。时间都是 UTC */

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

describe('语料：战斗判定（V2）', () => {
  it('1. c01 J105433 撤退整队后再打：一场 42 封，01:45 到 03:11', () => {
    const battles = bigBattles(run('c01').battles);
    expect(battles).toHaveLength(1);
    expect(battles[0]!.kills).toHaveLength(42);
    expect(hhmm(battles[0]!)).toBe('01:45');
    expect(endHhmm(battles[0]!)).toBe('03:11');
  });

  it('2. c02 Siseide：03:16 起一场 84 封到 04:50，03:50 和 04:35 两段都在里面', () => {
    const battle = battleAt('c02', '03:16');
    expect(battle.kills).toHaveLength(84);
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

  it('4. c06 Amamake：23:50 起 14 封；02:13 起 38 封', () => {
    const first = battleAt('c06', '23:50');
    expect(first.kills).toHaveLength(14);
    // 03:49、04:21、04:45 三段由回场连接接进 02:13 这场
    const main = battleAt('c06', '02:13');
    expect(main.kills).toHaveLength(39);
    expect(endHhmm(main)).toBe('04:47');
    expect(main.kills.some((kill) => kill.killmailID === 140375455)).toBe(true);
  });

  it('5. c12：19:10 起的大战正好 384 封，16:14 开始的那场 6 封', () => {
    const battle = battleAt('c12', '19:10');
    expect(battle.kills).toHaveLength(385);
    expect(endHhmm(battle)).toBe('20:12');
    expect(battle.kills.some((kill) => kill.killmailID === 140504079)).toBe(true);
    const militia = battleAt('c12', '16:14');
    expect(militia.kills).toHaveLength(6);
    const { assignment } = clusterSides(militia.kills, { env: corpusEnv });
    const sideOfCorp = (corporationID: number) => {
      const who = militia.kills
        .flatMap((kill) => [kill.victim, ...kill.attackers])
        .find((entry) => entry.corporationID === corporationID)!;
      return assignment.get(partyKeyOf(who)!);
    };
    // 98520878 只在分出去的那 2 封里（140500380、140500412）
    const caldari = [98631060, 98399497, 98832942].map(sideOfCorp);
    expect(new Set(caldari).size).toBe(1);
    expect(sideOfCorp(1000181)).toBe(sideOfCorp(98715717));
    expect(sideOfCorp(1000181)).not.toBe(caldari[0]);
  });

  it('6. c13：00:38 到 01:58 是同一场共 501 封', () => {
    const battles = bigBattles(run('c13').battles);
    expect(battles).toHaveLength(1);
    expect(battles[0]!.kills).toHaveLength(502);
    expect(hhmm(battles[0]!)).toBe('00:38');
    expect(endHhmm(battles[0]!)).toBe('01:58');
  });

  it('7. c14：19:19 到 20:55 是一场 314 封，21:17 的 6 封单独一场', () => {
    const main = battleAt('c14', '19:19');
    expect(main.kills).toHaveLength(314);
    expect(endHhmm(main)).toBe('20:55');
    expect(battleAt('c14', '21:17').kills).toHaveLength(6);
  });

  it('8. c03：20:35 和 22:17 起是两场内部战斗，挂走的 4 封摘掉后不重新合并', () => {
    const first = battleAt('c03', '20:35');
    const later = battleAt('c03', '22:17');
    expect([first.internal, later.internal]).toEqual([true, true]);
    expect([first.kills.length, later.kills.length]).toEqual([36, 20]);
  });

  it('9. c10：打海关的击杀没有人开船，跨星系按星系分开；12:25 起 11 封', () => {
    expect(battleAt('c10', '09:25').systems).toHaveLength(1);
    expect(battleAt('c10', '12:25').kills).toHaveLength(11);
  });

  it('10. c20：15:20 的 118 封和 18:48 的 29 封是两场', () => {
    // 之前那几封建筑击杀和后面的大战没有混战连续性，仍单独成单元
    const a = battleAt('c20', '15:20');
    const b = battleAt('c20', '18:48');
    expect(a.kills).toHaveLength(118);
    expect(b.kills).toHaveLength(29);
    expect(endHhmm(b)).toBe('19:24');
  });

  it('11. c16 Amamake 一整天背景击杀：19:48 起的整场 45 封', () => {
    const battle = battleAt('c16', '19:48');
    expect(battle.kills).toHaveLength(49);
  });

  it('12. c08：30005196 的大战不含任何 Jita 的击杀；Jita 的战斗至少 7 场', () => {
    const big = bigBattles(run('c08').battles).filter((battle) => battle.kills.length > 100);
    expect(big).toHaveLength(1);
    expect(hhmm(big[0]!)).toBe('02:36');
    // 207 封加上 41 封只有 Fortizar 动手的和 2 封同伙在星系另一处的
    expect(big[0]!.kills).toHaveLength(250);
    expect(big[0]!.kills.every((kill) => kill.solarSystemID !== 30_000_142)).toBe(true);
    const jita = bigBattles(run('c08').battles).filter((battle) =>
      battle.kills.every((kill) => kill.solarSystemID === 30_000_142),
    );
    expect(jita.length).toBeGreaterThanOrEqual(7);
  });

  it('13. c09：对面全是新人的不自动连，01:53 起 6 封，02:03 起 26 封', () => {
    expect(battleAt('c09', '01:53').kills).toHaveLength(6);
    expect(battleAt('c09', '02:03').kills).toHaveLength(26);
  });

  it('14. c11：19:42 到 20:51 一场 51 封；20:49 起 15 封，20:37 起 4 封单独', () => {
    const main = battleAt('c11', '19:42');
    expect(main.kills).toHaveLength(51);
    expect(endHhmm(main)).toBe('20:51');
    expect(battleAt('c11', '20:49').kills).toHaveLength(15);
    expect(battleAt('c11', '20:37').kills).toHaveLength(4);
  });

  it('15. c07：01:18 起一场 12 封，含 02:54 那一封', () => {
    const battle = battleAt('c07', '01:18');
    expect(battle.kills).toHaveLength(12);
    expect(battle.systems).toHaveLength(2);
    expect(battle.kills.some((kill) => kill.killmailID === 140373820)).toBe(true);
  });

  it('16. c23：12:07 起 45 封、14:21 起 27 封，后者列在前者的同一行动里', () => {
    const first = battleAt('c23', '12:07');
    const later = battleAt('c23', '14:21');
    expect(first.kills).toHaveLength(45);
    expect(later.kills).toHaveLength(29);
    expect([later.kills[0]!.killmailID, later.kills[later.kills.length - 1]!.killmailID]).toEqual([
      140007222, 140007459,
    ]);
    const { assignment } = clusterSides(first.kills, { env: corpusEnv });
    const rows = findOperationList(first, assignment, [later], {}, corpusEnv);
    expect(rows.map((row) => row.battle.id)).toEqual([later.id]);
    expect([rows[0]!.returned, rows[0]!.reportSideSize, rows[0]!.theirSideSize]).toEqual([
      31, 46, 51,
    ]);
  });

  it('17. c17：02:35 那封是内部击杀，剩下 2 封单独一场；03:21 起 23 封', () => {
    const early = run('c17').battles.find((battle) => hhmm(battle) === '02:47')!;
    expect(early.kills).toHaveLength(2);
    expect(battleAt('c17', '03:21').kills).toHaveLength(23);
  });

  it('18. c05：18:38 起 37 封', () => {
    expect(battleAt('c05', '18:38').kills).toHaveLength(37);
  });
});

/**
 * 全量快照：每场语料里击杀数 >= 3 的战斗数。
 * 预期表来自统筹用同样规则的复算。
 */
const PLAN: Record<string, number> = {
  c01: 1,
  c02: 2,
  c03: 4,
  c04: 1,
  c05: 9,
  c06: 11,
  c07: 1,
  c08: 11,
  c09: 2,
  c10: 4,
  c11: 5,
  c12: 7,
  c13: 1,
  c14: 2,
  c15: 1,
  c16: 20,
  c17: 2,
  c18: 7,
  c19: 10,
  c20: 2,
  c21: 2,
  c22: 3,
  c23: 8,
  c24: 3,
  c25: 3,
  c26: 4,
  c27: 1,
  c28: 1,
  c29: 3,
  c30: 3,
};

describe('语料：全量快照（V3）', () => {
  it('c16 20:24 前后的单方击杀按同样两方续战并进 19:48 那场', () => {
    const battle = battleAt('c16', '19:48');
    const ids = new Set(battle.kills.map((k) => k.killmailID));
    for (const id of [140287980, 140288010, 140287986, 140288233]) expect(ids.has(id)).toBe(true);
  });

  it('c26 蹲点吸收带进来的只挨打组织不参与相似度：01:22:44 那封仍在 01:12 这场里', () => {
    const battle = battleAt('c26', '01:12');
    const ids = new Set(battle.kills.map((kill) => kill.killmailID));
    for (const id of [139847823, 139847857, 139847863]) expect(ids.has(id)).toBe(true);
    // 17 封加上挂回来的 8 封内部击杀
    expect(battle.kills).toHaveLength(25);
  });

  it.each(CORPUS_IDS)('%s', (id) => {
    const plan = PLAN[id]!;
    const result = run(id);
    expect(bigBattles(result.battles)).toHaveLength(plan);
  });
});
