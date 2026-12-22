import { afterEach, describe, expect, it } from 'vitest';
import { discoverAll, type KillSource } from '../discover';
import { clusterEngagements } from '../engagement';
import { battleEnv } from '../env';
import { normalizeKills } from '../normalize';
import { partyKeyOf } from '../sides';
import { expandBattles } from '../track';
import type { BattleKill, BattleKillmail } from '../types';
import { corpusTopology, loadCorpus } from './corpus';
import { crew, engagementOf, kill } from './helpers';
import npcRun from './fixtures/npc-run.json';
import infight from './fixtures/rematch-infight.json';
import pair from './fixtures/rematch-pair.json';

/** 用语料当击杀源：按星系、联盟、军团查一个时间窗口 */
const corpusSource = (id: string): KillSource => {
  const all = loadCorpus(id);
  const prefix = { allianceID: 'a', corporationID: 'c' } as Record<string, string>;
  return {
    getKillmails: async () => [],
    getWindow: async (entity, from, to) =>
      all.filter((kill) => {
        const at = Date.parse(kill.time);
        if (at < from || at > to) return false;
        if (entity.type === 'systemID') return kill.solarSystemID === entity.id;
        const key = `${prefix[entity.type]}:${entity.id}`;
        return [kill.victim, ...kill.attackers].some((who) => partyKeyOf(who) === key);
      }),
  };
};

/** 和界面的单封入口同一条路：先查起点星系前后一段，再扩展成战斗 */
const fromSingleKill = async (corpus: string, killID: number) => {
  const source = corpusSource(corpus);
  const start = loadCorpus(corpus).find((kill) => kill.killmailID === killID)!;
  const found = await discoverAll(source, [
    { systemID: start.solarSystemID, atMs: Date.parse(start.time), focusKillID: killID },
  ]);
  const engagement = found.engagements.find((e) => e.kills.some((k) => k.killmailID === killID));
  const kills = engagement?.kills ?? [start];
  const expanded = await expandBattles(
    source,
    {
      seed: {
        id: killID,
        level: 'engagement',
        solarSystemID: start.solarSystemID,
        startedAt: kills[0]!.time,
        endedAt: kills[kills.length - 1]!.time,
        kills,
      } as never,
      kills,
      marginMs: 30 * 60_000,
      focusKillID: killID,
      focusKillIDs: [killID],
      systemKills: found.kills,
    },
    async () => corpusTopology(),
  );
  return expanded.battles.find((b) => b.kills.some((k) => k.killmailID === killID))!;
};

describe('单封入口按势力扩展', () => {
  afterEach(() => battleEnv.setFactionWarfare(undefined));

  it('c16 Amamake 19:48：从其中任一封进去都是同一场 49 封', async () => {
    battleEnv.setFactionWarfare({
      wars: [
        [500_003, 500_002],
        [500_001, 500_004],
      ],
      militia: {},
    });
    const first = await fromSingleKill('c16', 140287324);
    expect(first.kills).toHaveLength(49);
    for (const id of [140287661, 140288089]) {
      const battle = await fromSingleKill('c16', id);
      expect(battle.kills.map((k) => k.killmailID)).toEqual(first.kills.map((k) => k.killmailID));
    }
  }, 30_000);

  it('没有敌对关系数据时也和区间查询一致', async () => {
    expect((await fromSingleKill('c16', 140287324)).kills.length).toBe(43);
  });
});

/** 按星系和时间过滤的击杀源；按联盟/军团查什么都查不到 */
const listSource = (all: BattleKill[]): KillSource => ({
  getKillmails: async () => [],
  getWindow: async (entity, from, to) =>
    all.filter((kill) => {
      const at = Date.parse(kill.time);
      return (
        entity.type === 'systemID' && kill.solarSystemID === entity.id && at >= from && at <= to
      );
    }),
});

/** 和界面一样：`engagement` 是起点那处交火里的击杀 */
const entryOf = async (all: BattleKill[], killID: number, engagement?: BattleKill[]) => {
  const start = all.find((kill) => kill.killmailID === killID)!;
  const seeds = engagement ?? [start];
  const expanded = await expandBattles(
    listSource(all),
    {
      seed: {
        id: killID,
        level: 'engagement',
        solarSystemID: start.solarSystemID,
        startedAt: start.time,
        endedAt: start.time,
        kills: seeds,
      } as never,
      kills: seeds,
      marginMs: 30 * 60_000,
      focusKillID: killID,
      focusKillIDs: [killID],
    },
    async () => corpusTopology(),
  );
  return expanded.battles
    .find((b) => b.kills.some((k) => k.killmailID === killID))!
    .kills.map((k) => k.killmailID);
};

describe('单封入口的纯 NPC 击杀', () => {
  const run = normalizeKills(npcRun as BattleKillmail[]);

  it('从任一封进去都扩展到整场 8 封', async () => {
    const ids = run.map((kill) => kill.killmailID);
    expect(ids).toHaveLength(8);
    for (const id of ids) expect(await entryOf(run, id)).toEqual(ids);
  });

  it('不会被收进同一受害方的玩家战斗', async () => {
    const first = run[0]!;
    const player = (killmailID: number, minutes: number): BattleKill => ({
      ...first,
      killmailID,
      time: new Date(Date.parse(first.time) + minutes * 60_000).toISOString(),
      attackers: [{ characterID: 1, corporationID: 98_000_001, damageDone: 1, finalBlow: true }],
    });
    // 两小时前同一受害方的一场玩家战斗
    const fight = [player(1, -121), player(2, -120)];
    expect(await entryOf([...fight, ...run], 1, fight)).toEqual([1, 2]);
    expect(await entryOf([...fight, ...run], first.killmailID)).toEqual(
      run.map((kill) => kill.killmailID),
    );
  });
});

describe('单封入口的续战', () => {
  /** 按星系、联盟、军团查时间窗口；起点是那处交火里的全部击杀 */
  const run = async (raw: BattleKillmail[], seedID: number) => {
    const all = normalizeKills(raw);
    const source: KillSource = {
      getKillmails: async () => [],
      getWindow: async (entity, from, to) =>
        all.filter((kill) => {
          const at = Date.parse(kill.time);
          if (at < from || at > to) return false;
          if (entity.type === 'systemID') return kill.solarSystemID === entity.id;
          const key = `${entity.type === 'allianceID' ? 'a' : 'c'}:${entity.id}`;
          return [kill.victim, ...kill.attackers].some((who) => partyKeyOf(who) === key);
        }),
    };
    // 内部击杀不在遭遇里：和页面一样，给它一个只含自己的起点
    const seed =
      clusterEngagements(all, { minKills: 1 }).engagements.find((e) =>
        e.kills.some((kill) => kill.killmailID === seedID),
      ) ?? engagementOf(all.filter((kill) => kill.killmailID === seedID) as BattleKill[]);
    const expanded = await expandBattles(
      source,
      {
        seed: { ...seed, level: 'engagement' } as never,
        kills: seed.kills,
        marginMs: 30 * 60_000,
        focusKillID: seedID,
        focusKillIDs: [seedID],
      },
      async () => corpusTopology(),
    );
    const battle = expanded.battles.find((b) => b.kills.some((k) => k.killmailID === seedID));
    return {
      seed: seed.kills.length,
      all: all.map((k) => k.killmailID),
      battle: battle?.kills.map((k) => k.killmailID),
    };
  };

  it('同一对隔 12 分钟算一场', async () => {
    const result = await run(pair as BattleKillmail[], 140150468);
    expect(result.seed).toBeLessThan(result.all.length);
    expect(result.battle).toEqual(result.all);
  });

  it('同一联盟内部互打单独成内部战斗', async () => {
    const result = await run(infight as BattleKillmail[], 140002235);
    expect(result.battle).toEqual(result.all);
  });
});

describe('从内部击杀进来', () => {
  it('挂得上真实战斗时照常给出那场战斗', async () => {
    const fight = [
      kill(0, { a: 2, ch: 20 }, crew(1, 10, 3)),
      kill(2, { a: 1, ch: 10 }, crew(2, 20, 3)),
    ];
    const awox = kill(4, { a: 1, ch: 11 }, crew(1, 10, 1));
    const all = [...fight, awox];
    const source: KillSource = {
      getKillmails: async () => [],
      getWindow: async (_entity, from, to) =>
        all.filter((k) => Date.parse(k.time) >= from && Date.parse(k.time) <= to),
    };
    const expanded = await expandBattles(
      source,
      {
        seed: { ...engagementOf([awox]), level: 'engagement' } as never,
        kills: [awox],
        marginMs: 30 * 60_000,
        focusKillID: awox.killmailID,
        focusKillIDs: [awox.killmailID],
      },
      async () => corpusTopology(),
    );
    expect(expanded.battles).toHaveLength(1);
    expect(expanded.battles[0]!.kills.map((k) => k.killmailID)).toEqual(
      all.map((k) => k.killmailID),
    );
    expect(expanded.selectedID).toBe(expanded.battles[0]!.id);
  });
});
