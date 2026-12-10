import { describe, expect, it } from 'vitest';
import { normalizeKills } from '../normalize';
import { estimateShipValue, needsEstimate, setShipValues } from '../shipValue';
import type { BattleKillmail } from '../types';

const kill = (id: number, ship: number, totalValue?: number): BattleKillmail => ({
  killmailID: id,
  hash: '',
  time: '2026-12-07T10:00:00Z',
  solarSystemID: 1,
  zkb: totalValue === undefined ? undefined : { totalValue, points: 1, npc: false, solo: false, awox: false, labels: [] },
  victim: { shipTypeID: ship, damageTaken: 1 },
  attackers: [],
});

describe('没有 zkb 的击杀估价', () => {
  it('有 zkb 用 zkb 的总价，没有就用舰体平均价，估不出是 0', () => {
    setShipValues(new Map([[587, 400_000]]));
    const [withZkb, estimated, unknown] = normalizeKills([kill(1, 587, 9_000_000), kill(2, 587), kill(3, 999)]);
    expect(withZkb?.iskValue).toBe(9_000_000);
    expect(estimated?.iskValue).toBe(400_000);
    expect(unknown?.iskValue).toBe(0);
    expect(estimateShipValue(587)).toBe(400_000);
  });

  it('只有缺 zkb 的窗口才需要去取价格表', () => {
    expect(needsEstimate([kill(1, 1, 5)])).toBe(false);
    expect(needsEstimate([kill(1, 1, 5), kill(2, 1)])).toBe(true);
  });

  it('调用方仍可以自己给估价函数', () => {
    const [estimated] = normalizeKills([kill(2, 587)], () => 7);
    expect(estimated?.iskValue).toBe(7);
  });
});
