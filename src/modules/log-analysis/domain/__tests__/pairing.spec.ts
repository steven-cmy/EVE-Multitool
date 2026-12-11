import { describe, expect, it } from 'vitest';
import { mergeLogs } from '../merge';
import { dedupedEvents, pairEvents } from '../pairing';
import type { LogEvent, ParsedLog } from '../types';

const E = (t: number, kind: LogEvent['kind'], amount: number, extra: Partial<LogEvent> = {}): LogEvent => ({ t: t * 1000, seq: 0, kind, amount, ...extra });
const mk = (id: number, name: string, events: LogEvent[]): ParsedLog => {
  events.forEach((e, i) => (e.seq = i));
  return { fileName: `f${id}`, listenerId: id, listenerName: name, events, unknown: new Map(), lineTypes: new Map(), headerCount: 1, anonymous: false };
};
const run = (logs: ParsedLog[], o?: Parameters<typeof pairEvents>[1]) => {
  const m = mergeLogs(logs);
  return { m, r: pairEvents(m.characters, o) };
};
const shipOnly = (ship: string) => ({ name: ship, ship });

describe('remote repair pairing', () => {
  it('pairs giver and receiver views once, giver wins, and tolerates ±1s rounding', () => {
    // logi 给 tank 刷了 3 次；tank 的日志时间各偏 0/+1/-1 秒；logi 对 tank 只写舰船
    const logi = mk(1, 'Logi', [
      E(100, 'repOut', 300, { layer: 'shield', module: 'Large Remote Shield Booster II', who: shipOnly('Tank Ship') }),
      E(110, 'repOut', 300, { layer: 'shield', module: 'Large Remote Shield Booster II', who: shipOnly('Tank Ship') }),
      E(120, 'repOut', 280, { layer: 'shield', module: 'Large Remote Shield Booster II', who: shipOnly('Tank Ship') }),
    ]);
    const tank = mk(2, 'Tank', [
      E(100, 'repIn', 300, { layer: 'shield', module: 'Large Remote Shield Booster II', who: shipOnly('Logi Ship') }),
      E(111, 'repIn', 300, { layer: 'shield', module: 'Large Remote Shield Booster II', who: shipOnly('Logi Ship') }),
      E(119, 'repIn', 280, { layer: 'shield', module: 'Large Remote Shield Booster II', who: shipOnly('Logi Ship') }),
    ]);
    const { m, r } = run([logi, tank]);
    expect(r.paired).toHaveLength(3);
    expect(r.giverOnly).toHaveLength(0);
    expect(r.receiverOnly).toHaveLength(0);
    expect(r.anomalies).toHaveLength(0);
    expect(r.paired.every((p) => !p.ambiguous)).toBe(true);
    // 合并后的总量 = 880，不是 1760
    const total = dedupedEvents(r, m.characters).filter((x) => x.event.kind === 'repOut' || x.event.kind === 'repIn').reduce((a, x) => a + (x.event.amount ?? 0), 0);
    expect(total).toBe(880);
  });

  it('does not pair different layers, amounts or modules', () => {
    const { r } = run([
      mk(1, 'A', [E(100, 'repOut', 300, { layer: 'armor', module: 'X', who: shipOnly('S') })]),
      mk(2, 'B', [E(100, 'repIn', 300, { layer: 'shield', module: 'X', who: shipOnly('S') }), E(100, 'repIn', 301, { layer: 'armor', module: 'X', who: shipOnly('S') }), E(100, 'repIn', 300, { layer: 'armor', module: 'Y', who: shipOnly('S') })]),
    ]);
    expect(r.paired).toHaveLength(0);
    expect(r.giverOnly).toHaveLength(1);
    expect(r.receiverOnly).toHaveLength(3);
  });

  it('keeps one-sided events as lower bounds when the other side did not upload', () => {
    const { r } = run([mk(1, 'A', [E(100, 'repOut', 50, { layer: 'armor', who: { name: 'Stranger' } })]), mk(2, 'B', [E(500, 'repIn', 70, { layer: 'armor', who: shipOnly('S') })])]);
    expect(r.giverOnly).toHaveLength(1);
    expect(r.receiverOnly).toHaveLength(1);
    expect(r.anomalies).toHaveLength(0);
  });

  it('reports an anomaly when the named counterparty uploaded a log covering that moment but nothing matches', () => {
    const { r } = run([
      mk(1, 'Alice', [E(100, 'repOut', 50, { layer: 'armor', who: { name: 'Bob' } }), E(200, 'dmgOut', 1, { who: { name: 'Npc' } })]),
      mk(2, 'Bob', [E(90, 'dmgOut', 1, { who: { name: 'Npc' } }), E(210, 'dmgOut', 1, { who: { name: 'Npc' } })]),
    ]);
    expect(r.anomalies).toHaveLength(1);
    expect(r.anomalies[0]).toMatchObject({ side: 'giver', char: 'id:1', counterparty: 'id:2' });
    expect(r.giverOnly).toHaveLength(0);
  });

  it('uses pilot names to rule out the wrong receiver', () => {
    const giver = mk(1, 'Logi', [E(100, 'repOut', 300, { layer: 'armor', who: { name: 'Carol' } })]);
    const bob = mk(2, 'Bob', [E(100, 'repIn', 300, { layer: 'armor', who: shipOnly('S') })]);
    const carol = mk(3, 'Carol', [E(101, 'repIn', 300, { layer: 'armor', who: shipOnly('S') })]);
    const { r } = run([giver, bob, carol]);
    expect(r.paired).toHaveLength(1);
    expect(r.paired[0].receiver).toBe('id:3');
    expect(r.receiverOnly.map((x) => x.char)).toEqual(['id:2']);
  });

  it('does not flag repeated cycles between the same two characters as ambiguous', () => {
    const logi = mk(1, 'Logi', [E(100, 'repOut', 300, { layer: 'armor', who: shipOnly('S') }), E(101, 'repOut', 300, { layer: 'armor', who: shipOnly('S') })]);
    const tank = mk(2, 'Tank', [E(100, 'repIn', 300, { layer: 'armor', who: shipOnly('L') }), E(101, 'repIn', 300, { layer: 'armor', who: shipOnly('L') })]);
    const { r } = run([logi, tank]);
    expect(r.paired).toHaveLength(2);
    expect(r.paired.some((p) => p.ambiguous)).toBe(false);
  });

  it('flags ambiguity when two identical repairs could match either way', () => {
    const logi = mk(1, 'Logi', [E(100, 'repOut', 300, { layer: 'armor', who: shipOnly('S') })]);
    const a = mk(2, 'A', [E(100, 'repIn', 300, { layer: 'armor', who: shipOnly('L') })]);
    const b = mk(3, 'B', [E(101, 'repIn', 300, { layer: 'armor', who: shipOnly('L') })]);
    const { r } = run([logi, a, b]);
    expect(r.paired).toHaveLength(1);
    expect(r.paired[0].ambiguous).toBe(true);
    expect(r.paired[0].receiver).toBe('id:2');
  });
});

describe('clock offset', () => {
  it('estimates a systematic offset and still pairs everything', () => {
    // 收到方时钟快 10 秒
    const giver: LogEvent[] = [];
    const recv: LogEvent[] = [];
    for (let i = 0; i < 12; i++) {
      giver.push(E(1000 + i * 7, 'capOut', 40 + i, { who: shipOnly('S') }));
      recv.push(E(1010 + i * 7, 'capIn', 40 + i, { who: shipOnly('L') }));
    }
    const { r } = run([mk(1, 'G', giver), mk(2, 'R', recv)]);
    expect(r.offsets).toEqual([{ giver: 'id:1', receiver: 'id:2', offsetMs: 10000, samples: 12 }]);
    expect(r.paired).toHaveLength(12);
    expect(r.paired.every((p) => Math.abs(p.deltaMs) <= 1000)).toBe(true);
  });
});

describe('neut/nos and friendly fire', () => {
  it('pairs neuts between two uploaders', () => {
    const { r } = run([mk(1, 'A', [E(50, 'neutOut', 450, { who: shipOnly('S') })]), mk(2, 'B', [E(51, 'neutIn', 450, { who: shipOnly('S') })])]);
    expect(r.paired).toHaveLength(1);
  });
  it('only considers damage between named uploaders (friendly fire), never enemies', () => {
    const { r } = run([
      mk(1, 'A', [E(50, 'dmgOut', 100, { who: { name: 'B' }, module: 'Gun', quality: 'hits' }), E(60, 'dmgOut', 100, { who: { name: 'Enemy' }, module: 'Gun' })]),
      mk(2, 'B', [E(50, 'dmgIn', 100, { who: { name: 'A' }, module: 'Gun', quality: 'hits' }), E(60, 'dmgIn', 100, { who: { name: 'Enemy' }, module: 'Gun' })]),
    ]);
    expect(r.paired).toHaveLength(1);
    expect(r.giverOnly).toHaveLength(0);
    expect(r.receiverOnly).toHaveLength(0);
  });
});
