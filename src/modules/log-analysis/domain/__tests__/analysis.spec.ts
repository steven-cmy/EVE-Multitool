import { describe, expect, it } from 'vitest';
import { buildTimeline, computeMetrics, metricsByPlayer, peakRate } from '../analysis';
import type { Tagged } from '../pairing';
import type { LogEvent } from '../types';

let seq = 0;
const T = (char: string, t: number, kind: LogEvent['kind'], amount?: number, extra: Partial<LogEvent> = {}): Tagged => ({ char, event: { t: t * 1000, seq: seq++, kind, amount, ...extra } });

describe('computeMetrics', () => {
  it('sums damage, quality, misses and subtracts deflected from the damage', () => {
    const m = computeMetrics([
      T('a', 0, 'dmgOut', 100, { quality: 'hits' }),
      T('a', 1, 'dmgOut', 300, { quality: 'smashes' }),
      T('a', 2, 'dmgOut', 500, { quality: 'hits', deflected: 200 }),
      T('a', 3, 'missOut'),
    ]);
    expect(m.dmgOut).toBe(100 + 300 + 300);
    expect(m.deflected).toBe(200);
    expect(m.hitsOut).toBe(3);
    expect(m.missOut).toBe(1);
    expect(m.quality).toMatchObject({ hits: 2, smashes: 1 });
  });
  it('computes average dps over active time, ignoring long gaps', () => {
    // 0..4s 每秒 100，然后空窗 100 秒，再 104..105 每秒 100：活跃时间 4+1=5s，总 700
    const evs = [0, 1, 2, 3, 4, 104, 105].map((t) => T('a', t, 'dmgOut', 100));
    const m = computeMetrics(evs, { gapSec: 15 });
    expect(m.activeSec).toBe(5);
    expect(m.avgDps).toBeCloseTo(140);
  });
  it('peak dps uses a sliding window', () => {
    const pts = [0, 1, 2, 20].map((t) => ({ t: t * 1000, v: 100 }));
    expect(peakRate(pts, 10)).toBe(30);
    expect(peakRate(pts, 60)).toBeCloseTo(400 / 60);
  });
  it('sums repairs, energy, ewar and bounty', () => {
    const m = computeMetrics([
      T('a', 0, 'repOut', 300, { layer: 'armor' }),
      T('a', 1, 'repIn', 100, { layer: 'shield' }),
      T('a', 2, 'neutIn', 450),
      T('a', 3, 'nosOut', 10),
      T('a', 4, 'ewarIn', undefined, { ewar: 'scram' }),
      T('a', 5, 'ewarIn', undefined, { ewar: 'ecm' }),
      T('a', 6, 'bounty', 1000),
      T('a', 7, 'capIn', 20),
    ]);
    expect(m.repOut.armor).toBe(300);
    expect(m.repIn.shield).toBe(100);
    expect(m.neutIn).toBe(450);
    expect(m.nosOut).toBe(10);
    expect(m.ewarIn).toMatchObject({ scram: 1, ecm: 1, disrupt: 0 });
    expect(m.bounty).toBe(1000);
    expect(m.capIn).toBe(20);
  });
  it('handles no events', () => {
    const m = computeMetrics([]);
    expect(m.dmgOut).toBe(0);
    expect(m.avgDps).toBe(0);
    expect(m.first).toBeUndefined();
  });
});

describe('by player and timeline', () => {
  const players = [{ id: 'p1', label: 'P1', characters: ['a', 'b'] }, { id: 'p2', label: 'P2', characters: ['c'] }];
  const evs = [T('a', 0, 'dmgOut', 10), T('b', 1, 'dmgOut', 20), T('c', 2, 'dmgOut', 5), T('c', 3, 'dmgIn', 7)];
  it('merges characters of one player', () => {
    const m = metricsByPlayer(evs, players);
    expect(m.get('p1')?.dmgOut).toBe(30);
    expect(m.get('p2')?.dmgOut).toBe(5);
    expect(m.get('p2')?.dmgIn).toBe(7);
  });
  it('buckets damage per player and team damage taken', () => {
    const t = buildTimeline(evs, players, 2)!;
    expect(t.bucketMs).toBe(2000);
    expect(t.out.get('p1')).toEqual([30, 0]);
    expect(t.out.get('p2')).toEqual([0, 5]);
    expect(t.taken).toEqual([0, 7]);
  });
  it('returns nothing without damage events', () => {
    expect(buildTimeline([T('a', 0, 'bounty', 1)], players)).toBeUndefined();
  });
});
