// @vitest-environment node
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { computeStats, type MarketOrder } from '../stats';

/**
 * 跨语言口径夹具：`contracts/testdata/market-stats/*.json` 同时被这里和后端（Rust）的测试读取，
 * 保证两边的统计结果一致。改了 `stats.ts` 的口径后用
 * `UPDATE_MARKET_FIXTURES=1 npx vitest run src/core/capabilities/prices/__tests__/statsFixtures.spec.ts`
 * 重新生成，并同步修改 `server/crates/mod-market/src/stats.rs`。
 */
const dir = fileURLToPath(new URL('../../../../../contracts/testdata/market-stats/', import.meta.url));

interface Case {
  name: string;
  typeId: number;
  stationId?: number;
  orders: MarketOrder[];
}

const order = (
  isBuy: boolean,
  price: number,
  volume: number,
  location = 60003760,
  typeId = 34,
): MarketOrder => ({
  is_buy_order: isBuy,
  price,
  volume_remain: volume,
  location_id: location,
  type_id: typeId,
});

/** 固定种子的伪随机数，保证夹具可复现 */
const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

const randomOrders = (): MarketOrder[] => {
  const next = rng(42);
  const result: MarketOrder[] = [];
  for (let i = 0; i < 300; i++) {
    const isBuy = next() < 0.45;
    const base = isBuy ? 4.5 : 5.5;
    const price = Math.round((base * (0.6 + next() * 0.8)) * 100) / 100;
    const volume = Math.floor(1 + next() * 2_000_000);
    const location = [60003760, 60008494, 60011866, 1044752365771][Math.floor(next() * 4)]!;
    result.push(order(isBuy, price, volume, location));
  }
  return result;
};

const cases: Case[] = [
  { name: 'empty', typeId: 34, orders: [] },
  { name: 'sell-only-odd', typeId: 34, orders: [order(false, 5, 100), order(false, 6, 50), order(false, 7, 10)] },
  { name: 'buy-only-even', typeId: 34, orders: [order(true, 4, 100), order(true, 3, 50), order(true, 2, 10), order(true, 1, 5)] },
  {
    name: 'junk-buy-order-is-trimmed',
    typeId: 34,
    orders: [order(true, 5, 1000), order(true, 0.01, 1_000_000_000), order(false, 6, 1000), order(false, 900, 1_000_000)],
  },
  {
    name: 'station-filter',
    typeId: 34,
    stationId: 60003760,
    orders: [
      order(false, 5, 100, 60003760),
      order(false, 4, 1000, 60008494),
      order(true, 3, 100, 60003760),
      order(true, 3.5, 1000, 60008494),
    ],
  },
  { name: 'station-without-orders', typeId: 34, stationId: 123, orders: [order(false, 5, 100)] },
  { name: 'random-300', typeId: 34, orders: randomOrders() },
  { name: 'random-300-station', typeId: 34, stationId: 60003760, orders: randomOrders() },
];

const stripTime = (stats: ReturnType<typeof computeStats>) => ({ typeId: stats.typeId, buy: stats.buy, sell: stats.sell });

describe('市场统计夹具', () => {
  if (process.env.UPDATE_MARKET_FIXTURES) {
    it('重新生成夹具', () => {
      expect(cases.length).toBeGreaterThan(0);
      mkdirSync(dir, { recursive: true });
      for (const c of cases) {
        const expected = stripTime(computeStats(c.typeId, c.orders, c.stationId));
        writeFileSync(`${dir}${c.name}.json`, `${JSON.stringify({ ...c, expected }, null, 2)}\n`);
      }
    });
    return;
  }

  it('夹具文件和用例一一对应', () => {
    expect(readdirSync(dir).filter((f) => f.endsWith('.json')).sort()).toEqual(cases.map((c) => `${c.name}.json`).sort());
  });

  for (const c of cases) {
    it(`口径不变：${c.name}`, () => {
      const fixture = JSON.parse(readFileSync(`${dir}${c.name}.json`, 'utf8')) as Case & {
        expected: ReturnType<typeof stripTime>;
      };
      expect(stripTime(computeStats(fixture.typeId, fixture.orders, fixture.stationId))).toEqual(fixture.expected);
    });
  }
});
