import { describe, expect, it } from 'vitest';
import type { AppraisalRow } from '../row';
import {
  buildSnapshot,
  clearPrices,
  hydrateRows,
  MAX_SNAPSHOT_ROWS,
  parseSnapshot,
  SNAPSHOT_VERSION,
} from '../snapshot';

const row = (overrides: Partial<AppraisalRow> = {}): AppraisalRow => ({
  key: '34',
  kind: 'market',
  typeID: 34,
  name: 'Tritanium',
  quantity: 1000,
  volume: 0.01,
  metaGroupID: 1,
  published: true,
  buy: 4.5,
  sell: 5.5,
  priced: true,
  buyFill: { filled: 1000, total: 4500, average: 4.5, short: false },
  sellFill: { filled: 1000, total: 5500, average: 5.5, short: false },
  regionalAverage: { average: 5, volume: 1_000_000, date: '2026-12-20' },
  ...overrides,
});

const location = { mode: 'hub' as const, hubKey: 'jita', regionId: 10000002 };
const build = (rows: AppraisalRow[]) =>
  buildSnapshot({ rows, mode: 'exact', pricing: 'walk', coefficient: 100, location, unrecognized: ['???'], savedAt: 1_700_000_000_000 });

describe('估价快照', () => {
  it('保存物品、数量和当时的价格，不保存名称和体积', () => {
    const data = build([row()]);
    expect(data.v).toBe(SNAPSHOT_VERSION);
    expect(data.rows[0]).toMatchObject({ typeID: 34, quantity: 1000, buy: 4.5, sell: 5.5 });
    for (const field of ['name', 'volume', 'metaGroupID', 'published']) {
      expect(data.rows[0]).not.toHaveProperty(field);
    }
    expect(data.unrecognized).toEqual(['???']);
  });

  it('保存再读回来，价格原样，名称和体积由本地资料补上', () => {
    const data = JSON.parse(JSON.stringify(build([row()])));
    const parsed = parseSnapshot(data)!;
    expect(parsed.mode).toBe('exact');
    expect(parsed.pricing).toBe('walk');
    expect(parsed.location).toEqual(location);
    const rows = hydrateRows(
      parsed.rows,
      new Map([[34, { typeID: 34, name: 'Tritanium', published: true, volume: 0.01, metaGroupID: 1 }]]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: 'Tritanium',
      volume: 0.01,
      buy: 4.5,
      sell: 5.5,
      buyFill: { average: 4.5, short: false },
      regionalAverage: { average: 5, date: '2026-12-20' },
    });
  });

  it('本地找不到的物品丢掉；未发布的物品按已移除显示', () => {
    const parsed = parseSnapshot(JSON.parse(JSON.stringify(build([row(), row({ key: '35', typeID: 35 })]))))!;
    const rows = hydrateRows(
      parsed.rows,
      new Map([[35, { typeID: 35, name: 'Old', published: false, volume: 1 }]]),
    );
    expect(rows.map((item) => [item.typeID, item.kind])).toEqual([[35, 'removed']]);
  });

  it('后端读回来的内容逐字段检查：坏的行和字段不进页面', () => {
    const data = JSON.parse(JSON.stringify(build([row()])));
    data.rows.push(
      { typeID: 'x', quantity: 1, kind: 'market' },
      { typeID: 35, quantity: -3, kind: 'market' },
      { typeID: 36, quantity: 1, kind: 'weird' },
      null,
      'text',
    );
    data.rows[0].buy = 'free';
    data.rows[0].sell = Number.MAX_VALUE;
    data.rows[0].buyFill = { filled: 'a' };
    data.rows[0].regionalAverage = { average: 1, volume: 1, date: '<script>' };
    data.rows[0].form = 'evil';
    data.rows[0].estimateHigh = -5;
    const parsed = parseSnapshot(data)!;
    expect(parsed.rows).toHaveLength(1);
    const [first] = parsed.rows;
    expect(first!.buy).toBe(0);
    expect(first!.sell).toBe(Number.MAX_VALUE);
    expect(first!.buyFill).toBeUndefined();
    expect(first!.regionalAverage).toBeUndefined();
    expect(first!.form).toBeUndefined();
    expect(first!.estimateHigh).toBeUndefined();
  });

  it('版本不认识、没有可用的行、地点不对时整份不要', () => {
    const good = JSON.parse(JSON.stringify(build([row()])));
    expect(parseSnapshot({ ...good, v: 99 })).toBeUndefined();
    expect(parseSnapshot({ ...good, rows: [] })).toBeUndefined();
    expect(parseSnapshot({ ...good, rows: [{ typeID: 0, quantity: 1, kind: 'market' }] })).toBeUndefined();
    expect(parseSnapshot({ ...good, location: { regionId: 'x' } })).toBeUndefined();
    expect(parseSnapshot(null)).toBeUndefined();
    expect(parseSnapshot([])).toBeUndefined();
    expect(parseSnapshot('{}')).toBeUndefined();
  });

  it('模式和计价方式不认识时用默认值；行数和文字长度有上限', () => {
    const data = JSON.parse(JSON.stringify(build([row()])));
    data.mode = 'x';
    data.pricing = 'x';
    data.rows = Array.from({ length: MAX_SNAPSHOT_ROWS + 50 }, (_, index) => ({
      typeID: index + 1,
      quantity: 1,
      kind: 'market',
    }));
    data.unrecognized = ['a'.repeat(1000), 5];
    const parsed = parseSnapshot(data)!;
    expect(parsed.mode).toBe('exact');
    expect(parsed.pricing).toBe('walk');
    expect(parsed.rows).toHaveLength(MAX_SNAPSHOT_ROWS);
    expect(parsed.unrecognized).toEqual(['a'.repeat(200)]);
  });

  it('保存时行数和文字也有上限', () => {
    const rows = Array.from({ length: MAX_SNAPSHOT_ROWS + 10 }, (_, index) => row({ key: String(index), typeID: index + 1 }));
    const data = buildSnapshot({
      rows,
      mode: 'quick',
      pricing: 'walk',
      coefficient: 100,
      location,
      unrecognized: Array.from({ length: 500 }, () => 'x'.repeat(500)),
    });
    expect(data.rows).toHaveLength(MAX_SNAPSHOT_ROWS);
    // 没有全部保存时记下总行数，打开的人才知道合计不完整
    expect(data.totalRows).toBe(MAX_SNAPSHOT_ROWS + 10);
    expect(parseSnapshot(JSON.parse(JSON.stringify(data)))!.totalRows).toBe(MAX_SNAPSHOT_ROWS + 10);
    expect(buildSnapshot({ rows: rows.slice(0, 5), mode: 'quick', pricing: 'walk', coefficient: 100, location, unrecognized: [] })).not.toHaveProperty('totalRows');
    expect(data.unrecognized).toHaveLength(100);
    expect(data.unrecognized[0]).toHaveLength(200);
  });

  it('系数随快照保存，行里仍是原价；没有系数的旧快照和坏的系数按 100', () => {
    const saved = buildSnapshot({ rows: [row()], mode: 'exact', pricing: 'walk', coefficient: 87.5, location, unrecognized: [] });
    expect(saved.rows[0]).toMatchObject({ buy: 4.5, sell: 5.5 });
    const data = JSON.parse(JSON.stringify(saved));
    expect(parseSnapshot(data)!.coefficient).toBe(87.5);
    for (const bad of [undefined, null, '90', 0, -5, 1e9]) {
      expect(parseSnapshot({ ...data, coefficient: bad })!.coefficient).toBe(100);
    }
  });

  it('清掉价格：切到实时价格前不留快照里的价格', () => {
    const cleared = clearPrices(
      row({ reference: 3, estimateLow: 1, estimateHigh: 2, contract: { n: 3, basis: 'exact', snapshotAt: 1 } }),
    );
    expect(cleared).toMatchObject({ typeID: 34, quantity: 1000, name: 'Tritanium', buy: 0, sell: 0 });
    for (const field of ['reference', 'buyFill', 'sellFill', 'regionalAverage', 'priced', 'estimateLow', 'estimateHigh', 'contract']) {
      expect(cleared[field as keyof AppraisalRow]).toBeUndefined();
    }
  });
});
