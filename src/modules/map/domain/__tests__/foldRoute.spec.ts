import { expect, it } from 'vitest';
import type { MapSystem } from '@/shared/route/types';
import { foldRoute } from '../foldRoute';

const route = [1, 2, 3, 4, 5, 6].map((id) => ({ id }) as MapSystem);
const shape = (stops: number[], expanded = false, of = route) =>
  foldRoute(of, stops, expanded).map((line) => line.system?.id ?? `+${line.count}`);

it('只留起点、途经点、终点，中间的并成一行', () => {
  expect(shape([1, 4, 6])).toEqual([1, '+2', 4, '+1', 6]);
  expect(shape([1, 6], true)).toEqual([1, 2, 3, 4, 5, 6]);
});
it('相邻的站之间没有折叠行；走不通时也列出最后到达的星系', () => {
  expect(shape([1, 2, 3], false, route.slice(0, 3))).toEqual([1, 2, 3]);
  expect(shape([1, 9])).toEqual([1, '+4', 6]);
});
