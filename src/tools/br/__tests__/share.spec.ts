import { describe, expect, it } from 'vitest';
import { ellipsize, buildShareModel, shareHeight, type ShareInput } from '../share';
import type { SideStats } from '../stats';

const stats = (over: Partial<SideStats>): SideStats => ({
  sideId: 'side-1',
  kills: 3,
  losses: 2,
  iskKilled: 1_500_000,
  iskLost: 500_000,
  efficiency: 0.75,
  pointsEarned: 4.4,
  pointsLost: 1,
  pilots: 7,
  damageDone: 100,
  shipsLost: 2,
  capsulesLost: 0,
  ships: new Map(),
  ...over,
});

const input = (): ShareInput => ({
  title: 'Battle',
  subtitle: 'Jita',
  summary: '5 kills',
  columns: {
    side: 'Side',
    pilots: 'Pilots',
    kills: 'Kills',
    losses: 'Losses',
    iskKilled: 'ISK killed',
    iskLost: 'ISK lost',
    efficiency: 'Eff',
    points: 'Pts',
  },
  rows: [
    {
      id: 'side-1',
      label: 'Side 1',
      parties: 'Alpha',
      stats: stats({}),
      ships: [
        { name: 'Rifter', flown: 3, lost: 1 },
        { name: 'A', flown: 1, lost: 0 },
        { name: 'B', flown: 1, lost: 0 },
        { name: 'C', flown: 1, lost: 0 },
        { name: 'D', flown: 1, lost: 0 },
      ],
    },
    {
      id: 'other',
      label: 'Others',
      parties: '',
      stats: stats({ sideId: 'other', efficiency: null }),
      ships: [],
    },
  ],
  timeline: {
    bucketMs: 60_000,
    startMs: 0,
    buckets: [
      { at: 0, bySide: new Map([['side-1', { losses: 1, iskLost: 10 }]]) },
      { at: 60_000, bySide: new Map() },
    ],
  },
  timelineCaption: 'ISK lost',
  note: 'note',
  footer: 'footer',
  formatIsk: (v) => `${v / 1e6}M`,
  shipLine: (name, f, l) => `${name} ${f}/${l}`,
});

describe('buildShareModel', () => {
  it('整理出每行的数字、颜色和最多 4 种舰船', () => {
    const model = buildShareModel(input());
    expect(model.columns).toHaveLength(8);
    expect(model.rows[0]!.cells).toEqual(['7', '3', '2', '1.5M', '0.5M', '75.0%', '4 / 1']);
    expect(model.rows[0]!.ships).toBe('Rifter 3/1   A 1/0   B 1/0   C 1/0');
    expect(model.rows[1]!.cells[5]).toBe('—');
    expect(model.rows[0]!.color).not.toBe(model.rows[1]!.color);
  });

  it('时间线按拨堆叠，空桶保留为空柱', () => {
    const model = buildShareModel(input());
    expect(model.bars).toHaveLength(2);
    expect(model.bars[0]).toEqual([{ color: model.rows[0]!.color, value: 10 }]);
    expect(model.bars[1]).toEqual([]);
  });

  it('高度随行数变化，没有时间线时更矮', () => {
    const model = buildShareModel(input());
    const taller = { ...model, rows: [...model.rows, model.rows[0]!] };
    expect(shareHeight(taller)).toBeGreaterThan(shareHeight(model));
    expect(shareHeight({ ...model, bars: [] })).toBeLessThan(shareHeight(model));
  });
});

describe('ellipsize', () => {
  it('超宽时截断加省略号，够宽时原样', () => {
    const ctx = {
      measureText: (text: string) => ({ width: text.length * 10 }),
    } as CanvasRenderingContext2D;
    expect(ellipsize(ctx, 'abcdef', 100)).toBe('abcdef');
    expect(ellipsize(ctx, 'abcdefghijkl', 60)).toBe('abcde…');
  });
});
