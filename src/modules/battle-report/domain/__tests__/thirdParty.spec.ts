import { afterAll, describe, expect, it } from 'vitest';
import { mergeBattles } from '../battle';
import { clusterEngagements } from '../engagement';
import { battleEnv } from '../env';
import { normalizeKills } from '../normalize';
import { buildTopology } from '../topology';
import type { BattleKillmail } from '../types';
import fixture from './fixtures/third-party-bridge.json';

describe('跨星系连接里的第三方', () => {
  afterAll(() => battleEnv.setFactionWarfare(undefined));

  /**
   * 140249338：Renarelle 里加达里民兵和另一拨人各打盖伦特，是第三方；按「两拨打过」判断后，
   * Renarelle 的击杀不再并进 Deven 的战斗。
   */
  it('第三方不把 Renarelle 的击杀带进 Deven 的战斗，18 封', () => {
    battleEnv.setFactionWarfare({
      wars: [
        [500_003, 500_002],
        [500_001, 500_004],
        [500_011, 500_003],
        [500_011, 500_002],
        [500_010, 500_001],
        [500_010, 500_004],
      ],
      militia: {},
    });
    const graph = new Map<number, number[]>();
    for (const [a, b] of fixture.gates as [number, number][]) {
      graph.set(a, [...(graph.get(a) ?? []), b]);
      graph.set(b, [...(graph.get(b) ?? []), a]);
    }
    const topology = buildTopology({
      graph,
      positions: new Map(
        (fixture.positions as [number, number, number, number][]).map(([id, x, y, z]) => [
          id,
          [x, y, z] as const,
        ]),
      ),
      security: new Map(fixture.security as [number, number][]),
    });
    const kills = normalizeKills(fixture.kills as BattleKillmail[]);
    const battles = mergeBattles(clusterEngagements(kills, { minKills: 1 }).engagements, topology);
    const battle = battles.find((b) => b.kills.some((k) => k.killmailID === 140249338))!;
    expect(battle.kills).toHaveLength(18);
  });
});
