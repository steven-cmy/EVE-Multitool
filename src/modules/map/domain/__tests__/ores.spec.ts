import { expect, it } from 'vitest';
import type { MapSystem } from '@/shared/route/types';
import { COLORINGS } from '../coloring';
import { ORES, parseOres } from '../ores';

it('一行是 ID 和成对的矿石、数量；没有读到客户端数据时报错，不当成没有矿石', () => {
  const rows = parseOres(1, [[30, 462, 8, 460, 2], [31]]);
  expect(rows.get(30)).toEqual(
    new Map([
      [462, 8],
      [460, 2],
    ]),
  );
  expect(rows.get(31)?.size).toBe(0);
  expect(() => parseOres(0, [])).toThrow();
});

it('十二种矿石，分组和代表物品都不重复', () => {
  const pairs = Object.values(ORES);
  expect(pairs).toHaveLength(12);
  expect(new Set(pairs.flat()).size).toBe(24);
});

it('按所选矿石的小行星数上色，没有的星系是 0', () => {
  const ore = COLORINGS.find(({ id }) => id === 'ore')!;
  const ores = parseOres(1, [
    [30, 462, 8],
    [31, 460, 2],
  ]);
  expect([...ore.values!({ ores }, 'veldspar')!]).toEqual([
    [30, 8],
    [31, 0],
  ]);
  expect(ore.values!({}, 'veldspar')).toBeUndefined();
  const colors = [30, 31].map((id) =>
    ore.color({ id } as MapSystem, {
      sources: {},
      values: ore.values!({ ores }, 'veldspar'),
      scale: [{ min: 1, color: 'red' }],
    }),
  );
  expect(colors[0]).toBe('red');
  expect(colors[1]).not.toBe('red');
});
