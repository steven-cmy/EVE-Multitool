import { describe, expect, it } from 'vitest';
import { angularVelocity } from '../preview';
import { SAMPLES, type SampleObject } from '../samples';
import { compareRows, DEFAULT_SORTING, nextSorting, type Sorting } from '../sorting';

const base = SAMPLES.find((item) => item.id === 'war')!;
const row = (name: string, more: Partial<SampleObject> = {}, type = 'Rifter') => ({
  object: { ...base, tag: undefined, ...more },
  name,
  type,
});
const COLUMNS = ['ICON', 'DISTANCE', 'VELOCITY', 'NAME', 'TYPE', 'CORPORATION'];
const order = (rows: ReturnType<typeof row>[], sorting: Sorting, columns = COLUMNS) =>
  [...rows].sort(compareRows(sorting, columns)).map((item) => item.name);

describe('总览按列排序', () => {
  it('再点同一列就反向，换一列时方向不变', () => {
    const down = nextSorting(DEFAULT_SORTING, 'DISTANCE');
    expect(down).toEqual({ column: 'DISTANCE', ascending: false });
    expect(nextSorting(down, 'NAME')).toEqual({ column: 'NAME', ascending: false });
  });

  it('距离按数值排，不按显示的文字排', () => {
    const rows = [
      row('au', { distance: 7.8e12 }),
      row('km', { distance: 26_000 }),
      row('m', { distance: 9100 }),
    ];
    expect(order(rows, DEFAULT_SORTING)).toEqual(['m', 'km', 'au']);
    expect(order(rows, { column: 'DISTANCE', ascending: false })).toEqual(['au', 'km', 'm']);
  });

  it('没有速度的按 0 排', () => {
    const rows = [
      row('fast', { velocity: 1200 }),
      row('gate', { velocity: undefined }),
      row('slow', { velocity: 90 }),
    ];
    expect(order(rows, { column: 'VELOCITY', ascending: true })).toEqual(['gate', 'slow', 'fast']);
    expect(order(rows, { column: 'VELOCITY', ascending: false })).toEqual(['fast', 'slow', 'gate']);
  });

  it('文字不分大小写；相同时比右边的列', () => {
    const rows = [
      row('b', { corporation: 'ZZZ' }),
      row('C'),
      row('a'),
      row('b', { corporation: 'AAA' }),
    ];
    const sorted = [...rows].sort(compareRows({ column: 'NAME', ascending: true }, COLUMNS));
    expect(sorted.map((item) => item.name)).toEqual(['a', 'b', 'b', 'C']);
    expect(sorted[1]!.object.corporation).toBe('AAA');
  });

  it('这一列没有显示时按距离排', () => {
    const rows = [row('far', { distance: 5000 }), row('near', { distance: 10 })];
    expect(order(rows, { column: 'SIZE', ascending: false })).toEqual(['near', 'far']);
  });

  it('角速度的单位是度/秒', () => {
    const drone = { ...base, transversal: 35, distance: 2487 };
    expect(angularVelocity(drone)!.toFixed(2)).toBe('0.81');
    expect(angularVelocity({ ...base, transversal: undefined })).toBeUndefined();
  });
});
