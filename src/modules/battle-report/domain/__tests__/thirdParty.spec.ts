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
   * 已知问题（140249338）：Renarelle 里加达里民兵和另一拨人各打盖伦特，是第三方；合成一场后
   * “两方相同”按全部阵营的合集判断，Deven 的战斗因此连了上来。应约 19–21 封，目前是 33。
   * 第三方规则另行修改时这里的预期要跟着改。
   */
  it('已知问题：第三方让 Renarelle 的击杀并进 Deven 的战斗，现在是 33 封', () => {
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
    expect(battle.kills).toHaveLength(33);
  });
});
