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
  labels: {
    pilots: 'pilots',
    kills: 'Kills',
    losses: 'Losses',
    iskKilled: 'ISK killed',
    iskLost: 'ISK lost',
    efficiency: 'Eff',
    points: 'Pts',
    shipsLost: 'Ships lost',
    damage: 'Damage',
    moreGroups: (count) => `+${count} more`,
  },
  rows: [
    {
      id: 'side-1',
      label: 'Side 1',
      stats: stats({}),
      groups: Array.from({ length: 8 }, (_, i) => ({
        icon: i === 0 ? 'https://img/a.png' : undefined,
        name: `Alliance ${i}`,
        pilots: 8 - i,
      })),
      ships: [
        { name: 'Rifter', flown: 3, lost: 1, icon: 'https://img/s.png' },
        ...Array.from({ length: 14 }, (_, i) => ({ name: `S${i}`, flown: 1, lost: 0 })),
      ],
    },
    {
      id: 'other',
      label: 'Others',
      stats: stats({ sideId: 'other', efficiency: null }),
      groups: [],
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
  formatDamage: (v) => String(v),
  shipLine: (f, l) => `${f} / ${l}`,
});

describe('buildShareModel', () => {
  it('每拨整理成统计、最多 6 个势力（其余合并成一行）和 12 种舰船，带图标地址', () => {
    const model = buildShareModel(input());
    const side = model.rows[0]!;
    expect(side.stats.map((s) => s.value)).toEqual(['0.5M', '1.5M', '75.0%', '2', '100', '4 / 1']);
    expect(side.pilots).toBe('7 pilots');
    expect(side.groups).toHaveLength(7);
    expect(side.groups[0]).toEqual({ icon: 'https://img/a.png', text: '(8) Alliance 0' });
    expect(side.groups[6]!.text).toBe('+2 more');
    expect(side.ships).toHaveLength(12);
    expect(side.ships[0]).toEqual({ icon: 'https://img/s.png', name: 'Rifter', counts: '3 / 1' });
    expect(model.rows[1]!.stats[2]!.value).toBe('—');
    expect(side.color).not.toBe(model.rows[1]!.color);
  });

  it('时间线按拨堆叠，空桶保留为空柱', () => {
    const model = buildShareModel(input());
    expect(model.bars).toHaveLength(2);
    expect(model.bars[0]).toEqual([{ color: model.rows[0]!.color, value: 10 }]);
    expect(model.bars[1]).toEqual([]);
  });

  it('竖向布局：高度随势力、舰船和拨数增加，没有时间线时更矮', () => {
    const model = buildShareModel(input());
    const taller = { ...model, rows: [...model.rows, model.rows[0]!] };
    expect(shareHeight(taller)).toBeGreaterThan(shareHeight(model));
    expect(shareHeight({ ...model, bars: [] })).toBeLessThan(shareHeight(model));
    const fewer = { ...model, rows: [{ ...model.rows[0]!, ships: [] }, model.rows[1]!] };
    expect(shareHeight(fewer)).toBeLessThan(shareHeight(model));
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
