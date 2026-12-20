import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MarketOrder } from '@/core/capabilities/prices/stats';
import { buildBook } from '@/modules/market/domain/depth';
import { stationScope } from '@/modules/market/domain/orderScope';
import { walkOrders, type WalkFill } from '../pricing';

/**
 * 和后端 `mod-market/src/walk.rs` 共用的夹具：同一批订单、数量、空间站，
 * `filled`、`short` 必须完全相等，`total`、`average` 相对误差 ≤ 1e-9。
 */
interface Fixture {
  name: string;
  stationId: number | null;
  quantity: number;
  orders: Partial<MarketOrder>[];
  buy: WalkFill;
  sell: WalkFill;
}

const dir = join(__dirname, '../../../../../contracts/testdata/appraisal-walk');
const files = readdirSync(dir).filter((file) => file.endsWith('.json'));

const close = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= 1e-9 * Math.max(Math.abs(actual), Math.abs(expected), 1);

describe('成交模式夹具（前后端共用）', () => {
  it('夹具覆盖：充足、不够、无订单、最小成交量、空间站与整星域、同价多单', () => {
    expect(files.length).toBeGreaterThanOrEqual(7);
  });

  it.each(files)('%s', (file) => {
    const fixture = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Fixture;
    const orders = fixture.orders.map((order) => ({
      price: 0,
      volume_remain: 0,
      is_buy_order: false,
      location_id: 0,
      type_id: 34,
      min_volume: 1,
      ...order,
    })) as MarketOrder[];
    const book = buildBook(orders, { scope: stationScope(fixture.stationId ?? undefined) });
    for (const side of ['buy', 'sell'] as const) {
      const actual = walkOrders(book[side], fixture.quantity);
      const expected = fixture[side];
      expect(actual.filled, `${fixture.name} ${side} filled`).toBe(expected.filled);
      expect(actual.short, `${fixture.name} ${side} short`).toBe(expected.short);
      expect(close(actual.total, expected.total), `${fixture.name} ${side} total`).toBe(true);
      expect(close(actual.average, expected.average), `${fixture.name} ${side} average`).toBe(true);
    }
  });
});
