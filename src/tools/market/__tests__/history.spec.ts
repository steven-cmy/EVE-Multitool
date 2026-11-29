import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from '@/api/market/source';
import { fillHistoryGaps } from '../history';

const entry = (date: string, average: number): HistoryEntry => ({
  date,
  average,
  highest: average,
  lowest: average,
  volume: 1,
  orderCount: 1,
});

describe('fillHistoryGaps', () => {
  it('30/90 天补齐无交易日为 0', () => {
    const rows = fillHistoryGaps(
      [entry('2026-01-01', 10), entry('2026-01-03', 30)],
      '30',
    );
    expect(rows).toHaveLength(30);
    const byDate = new Map(rows.map((row) => [row.date, row]));
    expect(byDate.get('2026-01-02')?.average).toBe(0);
    expect(byDate.get('2026-01-01')?.average).toBe(10);
  });

  it('all 从第一条补到最后一条', () => {
    const rows = fillHistoryGaps(
      [entry('2026-01-01', 1), entry('2026-01-04', 4)],
      'all',
    );
    expect(rows.map((row) => row.date)).toEqual([
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
      '2026-01-04',
    ]);
  });

  it('空数据保持空', () => {
    expect(fillHistoryGaps([], '30')).toEqual([]);
  });
});
