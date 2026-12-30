// @vitest-environment jsdom
/** 从一个星系到另一个：等系内地图移过去，中途又去别处时不收尾、不跳 */
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import type { StarMap } from '../starMap';
import type { SystemMap } from '../systemMap';
import { useCrossing } from '../useCrossing';

let calls: string[];
/** 每次移动什么时候算到了 */
let arrivals: (() => void)[];
let swaps: (() => void)[];
let known: boolean;
const setup = () => {
  const inner = {
    travel: (id: number, _: Promise<void>, swap: () => void) => {
      if (!known) return undefined;
      calls.push(`travel ${id}`);
      swaps.push(swap);
      return new Promise<void>((done) => arrivals.push(done));
    },
    ...Object.fromEntries(
      ['halt', 'approach', 'endCross', 'pause', 'exit', 'drawCross'].map((name) => [
        name,
        () => void calls.push(name),
      ]),
    ),
  } as unknown as SystemMap;
  const star = {
    ...Object.fromEntries(['resume', 'pause', 'hold'].map((name) => [name, () => undefined])),
    place: () => true,
  } as unknown as StarMap;
  let crossing!: ReturnType<typeof useCrossing>;
  const boxes = [ref(document.createElement('div')), ref(document.createElement('div'))] as const;
  mount(
    defineComponent(() => {
      crossing = useCrossing({
        first: 'local',
        star: { box: boxes[0], map: () => star, open: async () => star },
        local: {
          box: boxes[1],
          ...{ open: () => inner, map: () => inner },
          load: async () => void calls.push('load'),
          keep: (on) => void calls.push(`keep ${on}`),
          settle: () => void calls.push('settle'),
          preload: () => undefined,
        },
        cross: () => undefined,
      });
      return () => h('div');
    }),
  );
  calls.length = 0;
  return crossing;
};
beforeEach(() => {
  [calls, arrivals, swaps, known] = [[], [], [], true];
});

it('等它移到，再收尾；途中画面能操作', async () => {
  const crossing = setup();
  const done = crossing.go(2, 1);
  await flushPromises();
  expect(calls).toEqual(['keep true', 'load', 'travel 2']);
  expect(crossing.travelling.value).toBe(true);
  swaps[0]!();
  expect(calls[calls.length - 1]).toBe('keep false');
  arrivals[0]!();
  expect(await done).toBe(true);
  expect(calls).toContain('settle');
  expect(crossing.busy.value || crossing.travelling.value).toBe(false);
});

it('途中改去别处：不收尾，原来那次的数据到了也不换', async () => {
  const crossing = setup();
  const first = crossing.go(2, 1);
  await flushPromises();
  const second = crossing.go(3, 2);
  arrivals[0]!();
  expect(await first).toBe(false);
  expect(calls).not.toContain('settle');
  calls.length = 0;
  swaps[0]!();
  expect(calls).toEqual([]);
  arrivals[1]!();
  expect(await second).toBe(true);
});

it('途中回到星图：画面停住再淡出，不先跳到终点', async () => {
  const crossing = setup();
  void crossing.go(2, 1);
  await flushPromises();
  calls.length = 0;
  const done = crossing.go(undefined, 2);
  await flushPromises();
  expect(calls[0]).toBe('halt');
  expect(calls).not.toContain('exit');
  expect(calls).not.toContain('settle');
  vi.waitFor(() => expect(crossing.layer.value).toBe('star'));
  expect(await done).toBe(true);
  expect(crossing.layer.value).toBe('star');
});

it('有一头没有真实位置：淡出再淡入', async () => {
  known = false;
  const crossing = setup();
  expect(await crossing.go(31000005, 1)).toBe(true);
  expect(calls).toContain('approach');
  expect(crossing.travelling.value).toBe(false);
});
