import { describe, expect, it } from 'vitest';
import { controlIntervals, coverageMs } from '../control';
import type { Tagged } from '../pairing';
import { damageByTarget, focusRate, focusRateWindowed, targetKey } from '../targets';
import type { LogEvent } from '../types';

let seq = 0;
const D = (char: string, t: number, target: string, amount: number, extra: Partial<LogEvent> = {}): Tagged => ({ char, event: { t: t * 1000, seq: seq++, kind: 'dmgOut', amount, who: { name: target }, ...extra } });
const C = (char: string, t: number, kind: LogEvent['kind'], other: string, extra: Partial<LogEvent> = {}): Tagged => ({ char, event: { t: t * 1000, seq: seq++, kind, who: { name: other }, ...extra } });
const players = [{ id: 'p1', label: 'P1', characters: ['a'] }, { id: 'p2', label: 'P2', characters: ['b'] }];

describe('damage by target and focus rate', () => {
  const evs = [D('a', 0, 'X', 600), D('b', 1, 'X', 300), D('b', 2, 'Y', 100)];
  it('groups our damage per target with per-player contributions', () => {
    const s = damageByTarget(evs, players);
    expect(s.map((x) => [x.key, x.damage])).toEqual([['X', 900], ['Y', 100]]);
    expect(s[0].byPlayer.get('p1')).toBe(600);
    expect(s[0].byPlayer.get('p2')).toBe(300);
    expect([s[0].first, s[0].last]).toEqual([0, 1000]);
  });
  it('focus rate is the share on the most damaged target; 100% when all on one', () => {
    const f = focusRate(damageByTarget(evs, players));
    expect(f.rate).toBeCloseTo(0.9);
    expect(f.targets).toBe(2);
    expect(f.top).toBe('X');
    expect(focusRate(damageByTarget([D('a', 0, 'X', 5)], players)).rate).toBe(1);
    expect(focusRate([]).rate).toBe(0);
  });
  it('splits evenly over N targets as 1/N', () => {
    const f = focusRate(damageByTarget([D('a', 0, 'A', 10), D('a', 1, 'B', 10), D('a', 2, 'C', 10), D('a', 3, 'D', 10)], players));
    expect(f.rate).toBeCloseTo(0.25);
    expect(f.targets).toBe(4);
  });
  it('uses effective damage on structures and reports the deflected part', () => {
    const s = damageByTarget([D('a', 0, 'Fort', 1000, { deflected: 400 })], players);
    expect(s[0].damage).toBe(600);
    expect(s[0].deflected).toBe(400);
  });
  it('keys include the ship when it differs from the name', () => {
    expect(targetKey({ name: 'Pilot', ship: 'Loki' })).toBe('Pilot (Loki)');
    expect(targetKey({ name: 'Loki', ship: 'Loki' })).toBe('Loki');
  });
  it('windowed focus rate rewards switching targets together over time', () => {
    // 先全部打 A，再全部打 B：整场 50%，窗口内都是 100%
    const seqEvs = [D('a', 0, 'A', 10), D('b', 1, 'A', 10), D('a', 20, 'B', 10), D('b', 21, 'B', 10)];
    expect(focusRate(damageByTarget(seqEvs, players)).rate).toBeCloseTo(0.5);
    expect(focusRateWindowed(seqEvs, 10)).toBe(1);
    expect(focusRateWindowed([], 10)).toBeUndefined();
  });
});

describe('control intervals', () => {
  it('merges same-source cycles within the gap, splits beyond it', () => {
    const evs = [C('a', 0, 'ewarIn', 'Rat', { ewar: 'scram' }), C('a', 4, 'ewarIn', 'Rat', { ewar: 'scram' }), C('a', 8, 'ewarIn', 'Rat', { ewar: 'scram' }), C('a', 30, 'ewarIn', 'Rat', { ewar: 'scram' })];
    const iv = controlIntervals(evs);
    expect(iv.map((i) => [i.start / 1000, i.end / 1000, i.count])).toEqual([[0, 8, 3], [30, 30, 1]]);
  });
  it('keeps different sources, types and directions apart', () => {
    const iv = controlIntervals([
      C('a', 0, 'ewarIn', 'R1', { ewar: 'scram' }),
      C('a', 1, 'ewarIn', 'R2', { ewar: 'scram' }),
      C('a', 2, 'ewarIn', 'R1', { ewar: 'ecm' }),
      C('a', 3, 'ewarOut', 'R1', { ewar: 'scram' }),
    ]);
    expect(iv).toHaveLength(4);
  });
  it('sums energy for neuts and nos', () => {
    const iv = controlIntervals([C('a', 0, 'neutIn', 'N', { amount: 450 }), C('a', 3, 'neutIn', 'N', { amount: 450 }), C('a', 4, 'nosOut', 'N', { amount: 30 })]);
    expect(iv.find((i) => i.type === 'neut')).toMatchObject({ count: 2, gj: 900, dir: 'in' });
    expect(iv.find((i) => i.type === 'nos')).toMatchObject({ gj: 30, dir: 'out' });
  });
  it('ignores events without an ewar type and unrelated kinds', () => {
    expect(controlIntervals([C('a', 0, 'ewarIn', 'R'), C('a', 1, 'dmgOut', 'R', { amount: 1 })])).toEqual([]);
  });
  it('coverage counts overlapping sources once', () => {
    const iv = controlIntervals([
      C('a', 0, 'ewarIn', 'R1', { ewar: 'scram' }), C('a', 4, 'ewarIn', 'R1', { ewar: 'scram' }),
      C('a', 2, 'ewarIn', 'R2', { ewar: 'scram' }), C('a', 6, 'ewarIn', 'R2', { ewar: 'scram' }), C('a', 10, 'ewarIn', 'R2', { ewar: 'scram' }),
    ]);
    expect(coverageMs(iv).get('a|in|scram')).toBe(10000);
  });
});
