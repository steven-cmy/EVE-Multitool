import { afterEach, describe, expect, it } from 'vitest';
import { discoverAll, type KillSource } from '../discover';
import { battleEnv } from '../env';
import { partyKeyOf } from '../sides';
import { expandBattles } from '../track';
import { corpusTopology, loadCorpus } from './corpus';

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

  it('c16 Amamake 19:48：从其中任一封进去都是同一场 36 封', async () => {
    battleEnv.setFactionWarfare({
      wars: [
        [500_003, 500_002],
        [500_001, 500_004],
      ],
      militia: {},
    });
    const first = await fromSingleKill('c16', 140287324);
    expect(first.kills).toHaveLength(36);
    for (const id of [140287661, 140288089]) {
      const battle = await fromSingleKill('c16', id);
      expect(battle.kills.map((k) => k.killmailID)).toEqual(first.kills.map((k) => k.killmailID));
    }
  });

  it('没有敌对关系数据时不变', async () => {
    expect((await fromSingleKill('c16', 140287324)).kills.length).toBeLessThan(10);
  });
});
