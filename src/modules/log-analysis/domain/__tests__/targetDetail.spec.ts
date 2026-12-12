import { describe, expect, it } from 'vitest';
import { newBin } from '../bins';
import type { LogEvent } from '../types';
import { detailByTarget, detailFromBins } from '../targetDetail';

const ev = (t: number, kind: LogEvent['kind'], name: string, extra: Partial<LogEvent> = {}): { char: string; event: LogEvent } => ({
  char: 'c1',
  event: { t: t * 1000, seq: t, kind, who: { name }, ...extra },
});
const players = [{ id: 'p1', label: 'P1', characters: ['c1'] }];

describe('detailByTarget', () => {
  it('每个目标分别汇总伤害、电容与点住区间', () => {
    const rows = detailByTarget(
      [
        ev(1, 'dmgOut', 'Rat A', { amount: 100, quality: 'hits' }),
        ev(2, 'dmgIn', 'Rat A', { amount: 30, quality: 'hits' }),
        ev(3, 'neutOut', 'Rat A', { amount: 0 }),
        ev(4, 'nosIn', 'Rat A', { amount: 12 }),
        ev(5, 'ewarOut', 'Rat A', { ewar: 'scram' }),
        ev(7, 'ewarOut', 'Rat A', { ewar: 'scram' }),
        ev(40, 'ewarOut', 'Rat A', { ewar: 'scram' }),
        ev(8, 'dmgOut', 'Rat B', { amount: 50, quality: 'hits' }),
      ],
      players,
    );
    const a = rows.find((r) => r.key === 'Rat A')!;
    expect(a.dmgOut).toBe(100);
    expect(a.dmgIn).toBe(30);
    expect(a.nosIn).toBe(12);
    expect(a.dmgOutBy.get('p1')).toBe(100);
    expect(a.pinned).toHaveLength(2);
    expect(a.pinned[0]).toMatchObject({ start: 5000, end: 7000, type: 'scram' });
    expect(rows).toHaveLength(2);
  });
});

describe('detailFromBins', () => {
  it('把只有名字的对方并到“名字 (舰船)”的目标键上', () => {
    const b1 = { ...newBin('c1', 10, 1), dmgOut: { 'Rat A (Frigate)': 70 }, ctl: [{ dir: 'out' as const, type: 'neut' as const, other: 'Rat A', n: 1, gj: 360 }] };
    const b2 = { ...newBin('c1', 12, 2), ctl: [{ dir: 'out' as const, type: 'scram' as const, other: 'Rat A', n: 1, gj: 0 }] };
    const rows = detailFromBins([b1, b2]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: 'Rat A (Frigate)', dmgOut: 70, neutOut: 360 });
    expect(rows[0].pinned).toHaveLength(1);
  });
});
