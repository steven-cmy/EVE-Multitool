import { describe, expect, it } from 'vitest';
import { mergeLogs, timeline } from '../merge';
import { buildPlayers, playerOf } from '../players';
import { createCapsLookup } from '../typeResolver';
import { CAP_WINDOW_SECONDS, effectiveDamage, structureCapsFromDogma } from '../structureCaps';
import type { LogEvent, ParsedLog } from '../types';

const ev = (t: number, seq: number, amount: number, kind: LogEvent['kind'] = 'dmgOut'): LogEvent => ({ t: t * 1000, seq, kind, amount });
const log = (fileName: string, id: number | undefined, name: string | undefined, events: LogEvent[]): ParsedLog => ({
  fileName, listenerId: id, listenerName: name, events, unknown: new Map(), lineTypes: new Map(), headerCount: 1, anonymous: id === undefined && !name,
});

describe('mergeLogs', () => {
  it('groups files by character and merges events in time order', () => {
    const m = mergeLogs([
      log('b', 1, 'A', [ev(200, 0, 2)]),
      log('a', 1, 'A', [ev(100, 0, 1), ev(100, 1, 3)]),
      log('c', 2, 'B', [ev(150, 0, 9)]),
    ]);
    expect(m.characters.map((c) => c.key)).toEqual(['id:1', 'id:2']);
    expect(m.characters[0].events.map((e) => e.amount)).toEqual([1, 3, 2]);
    expect(m.characters[0].files.map((f) => f.fileName)).toEqual(['a', 'b']);
    expect([m.characters[0].start, m.characters[0].end]).toEqual([100000, 200000]);
  });
  it('drops anonymous sessions and identical re-uploads, but reports them', () => {
    const e = [ev(100, 0, 5)];
    const m = mergeLogs([log('x', undefined, undefined, [ev(1, 0, 1)]), log('f1', 1, 'A', e), log('f2-copy', 1, 'A', [ev(100, 0, 5)])]);
    expect(m.ignoredAnonymous).toBe(1);
    expect(m.duplicateFiles).toEqual(['f2-copy']);
    expect(m.characters).toHaveLength(1);
    expect(m.characters[0].events).toHaveLength(1);
  });
  it('flags overlapping files of the same character without removing events', () => {
    const m = mergeLogs([log('a', 1, 'A', [ev(100, 0, 1), ev(300, 1, 1)]), log('b', 1, 'A', [ev(200, 0, 2)])]);
    expect(m.overlaps).toEqual([{ key: 'id:1', a: 'a', b: 'b' }]);
    expect(m.characters[0].events).toHaveLength(3);
  });
  it('falls back to the listener name when there is no id, and sums unknown lines', () => {
    const a = log('a', undefined, 'N', [ev(1, 0, 1)]);
    a.unknown.set('t', 2);
    const b = log('b', undefined, 'N', [ev(5, 0, 1)]);
    b.unknown.set('t', 3);
    const m = mergeLogs([a, b]);
    expect(m.characters[0].key).toBe('name:N');
    expect(m.unknown.get('t')).toBe(5);
  });
  it('builds one timeline across characters, stable within a second', () => {
    const m = mergeLogs([log('a', 1, 'A', [ev(100, 0, 1), ev(100, 1, 2)]), log('b', 2, 'B', [ev(100, 0, 9), ev(99, 1, 8)])]);
    expect(timeline(m).map((e) => [e.char, e.amount])).toEqual([['id:2', 8], ['id:1', 1], ['id:1', 2], ['id:2', 9]]);
  });
});

describe('players', () => {
  const chars = [{ key: 'id:1', name: 'A' }, { key: 'id:2', name: 'B' }, { key: 'id:3', name: 'C' }];
  it('defaults to one player per character', () => {
    expect(buildPlayers(chars).map((p) => p.characters)).toEqual([['id:1'], ['id:2'], ['id:3']]);
  });
  it('merges characters of one human and maps characters back to players', () => {
    const ps = buildPlayers(chars, { 'id:2': 'id:1' });
    expect(ps.map((p) => p.characters)).toEqual([['id:1', 'id:2'], ['id:3']]);
    expect(playerOf(ps).get('id:2')).toBe('id:1');
  });
});

describe('structure caps', () => {
  const dogma = { dogmaAttributes: [{ attributeID: 2035, value: 5000 }, { attributeID: 2036, value: 5000 }, { attributeID: 2034, value: 9600000 }, { attributeID: 3355, value: 500 }] };
  it('reads caps from SDE attributes using a 20 second window', () => {
    expect(CAP_WINDOW_SECONDS).toBe(20);
    expect(structureCapsFromDogma(dogma)).toMatchObject({ armorPerSec: 5000, armorWindow: 100000, structureWindow: 100000, armorPauseDps: 500 });
  });
  it('returns undefined for things without the limit attributes', () => {
    expect(structureCapsFromDogma({ dogmaAttributes: [] })).toBeUndefined();
    expect(structureCapsFromDogma(undefined)).toBeUndefined();
  });
  it('effective damage subtracts the deflected part and never goes negative', () => {
    expect(effectiveDamage({ amount: 8281, deflected: 6743 })).toBe(1538);
    expect(effectiveDamage({ amount: 100 })).toBe(100);
    expect(effectiveDamage({ amount: 10, deflected: 50 })).toBe(0);
  });
  it('looks up caps through the resolver and caches per name', async () => {
    let calls = 0;
    const lookup = createCapsLookup({
      typeIdByName: async (n) => (n === 'Athanor' ? 35835 : undefined),
      dogma: async () => (calls++, dogma),
    });
    expect((await lookup('Athanor'))?.armorPerSec).toBe(5000);
    expect((await lookup('Athanor'))?.armorPerSec).toBe(5000);
    expect(await lookup('Unknown Ship')).toBeUndefined();
    expect(calls).toBe(1);
  });
});
