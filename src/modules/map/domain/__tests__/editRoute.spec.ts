import { describe, expect, it } from 'vitest';
import type { RouteLeg } from '@/shared/route/mixedRoute';
import { loadAvoid, saveAvoid } from '../avoid';
import {
  gateFrom,
  hopByGate,
  plainOffer,
  setKind,
  swapEnds,
  swapStation,
  type RouteDraft,
} from '../editRoute';

const jump = (...systems: number[]): RouteLeg => ({
  kind: 'jump',
  from: systems[0]!,
  to: systems[systems.length - 1]!,
  systems,
});
const gate = (...systems: number[]): RouteLeg => ({ ...jump(...systems), kind: 'gate' });
const draft: RouteDraft = { stops: [1, 5], kinds: ['jump'], picks: new Map() };
const legs = [jump(1, 2, 3, 4, 5)];

describe('逐段改走法', () => {
  it('整段换', () => {
    expect(setKind(draft, 0, 'gate').kinds).toEqual(['gate']);
  });
  it('把其中一跳改成过门：两头成为途经点，其他站不动', () => {
    expect(hopByGate(draft, legs, 0, 2)).toEqual({
      stops: [1, 3, 4, 5],
      kinds: ['jump', 'gate', 'jump'],
      picks: new Map([['1>3', [2]]]),
    });
    expect(hopByGate(draft, legs, 0, 0)).toMatchObject({
      stops: [1, 2, 5],
      kinds: ['gate', 'jump'],
    });
    expect(hopByGate(draft, legs, 0, 3)).toMatchObject({
      stops: [1, 4, 5],
      kinds: ['jump', 'gate'],
    });
  });
  it('跳完先过门到别处再接着跳；在终点就把路线延长', () => {
    expect(gateFrom(draft, legs, 0, 2, 9)).toEqual({
      stops: [1, 3, 9, 5],
      kinds: ['jump', 'gate', 'jump'],
      picks: new Map([['1>3', [2]]]),
    });
    expect(gateFrom(draft, legs, 0, 0, 9)).toMatchObject({
      stops: [1, 9, 5],
      kinds: ['gate', 'jump'],
    });
    expect(gateFrom(draft, legs, 0, 4, 9)).toMatchObject({
      stops: [1, 5, 9],
      kinds: ['jump', 'gate'],
    });
  });
  it('换站：前后都是跳跃才能换；换途经点时前后各站不动', () => {
    const two = [jump(1, 2, 3), jump(3, 4, 5), gate(5, 6)];
    expect(swapEnds(two, 0, 1)).toEqual([1, 3]);
    expect(swapEnds(two, 0, 2)).toEqual([2, 4]);
    expect(swapEnds(two, 1, 2)).toBeUndefined();
    const plan: RouteDraft = {
      stops: [1, 3, 5, 6],
      kinds: ['jump', 'jump', 'gate'],
      picks: new Map(),
    };
    expect(swapStation(plan, two, 0, 1, 9).picks).toEqual(new Map([['1>3', [9]]]));
    expect(swapStation(plan, two, 0, 2, 9)).toMatchObject({
      stops: [1, 9, 5, 6],
      picks: new Map([
        ['1>9', [2]],
        ['9>5', [4]],
      ]),
    });
  });
});

describe('带回生产计划', () => {
  const offer = (list: RouteLeg[], land = true, every = false) =>
    plainOffer(list, () => land, every);
  it('全程过门、全程跳跃、终点跳不进去时最后过门', () => {
    expect(offer([gate(1, 2, 3), gate(3, 4)])).toEqual({ tab: 'route', from: 1, to: 4, via: [3] });
    expect(offer([jump(1, 2, 3), jump(3, 4)])).toEqual({ tab: 'jump', from: 1, to: 4, via: [3] });
    expect(offer([jump(1, 2, 3)], true, true)?.via).toEqual([2]);
    expect(offer([{ ...jump(1, 2, 3), picked: true }])?.via).toEqual([2]);
    expect(offer([jump(1, 3), gate(3, 4)], false)).toEqual({
      tab: 'jump',
      from: 1,
      to: 3,
      via: [],
    });
  });
  it('别的混合走法和走不通的都不能带', () => {
    expect(offer([jump(1, 3), gate(3, 4)])).toBeUndefined();
    expect(offer([gate(1, 3), jump(3, 4)])).toBeUndefined();
    expect(offer([{ ...jump(1, 3), failed: 'path' }])).toBeUndefined();
  });
});

it('要避开的星系存在本机；坏的内容当作没有', () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  };
  saveAvoid([30000142], storage);
  expect(loadAvoid(storage)).toEqual([30000142]);
  store.set('map.avoid', '{"a":1}');
  expect(loadAvoid(storage)).toEqual([]);
});
