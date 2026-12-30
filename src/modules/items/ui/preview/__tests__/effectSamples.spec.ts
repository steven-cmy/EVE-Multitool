/** 特效的动画：两次采样之间怎么过渡，哪些光片要按 sRGB 换算 */
import { describe, expect, it } from 'vitest';
import { gainOf, nowOf, sampleAt } from '../effects';

describe('sampleAt', () => {
  it('数字和数组在两次采样之间过渡，最后一次接回第一次', () => {
    expect(sampleAt('color', [0, 1, 2, 1], 0.125)).toBe(0.5);
    expect(sampleAt('color', [0, 1, 2, 1], 0.875)).toBe(0.5);
    expect(
      sampleAt(
        'matrix',
        [
          [0, 10],
          [2, 20],
          [4, 30],
          [2, 20],
        ],
        0.125,
      ),
    ).toEqual([1, 15]);
    expect(sampleAt('scrolls', [[[0]], [[2]], [[4]], [[2]]], 0.125)).toEqual([[1]]);
  });

  it('突然跳过去的不过渡，开关直接换', () => {
    // 闪一下：0 → 1 → 0
    expect(sampleAt('color', [0, 0, 1, 1, 0, 0], 1.9 / 6)).toBe(0);
    // 一路往前走，走完从头再来
    expect(sampleAt('position', [[0], [1], [2], [3], [4], [5], [6], [7]], 7.9 / 8)).toEqual([7]);
    expect(sampleAt('shown', [true, false], 0.4)).toBe(true);
    expect(sampleAt('shown', [true, false], 0.6)).toBe(false);
  });

  it('两层贴图在相邻的两步里先后从头再来：各自直接换，不倒着扫一遍', () => {
    // 十步走完一圈，第二层晚一步
    const values = Array.from({ length: 10 }, (_, i) => [i / 10, ((i + 9) % 10) / 10]);
    expect(sampleAt('scrolls', values, 9.5 / 10)).toEqual([0.9, expect.closeTo(0.85)]);
    expect(sampleAt('scrolls', values, 0.5 / 10)).toEqual([expect.closeTo(0.05), 0.9]);
  });

  it('贴图取哪一格不过渡', () => {
    const values = [[[0, 0.625]], [[0, 0.25]], [[0, 0.375]], [[0, 0.5]]];
    expect(sampleAt('transforms', values, 0.5 / 4)).toEqual(values[0]);
  });

  it('序列帧绕过一圈时走近的那一边', () => {
    // 0.75 往前一步是 1.0，存成 0
    expect(sampleAt('at', [0, 0.25, 0.5, 0.75], 0.875)).toBeCloseTo(0.875);
  });

  it('每秒 60 次都有新的位置，不再停在每秒 16 次的采样上', () => {
    const values = Array.from({ length: 240 }, (_, i) => [Math.sin((i / 240) * 2 * Math.PI)]);
    const item = { loops: { matrix: { period: 15, values } } } as never;
    const seen = new Set(
      Array.from({ length: 60 }, (_, i) => String(Object.values(nowOf(item, 2 + i / 60))[1])),
    );
    expect(seen.size).toBe(60);
  });
});

it('放大几倍按颜色乘边缘的强弱算，会变的取最大的', () => {
  expect(gainOf({ color: [0.5, 0.1, 0], fresnel: [1, -2] })).toBe(1);
  expect(
    gainOf({
      color: [0.5, 0.1, 0],
      fresnel: [1, 0],
      loops: {
        fresnel: {
          period: 1,
          values: [
            [1, 0],
            [1, 64],
          ],
        },
      },
    }),
  ).toBe(32);
});
