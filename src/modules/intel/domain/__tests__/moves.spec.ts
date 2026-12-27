import { describe, expect, it } from 'vitest';
import { allianceSince, eveWhoMoves, gone, historyContext, parseEveWhoDate, stillHere } from '../moves';

describe('parseEveWhoDate', () => {
  it('转成 UTC ISO，格式不对或日期不存在返回 undefined', () => {
    expect(parseEveWhoDate('2026/12/18 11:49')).toBe('2026-12-18T11:49:00Z');
    expect(parseEveWhoDate('2026/02/30 11:49')).toBeUndefined();
    expect(parseEveWhoDate('2026-12-18 11:49')).toBeUndefined();
    expect(parseEveWhoDate('')).toBeUndefined();
    expect(parseEveWhoDate(null)).toBeUndefined();
  });
});

describe('eveWhoMoves / stillHere / gone', () => {
  const body = {
    characters: [
      { id: 1, start_date: '2026/12/18 11:49', end_date: null },
      { id: 2, start_date: '2026/12/17 01:00', end_date: '2026/12/18 02:00' },
      { id: 3, start_date: '2026/12/10 08:30', end_date: '' },
      { id: 4, start_date: 'bogus', end_date: null },
      { id: 5, start_date: '2026/12/10 08:30', end_date: 'bogus' },
    ],
  };

  it('读懂每一行，坏行（含有结束时间但读不懂的）丢掉', () => {
    expect(eveWhoMoves(body).map((m) => m.id)).toEqual([1, 2, 3]);
    expect(() => eveWhoMoves({})).toThrow();
  });

  it('仍在职只留没有结束时间的，新到旧，最多 50 个', () => {
    expect(stillHere(eveWhoMoves(body)).map((m) => m.id)).toEqual([1, 3]);
    const many = Array.from({ length: 80 }, (_, i) => ({ id: i + 1, start: `2026-12-${String((i % 28) + 1).padStart(2, '0')}T00:00:00Z` }));
    expect(stillHere(many)).toHaveLength(50);
  });

  it('最近离开必须有结束时间，按离开时间排', () => {
    const list = [
      { id: 1, start: '2026-12-01T00:00:00Z', end: '2026-12-05T00:00:00Z' },
      { id: 2, start: '2026-12-01T00:00:00Z' },
      { id: 3, start: '2026-12-02T00:00:00Z', end: '2026-12-09T00:00:00Z' },
    ];
    expect(gone(list).map((m) => m.id)).toEqual([3, 1]);
  });
});

describe('historyContext', () => {
  const history = [
    { corporation_id: 10, record_id: 1, start_date: '2025-01-01T00:00:00Z' },
    { corporation_id: 20, record_id: 2, start_date: '2025-06-01T00:00:00Z' },
    { corporation_id: 10, record_id: 3, start_date: '2026-12-10T08:00:00Z' },
    { corporation_id: 30, record_id: 4, start_date: '2026-12-15T08:00:00Z' },
  ];

  it('来源是前一段，去向是后一段，同一军团进出多次时按开始时间选段', () => {
    expect(historyContext(history, 10, '2026-12-10T08:30:00Z')).toEqual({ from: 20, to: 30 });
    expect(historyContext(history, 10, '2025-01-01T00:10:00Z')).toEqual({ from: undefined, to: 20 });
    expect(historyContext(history, 30, '2026-12-15T08:00:00Z')).toEqual({ from: 10, to: undefined });
  });

  it('没有这个军团的记录返回空', () => {
    expect(historyContext(history, 99, '2026-12-10T08:30:00Z')).toEqual({});
  });
});

describe('allianceSince', () => {
  const history = [
    { alliance_id: 7, record_id: 3, start_date: '2026-02-01T00:00:00Z' },
    { alliance_id: 7, record_id: 1, start_date: '2025-01-01T00:00:00Z' },
    { record_id: 2, start_date: '2025-06-01T00:00:00Z' },
  ];

  it('取最新一段；没有联盟或最新一条不是这个联盟时不给', () => {
    expect(allianceSince(history, 7)).toBe('2026-02-01T00:00:00Z');
    expect(allianceSince(history, undefined)).toBeUndefined();
    expect(allianceSince(history, 8)).toBeUndefined();
    expect(allianceSince([], 7)).toBeUndefined();
  });
});
