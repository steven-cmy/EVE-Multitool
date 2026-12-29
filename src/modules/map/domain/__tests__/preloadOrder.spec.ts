import { expect, it } from 'vitest';
import { preloadOrder, type PreloadItem } from '../preloadOrder';

const item = (key: string, kind: PreloadItem['kind'], x: number, onward = false): PreloadItem => ({
  key,
  kind,
  position: [x, 0, 0],
  onward,
});
const keys = (items: PreloadItem[], x = 0) => preloadOrder(items, [x, 0, 0]).map(({ key }) => key);

it('路线的下一座星门、星门、空间站、行星和恒星、小行星带、卫星，同一类从近到远', () => {
  const items = [
    item('moon', 'moon', 0),
    item('belt', 'belt', 0),
    item('planet', 'planet', 5),
    item('star', 'star', 1),
    item('station far', 'station', 9),
    item('station near', 'station', -2),
    item('gate', 'gate', 1),
    item('next gate', 'gate', 100, true),
  ];
  expect(keys(items)).toEqual([
    'next gate',
    'gate',
    'station near',
    'station far',
    'star',
    'planet',
    'belt',
    'moon',
  ]);
  expect(keys(items, 9).slice(2, 4)).toEqual(['station far', 'station near']);
});

it('同款只留最前面的；没有路线时按距离', () => {
  const items = [
    item('a', 'gate', 3),
    item('b', 'gate', 2),
    item('a', 'gate', 1),
    item('a', 'station', 0),
  ];
  expect(keys(items)).toEqual(['a', 'b']);
  expect(preloadOrder(items, [0, 0, 0])[0]!.position[0]).toBe(1);
});
