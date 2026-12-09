import { describe, expect, it } from 'vitest';
import { clusterEngagements } from '../engagement';
import { mergeBattles } from '../battle';
import { normalizeKills } from '../normalize';
import { analyzeOperation, coreCharacters, mergeOperations } from '../operation';
import { buildTopology } from '../topology';
import { expandOperations } from '../track';
import type { KillSource } from '../discover';
import type { BattleKillmail } from '../types';

const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);
let nextId = 1000;

/** 我方联盟 1（角色 1..N）对敌方联盟 enemy（角色 enemy*1000+…） */
const ourFight = (
  minutes: number,
  system: number,
  enemy: number,
  ours: number[],
): BattleKillmail[] =>
  ours.map((ch, i) => ({
    killmailID: nextId++,
    hash: 'h',
    time: new Date(T0 + (minutes + i) * 60_000).toISOString(),
    solarSystemID: system,
    position: { x: 0, y: 0, z: 0 },
    zkb: { totalValue: 100, points: 1, npc: false, solo: false, awox: false, labels: [] },
    victim: { allianceID: enemy, characterID: enemy * 1000 + i, shipTypeID: 587, damageTaken: 1 },
    attackers: [
      { allianceID: 1, characterID: ch, shipTypeID: 588, damageDone: 1, finalBlow: true },
    ],
  }));

const topology = buildTopology({ graph: new Map(), positions: new Map(), security: new Map() });
const battlesOf = (kills: BattleKillmail[]) =>
  mergeBattles(clusterEngagements(normalizeKills(kills)).engagements, topology);

const ours = new Set(['a:1']);

describe('mergeOperations', () => {
  it('我方核心重合的几场战斗，对手各不相同，合成一次行动', () => {
    const kills = [
      ...ourFight(0, 1, 2, [1, 2, 3, 4]),
      ...ourFight(60, 5, 3, [2, 3, 4, 5]),
      ...ourFight(150, 9, 4, [3, 4, 5, 6]),
    ];
    const battles = battlesOf(kills);
    expect(battles).toHaveLength(3);
    const operations = mergeOperations(battles, ours);
    expect(operations).toHaveLength(1);
    expect(operations[0]!.level).toBe('operation');
    expect(operations[0]!.children).toHaveLength(3);
    expect(operations[0]!.links!.every((link) => link.kind === 'same-fleet')).toBe(true);
    const analysis = analyzeOperation(operations[0]!, ours);
    // 一个我方 + 三个不同的对手
    expect(analysis.sides.length).toBe(4);
  });

  it('间隔太长、我方核心不重合、总跨度太长都不合并', () => {
    const far = [...ourFight(0, 1, 2, [1, 2, 3, 4]), ...ourFight(200, 5, 3, [1, 2, 3, 4])];
    expect(mergeOperations(battlesOf(far), ours)).toHaveLength(2);

    const different = [...ourFight(0, 1, 2, [1, 2, 3, 4]), ...ourFight(60, 5, 3, [11, 12, 13, 14])];
    expect(mergeOperations(battlesOf(different), ours)).toHaveLength(2);

    const long = [0, 100, 200, 300, 400].flatMap((m, i) => ourFight(m, 1 + i, 2 + i, [1, 2, 3, 4]));
    const operations = mergeOperations(battlesOf(long), ours);
    expect(operations.length).toBeGreaterThan(1);
    for (const op of operations) {
      expect(Date.parse(op.endedAt) - Date.parse(op.startedAt)).toBeLessThanOrEqual(6 * 3_600_000);
    }
  });

  it('没有我方参战的战斗不进行动', () => {
    const other = ourFight(0, 1, 2, [1, 2, 3, 4]).map((kill) => ({
      ...kill,
      attackers: [{ ...kill.attackers[0]!, allianceID: 99 }],
    }));
    expect(mergeOperations(battlesOf(other), ours)).toEqual([]);
    expect(coreCharacters(normalizeKills(other), ours).size).toBe(0);
  });
});

describe('expandOperations', () => {
  it('只跟踪我方，窗口内跨星系的战斗合成行动', async () => {
    const kills = [...ourFight(0, 1, 2, [1, 2, 3, 4]), ...ourFight(60, 5, 3, [2, 3, 4, 5])];
    const asked: string[] = [];
    const source: KillSource = {
      async getKillmails(query) {
        asked.push(`${query.entity.type}:${query.entity.id}`);
        return query.page && query.page > 1 ? [] : [...kills].reverse();
      },
    };
    const seedKills = normalizeKills(kills.slice(0, 4));
    const result = await expandOperations(
      source,
      {
        seed: {
          id: seedKills[0]!.killmailID,
          level: 'engagement',
          systems: [1],
          startedAt: seedKills[0]!.time,
          endedAt: seedKills[3]!.time,
          kills: seedKills,
        },
        ours: ['a:1'],
        marginMs: 3 * 3_600_000,
        now: T0 + 12 * 3_600_000,
      },
      async () => topology,
    );
    expect(asked.every((entity) => entity === 'allianceID:1')).toBe(true);
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0]!.systems).toEqual([1, 5]);
    expect(result.selectedID).toBe(result.operations[0]!.id);
  });
});
