import { describe, expect, it } from 'vitest';
import type { BattleKillmail } from '../types';
import { normalizeKill } from '../normalize';
import { aggregateSides } from '../aggregate';

const raw: BattleKillmail = {
  killmailID: 1,
  hash: 'abc',
  time: '2026-01-01T00:00:00Z',
  solarSystemID: 30000142,
  victim: { allianceID: 1, corporationID: 10, shipTypeID: 587, damageTaken: 100 },
  attackers: [
    { allianceID: 2, corporationID: 20, shipTypeID: 588, damageDone: 60, finalBlow: false },
    { allianceID: 2, corporationID: 21, shipTypeID: 589, damageDone: 40, finalBlow: true },
  ],
};

describe('BR groundwork', () => {
  it('归一化 killmail 并计算估值', () => {
    const kill = normalizeKill(raw, (ship) => (ship === 587 ? 10_000 : 0));
    expect(kill.iskValue).toBe(10_000);
    expect(kill.attackers).toHaveLength(2);
  });

  it('按 alliance 聚合双方', () => {
    const sides = aggregateSides([normalizeKill(raw, () => 1000)]);
    const victim = sides.find((side) => side.allianceID === 1);
    const attacker = sides.find((side) => side.allianceID === 2);
    expect(victim?.losses).toBe(1);
    expect(victim?.iskLost).toBe(1000);
    expect(attacker?.kills).toBe(1);
    expect(attacker?.damageDone).toBe(100);
  });
});
