import { describe, expect, it } from 'vitest';
import type { BattleKillmail } from '@/core/capabilities/kills/types';
import { aggregateEntityHeat } from '../entityHeat';

const kill = (id: number, system: number, victimCorp: number, attackerCorps: number[]) =>
  ({
    killmailID: id,
    solarSystemID: system,
    victim: { corporationID: victimCorp },
    attackers: attackerCorps.map((corporationID) => ({ corporationID })),
  }) as unknown as BattleKillmail;

describe('aggregateEntityHeat', () => {
  const ref = { kind: 'corporation', id: 7 } as const;

  it('按星系分开数击杀和损失', () => {
    const map = aggregateEntityHeat(
      [kill(1, 100, 1, [7]), kill(2, 100, 7, [1]), kill(3, 200, 1, [7, 7]), kill(4, 200, 9, [8])],
      ref,
    );
    expect(map.get(100)).toEqual({ kills: 1, losses: 1 });
    expect(map.get(200)).toEqual({ kills: 1, losses: 0 });
    expect(map.size).toBe(2);
  });

  it('同一封击杀重复出现只计一次', () => {
    const map = aggregateEntityHeat([kill(1, 100, 1, [7]), kill(1, 100, 1, [7])], ref);
    expect(map.get(100)).toEqual({ kills: 1, losses: 0 });
  });
});
