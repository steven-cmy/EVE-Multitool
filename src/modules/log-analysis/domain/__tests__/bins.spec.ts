import { describe, expect, it } from 'vitest';
import { BinBuilder, anonymizeBin, toBins } from '../bins';
import { computeMetrics } from '../analysis';
import { controlIntervals } from '../control';
import type { Tagged } from '../pairing';
import { LIMITS, ROOM_CODE_RE, binKey, splitBins } from '../relayProtocol';
import { RollingMetrics } from '../rolling';
import { damageByTarget } from '../targets';
import type { LogEvent } from '../types';

let seq = 0;
const E = (char: string, t: number, kind: LogEvent['kind'], extra: Partial<LogEvent> = {}): Tagged => ({ char, event: { t: t * 1000, seq: seq++, kind, ...extra } });
const D = (char: string, t: number, target: string, amount: number, extra: Partial<LogEvent> = {}) => E(char, t, 'dmgOut', { amount, who: { name: target }, ...extra });
const players = [{ id: 'p', label: 'P', characters: ['a'] }];

describe('second bins', () => {
  const evs: Tagged[] = [
    D('a', 0, 'X', 100), D('a', 0, 'X', 50), D('a', 0, 'Y', 10), E('a', 1, 'dmgIn', { amount: 40 }), E('a', 1, 'missOut'),
    D('a', 2, 'X', 200, { deflected: 80 }), E('a', 3, 'repOut', { amount: 90, layer: 'armor' }), E('a', 3, 'ewarIn', { ewar: 'scram', who: { name: 'R' } }),
  ];
  it('folds events into per-second bins per character', () => {
    const bins = toBins(evs);
    expect(bins.map((b) => b.t)).toEqual([0, 1, 2, 3]);
    expect(bins[0].dmgOut).toEqual({ X: 150, Y: 10 });
    expect(bins[2].dmgOut).toEqual({ X: 120 });
    expect(bins[2].deflected).toBe(80);
    expect(bins[1]).toMatchObject({ dmgIn: 40, hitsIn: 1, missOut: 1 });
    expect(bins[3].repOut.armor).toBe(90);
    expect(bins[3].ctl[0]).toMatchObject({ dir: 'in', type: 'scram', other: 'R', n: 1 });
  });
  it('incremental builder emits a bin when the second ends, same as offline', () => {
    const b = new BinBuilder('a');
    const got = evs.map((x) => b.push(x.event)).filter(Boolean);
    const last = b.flush();
    expect([...got, last].map((x) => x!.t)).toEqual([0, 1, 2, 3]);
    expect([...got, last]).toEqual(toBins(evs));
  });
  it('anonymize drops target and counterpart names but keeps totals', () => {
    const [b0] = toBins(evs);
    expect(anonymizeBin(b0).dmgOut).toEqual({ '?': 160 });
    expect(anonymizeBin(toBins(evs)[3]).ctl[0].other).toBe('?');
  });
});

describe('rolling metrics equal the batch numbers', () => {
  const evs: Tagged[] = [];
  for (let s = 0; s < 40; s++) {
    evs.push(D('a', s, s % 3 ? 'X' : 'Y', 100 + s));
    if (s % 5 === 0) evs.push(E('a', s, 'repOut', { amount: 50, layer: 'shield' }));
  }
  const bins = toBins(evs);
  it('totals, per-target and windowed rates match computeMetrics/damageByTarget', () => {
    const r = new RollingMetrics();
    for (const b of bins) r.push(b);
    const m = computeMetrics(evs);
    expect(r.totals.dmgOut).toBe(m.dmgOut);
    expect(r.totals.repOut).toBe(m.repOut.shield);
    const t = damageByTarget(evs, players);
    for (const s of t) expect(r.byTarget.get(s.key)).toBe(s.damage);
    // 最近 10 秒：s=30..39
    const last10 = evs.filter((x) => x.event.kind === 'dmgOut' && x.event.t >= 30000).reduce((a, x) => a + (x.event.amount ?? 0), 0);
    expect(r.dps(10)).toBe(last10 / 10);
    expect(r.hps(30)).toBe(300 / 30);
  });
  it('old data slides out when the clock advances; duplicate bins are ignored', () => {
    const r = new RollingMetrics();
    for (const b of bins) r.push(b);
    expect(r.push(bins[bins.length - 1])).toBe(false);
    r.advance(39 + 30);
    expect(r.dps(10)).toBe(0);
    expect(r.dps(60)).toBeGreaterThan(0);
  });
  it('incremental control intervals equal the batch merge (second resolution)', () => {
    const c: Tagged[] = [0, 4, 8, 30].map((t) => E('a', t, 'ewarIn', { ewar: 'scram', who: { name: 'R' } }));
    const r = new RollingMetrics(5);
    for (const b of toBins(c)) r.push(b);
    r.advance(100);
    const batch = controlIntervals(c);
    expect(r.intervals().map((i) => [i.start, i.end, i.count])).toEqual(batch.map((i) => [i.start, i.end, i.count]));
  });
});

describe('relay protocol', () => {
  it('splits big batches into messages within the byte limit', () => {
    const bins = toBins(Array.from({ length: 60 }, (_, s) => D('a', s, `Target ${s % 7}`, 100 + s)));
    const msgs = splitBins(bins);
    expect(msgs.length).toBeGreaterThan(1);
    for (const m of msgs) expect(new TextEncoder().encode(m).length).toBeLessThanOrEqual(LIMITS.maxMessageBytes);
    expect(msgs.flatMap((m) => JSON.parse(m).bins).length).toBe(60);
  });
  it('shrinks one huge bin by folding the smallest targets into …', () => {
    const big = toBins([...Array.from({ length: 80 }, (_, i) => D('a', 0, `Some Long Target Name ${i}`, 1000 - i))])[0];
    const [msg] = splitBins([big]);
    expect(new TextEncoder().encode(msg).length).toBeLessThanOrEqual(LIMITS.maxMessageBytes);
    const d = JSON.parse(msg).bins[0].dmgOut;
    expect(d['…']).toBeGreaterThan(0);
    expect(Object.values<number>(d).reduce((a, b) => a + b, 0)).toBe(Object.values(big.dmgOut).reduce((a, b) => a + b, 0));
  });
  it('dedupe key and room code format', () => {
    expect(binKey({ char: 'a', t: 1, seq: 2 })).toBe('a|1|2');
    expect(ROOM_CODE_RE.test('ABCD2345')).toBe(true);
    expect(ROOM_CODE_RE.test('abcd2345')).toBe(false);
    expect(ROOM_CODE_RE.test('ABCD234')).toBe(false);
  });
});
