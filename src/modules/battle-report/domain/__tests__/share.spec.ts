import { describe, expect, it } from 'vitest';
import { ellipsize, buildShareModel, shareHeight, shareWidth, type ShareInput } from '../share';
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

const pilot = (i: number, damage = 1000) => ({
  name: `Pilot ${i}`,
  shipName: 'Rifter',
  shipIcon: 'https://img/s.png',
  corpIcon: 'https://img/c.png',
  allianceIcon: undefined,
  org: 'Corp · Alliance',
  lostValue: i === 0 ? 5_000_000 : 0,
  losses: i === 0 ? 1 : 0,
  damage,
});

const input = (): ShareInput => ({
  title: 'J1',
  subtitle: 'Battle',
  metrics: [
    { label: 'ISK lost', value: '2B' },
    { label: 'Ships', value: '12' },
    { label: 'Pilots', value: '21' },
    { label: 'Duration', value: '1h 37m' },
  ],
  durationSeconds: 100,
  labels: {
    pilots: 'Pilots',
    shipsLost: 'Ships lost',
    iskKilled: 'ISK killed',
    kills: 'Kills',
    iskLost: 'ISK lost',
    efficiency: 'Eff',
    damage: 'Damage',
    dps: 'DPS',
    lostValue: 'Loss',
    moreGroups: (count) => `+${count} more`,
    morePilots: (count) => `+${count} pilots`,
  },
  rows: [
    {
      id: 'side-1',
      label: 'Side 1',
      stats: stats({}),
      damage: 10_000,
      groups: Array.from({ length: 8 }, (_, i) => ({
        icon: i === 0 ? 'https://img/a.png' : undefined,
        name: `Alliance ${i}`,
        sub: i === 0 ? 'Corp A, Corp B' : '',
        pilots: 8 - i,
      })),
      pilots: Array.from({ length: 30 }, (_, i) => pilot(i, i === 0 ? 2500 : 0)),
    },
    {
      id: 'side-2',
      label: 'Side 2',
      stats: stats({ sideId: 'side-2', efficiency: null }),
      damage: 0,
      groups: [],
      pilots: [],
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
  formatDamage: (v) => String(Math.round(v)),
});

describe('buildShareModel', () => {
  it('每拨一列：头部 ISK、统计（含 DPS）、效率、最多 6 个势力和 24 名飞行员', () => {
    const model = buildShareModel(input());
    const side = model.columns[0]!;
    expect(side.headline).toBe('0.5M');
    expect(side.stats.map((s) => s.value)).toEqual(['7', '2', '1.5M', '3', '10000', '100']);
    expect(side.efficiencyText).toBe('Eff 75.0%');
    expect(side.groups).toHaveLength(7);
    expect(side.groups[0]).toEqual({ icon: 'https://img/a.png', text: '(8) Alliance 0', sub: 'Corp A, Corp B' });
    expect(side.groups[6]!.text).toBe('+2 more');
    expect(side.pilots).toHaveLength(24);
    expect(side.morePilots).toBe('+6 pilots');
    expect(model.columns[1]!.efficiencyText).toBe('Eff —');
    expect(model.metrics).toHaveLength(4);
  });

  it('飞行员行：舰船与军团联盟名、损失价值、伤害占比与 DPS', () => {
    const line = buildShareModel(input()).columns[0]!.pilots[0]!;
    expect(line.sub).toBe('Rifter · Corp · Alliance');
    expect(line.lost).toBe('5M');
    expect(line.damage).toBe('2500 (25.0%)');
    expect(line.dps).toBe('25');
    const idle = buildShareModel(input()).columns[0]!.pilots[1]!;
    expect(idle.lost).toBe('');
    expect(idle.damage).toBe('');
    expect(idle.dps).toBe('');
  });

  it('时间线按拨堆叠，空桶保留为空柱', () => {
    const model = buildShareModel(input());
    expect(model.bars).toHaveLength(2);
    expect(model.bars[0]).toEqual([{ color: model.columns[0]!.color, value: 10 }]);
    expect(model.bars[1]).toEqual([]);
  });

  it('各方并排：宽度随列数增加，高度由最高的一列决定', () => {
    const model = buildShareModel(input());
    const three = { ...model, columns: [...model.columns, model.columns[0]!] };
    expect(shareWidth(three)).toBeGreaterThan(shareWidth(model));
    const shorter = { ...model, columns: [{ ...model.columns[0]!, pilots: [], groups: [] }, model.columns[1]!] };
    expect(shareHeight(shorter)).toBeLessThan(shareHeight(model));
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
