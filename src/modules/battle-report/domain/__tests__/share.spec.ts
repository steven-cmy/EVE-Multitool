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
  labels: {
    pilots: 'Pilots',
    shipsLost: 'Ships lost',
    iskKilled: 'ISK killed',
    kills: 'Kills',
    iskLost: 'ISK lost',
    efficiency: 'Eff',
    damage: 'Damage',
    lostValue: 'Loss',
    morePeople: (count) => `${count} more pilots`,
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
  footer: 'footer',
  formatIsk: (v) => `${v / 1e6}M`,
  formatDamage: (v) => String(Math.round(v)),
});

describe('buildShareModel', () => {
  it('每拨一列：头部 ISK、统计、效率、最多 3 个势力（按人数排）加一行「还有 N 人」，两边行数一致，飞行员列表最多 15 行', () => {
    const model = buildShareModel(input());
    const side = model.columns[0]!;
    expect(side.headline).toBe('0.5M');
    expect(side.stats.map((s) => s.value)).toEqual(['7', '2', '1.5M', '3', '10000']);
    expect(side.efficiencyText).toBe('Eff 75.0%');
    expect(side.groups).toHaveLength(4);
    expect(buildShareModel(input()).columns[1]!.groups).toHaveLength(4);
    expect(side.groups[0]).toEqual({
      icon: 'https://img/a.png',
      text: '(8) Alliance 0',
      sub: 'Corp A, Corp B',
    });
    expect(side.groups[2]!.text).toBe('(6) Alliance 2');
    expect(side.groups[3]!.text).toBe('15 more pilots');
    expect(side.pilots).toHaveLength(15);
    expect(side.morePilots).toBe('+15 pilots');
    expect(model.columns[1]!.efficiencyText).toBe('Eff —');
    expect(model.metrics).toHaveLength(4);
  });

  it('飞行员行：舰船与军团联盟名、损失价值、伤害占比', () => {
    const line = buildShareModel(input()).columns[0]!.pilots[0]!;
    expect(line.sub).toBe('Rifter · Corp · Alliance');
    expect(line.lost).toBe('5M');
    expect(line.damage).toBe('2500 (25.0%)');
    const idle = buildShareModel(input()).columns[0]!.pilots[1]!;
    expect(idle.lost).toBe('');
    expect(idle.damage).toBe('');
  });

  it('有损失的行标记为红底，没损失的不标', () => {
    const pilots = buildShareModel(input()).columns[0]!.pilots;
    expect(pilots[0]!.lossRow).toBe(true);
    expect(pilots[0]!.ship).toBe('Rifter');
    expect(pilots.slice(1).every((line) => !line.lossRow)).toBe(true);
  });

  it('超过 15 行：损失价值大的排前面，同价值按伤害，多出的折成一行', () => {
    const data = input();
    data.rows[0]!.pilots = [
      { ...pilot(1, 50), lostValue: 0, losses: 0 },
      { ...pilot(2, 900), lostValue: 0, losses: 0 },
      { ...pilot(3, 10), lostValue: 9_000_000, losses: 1 },
      ...Array.from({ length: 15 }, (_, i) => ({ ...pilot(10 + i, 5), lostValue: 0, losses: 0 })),
    ];
    const side = buildShareModel(data).columns[0]!;
    expect(side.pilots).toHaveLength(15);
    expect(side.pilots[0]!.name).toBe('Pilot 3');
    expect(side.pilots[1]!.name).toBe('Pilot 2');
    expect(side.pilots[2]!.name).toBe('Pilot 1');
    expect(side.morePilots).toBe('+3 pilots');
  });

  it('一行都不多时不出现折叠行', () => {
    const data = input();
    data.rows[0]!.pilots = data.rows[0]!.pilots.slice(0, 15);
    expect(buildShareModel(data).columns[0]!.morePilots).toBe('');
  });

  it('图片不再带时间线柱图和说明，署名原样带上', () => {
    const model = buildShareModel(input());
    expect(model).not.toHaveProperty('bars');
    expect(model).not.toHaveProperty('note');
    expect(model.footer).toBe('footer');
  });

  it('各方并排：宽度随列数增加，高度由最高的一列决定', () => {
    const model = buildShareModel(input());
    const three = { ...model, columns: [...model.columns, model.columns[0]!] };
    expect(shareWidth(model)).toBe(1200);
    expect(shareWidth({ ...model, columns: [model.columns[0]!] })).toBe(640);
    expect(shareWidth(three)).toBe(32 + 3 * 560 + 2 * 16);
    const shorter = {
      ...model,
      columns: [{ ...model.columns[0]!, pilots: [], groups: [] }, model.columns[1]!],
    };
    expect(shareHeight(shorter)).toBeLessThan(shareHeight(model));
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
