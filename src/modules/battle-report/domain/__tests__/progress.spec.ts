import { describe, expect, it, vi } from 'vitest';
import { discoverRange, type KillSource } from '../discover';
import { expandBattles } from '../track';
import { ensureKillValues, setKillPrices } from '../killValue';
import { buildTopology } from '../topology';
import { clusterEngagements } from '../engagement';
import type { ProgressInfo, ProgressStage } from '../progress';
import type { BattleKillmail } from '../types';
import { T0, MINUTE, crew, kill } from './helpers';

vi.mock('@/core/capabilities/prices', () => ({
  getMarketSource: () => ({ capabilities: { batchStats: true } }),
  getReferencePrices: async () => new Map(),
  getMarketStatsBatch: async (
    _location: unknown,
    types: number[],
    onProgress?: (done: number, total: number) => void,
  ) => {
    onProgress?.(1, types.length);
    return new Map();
  },
}));

const kills = [
  kill(0, { a: 1, ch: 1 }, crew(2, 100, 3)),
  kill(1, { a: 2, ch: 100 }, crew(1, 1, 3)),
  kill(2, { a: 1, ch: 2 }, crew(2, 100, 3)),
];

/** 整段窗口一次给全的假数据源 */
const source: KillSource = {
  getKillmails: async () => [],
  getWindow: async (entity) =>
    entity.type === 'systemID' && entity.id !== 30_000_001 ? [] : [...kills],
};

/** 同一阶段里 done 不减、不超过 total */
const check = (seen: ProgressInfo[]) => {
  const last = new Map<ProgressStage, number>();
  for (const info of seen) {
    expect(info.done).toBeGreaterThanOrEqual(last.get(info.stage) ?? 0);
    if (info.total !== undefined) expect(info.done).toBeLessThanOrEqual(info.total);
    last.set(info.stage, info.done);
  }
};

describe('进度回调', () => {
  it('区间查询按星系报，击杀数累计', async () => {
    const seen: ProgressInfo[] = [];
    await discoverRange(source, [30_000_001, 30_000_002], T0, T0 + 60 * MINUTE, (info) =>
      seen.push(info),
    );
    const windows = seen.filter((info) => info.stage === 'window');
    expect(windows.map((info) => [info.done, info.total, info.kills])).toEqual([
      [1, 2, 0],
      [2, 2, 3],
    ]);
    check(seen);
  });

  it('展开战斗时报读取和追踪', async () => {
    const seed = clusterEngagements(kills, { minKills: 1 }).engagements[0]!;
    const seen: ProgressInfo[] = [];
    await expandBattles(
      source,
      {
        seed: { ...seed, level: 'engagement' } as never,
        kills: seed.kills,
        marginMs: 30 * MINUTE,
        now: T0 + 24 * 3600_000,
        onProgress: (info) => seen.push(info),
      },
      async () => buildTopology({ graph: new Map(), positions: new Map(), security: new Map() }),
    );
    expect(seen.some((info) => info.stage === 'window')).toBe(true);
    expect(seen.filter((info) => info.stage === 'track').length).toBeGreaterThan(0);
    check(seen.filter((info) => info.stage === 'track'));
  });

  it('估价报要查价的物品数', async () => {
    setKillPrices(new Map());
    const mails: BattleKillmail[] = [{ ...kills[0]!, zkb: undefined, items: [{ typeID: 34, quantity: 1 }] }];
    const seen: ProgressInfo[] = [];
    await ensureKillValues(mails, (info) => seen.push(info));
    expect(seen.map((info) => [info.stage, info.done, info.total, info.kills])).toEqual([
      ['values', 0, 2, 1],
      ['values', 1, 2, 1],
      ['values', 2, 2, 1],
    ]);
    check(seen);
  });
});
