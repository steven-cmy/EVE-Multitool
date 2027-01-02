import { describe, expect, it } from 'vitest';
import type { WormholeSkies } from '../../../../../scripts/wormholeSkies.mjs';
import type { WormholeType } from '../data';
import {
  haloSize,
  destinationOf,
  identifyQuery,
  lookalikes,
  mainTones,
  parseIdentify,
  setOf,
  sizesByClass,
  viewsFor,
  zoneAt,
} from '../views';

const skies: WormholeSkies = {
  classes: { 1: 'w1', 2: 'w2', 3: 'w3', 13: 'w0', 12: 'w0' },
  regions: [
    [1, { en: 'Genesis' }, 'a01', ['high', 'low']],
    [2, { en: 'Sinq Laison' }, 'g01', ['high']],
    [3, { en: 'Exordium' }, 'g01', ['high']],
    [4, { en: 'Pochven' }, 'a08', ['pochven']],
  ],
};

describe('viewsFor', () => {
  it('虫洞空间按等级，13 级、席拉和流浪者是同一张', () => {
    expect(viewsFor('c13', skies).map(({ sky }) => sky)).toEqual(['w1', 'w2', 'w3']);
    expect(viewsFor('other', skies)).toMatchObject([
      { sky: 'w0', classes: [13, 12, 14, 15, 16, 17, 18] },
    ]);
  });
  it('已知空间按星域，共用一张图的合成一项', () => {
    const high = viewsFor('high', skies);
    expect(high.map(({ regions }) => regions.map(({ id }) => id))).toEqual([[1], [2, 3]]);
    expect(viewsFor('low', skies)).toHaveLength(1);
    expect(viewsFor('pochven', skies)).toHaveLength(1);
  });
  it('图在哪份文件里', () => {
    expect([setOf('c6'), setOf('other'), setOf('pochven'), setOf('null')]).toEqual([
      'space',
      'space',
      'empire',
      'null',
    ]);
  });
});

it('光晕大小按单次质量；来源一侧也算有这种大小的虫洞', () => {
  expect([5e6, 62e6, 375e6, 410e6, 1e9, 2e9].map(haloSize)).toEqual([
    'small',
    'medium',
    'large',
    'large',
    'xl',
    'xl',
  ]);
  const type = (target: number | undefined, jump: number, origins: number[]) =>
    ({ target, jump, origins }) as WormholeType;
  const sizes = sizesByClass([type(5, 2e9, [9]), type(1, 62e6, [5]), type(undefined, 0, [3])]);
  expect([...sizes]).toEqual([
    [5, new Set(['xl', 'medium'])],
    [9, new Set(['xl'])],
    [1, new Set(['medium'])],
  ]);
});

it('主色可以有几种，占得少的不算', () => {
  const size = 32;
  const image = (pick: (x: number) => number[]) => {
    const rgba = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i++) rgba.set([...pick(i % size), 255], i * 4);
    return rgba;
  };
  expect(
    mainTones(
      image(() => [120, 120, 125]),
      size,
    ),
  ).toEqual(new Set(['grey']));
  expect(
    mainTones(
      image((x) => (x < 16 ? [200, 30, 20] : [30, 60, 200])),
      size,
    ),
  ).toEqual(new Set(['red', 'blue']));
  expect(
    mainTones(
      image((x) => (x === 4 ? [30, 200, 60] : [200, 30, 40])),
      size,
    ),
  ).toEqual(new Set(['red']));
});

it('相似的图不含自己', () => {
  expect(lookalikes('g09')).toEqual(['a09']);
  expect(lookalikes('c02')).toEqual([]);
});

it('网址参数来回一致，认不出的忽略', () => {
  const state = { to: 'null', size: 'xl', tone: 'blue', sky: 'c10' } as const;
  expect(parseIdentify(identifyQuery(state))).toEqual(state);
  expect(identifyQuery(parseIdentify({ to: 'x', size: '1', sky: ['a'] }))).toEqual({});
});

it('点在哪个区', () => {
  const shape = { x: 0.1, y: 0, core: 0.2, halo: 0.4 };
  expect(zoneAt(shape, 0.1, 0.19)).toBe('core');
  expect(zoneAt(shape, 0.1, 0.3)).toBe('halo');
  expect(zoneAt(shape, -0.35, 0)).toBeUndefined();
});

it('空间等级对应的去向', () => {
  expect([1, 5, 6, 7, 8, 9, 12, 13, 25].map(destinationOf)).toEqual([
    'c13',
    'c45',
    'c6',
    'high',
    'low',
    'null',
    'other',
    'other',
    'pochven',
  ]);
});

it('画面写进地址，默认的成品图不写', () => {
  const state = parseIdentify({ view: 'live' });
  expect(state.view).toBe('live');
  expect(identifyQuery(state)).toEqual({ view: 'live' });
  expect(identifyQuery({ ...state, view: 'picture' })).toEqual({});
});
