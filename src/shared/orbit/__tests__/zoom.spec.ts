import { describe, expect, it } from 'vitest';
import { Glide, isNotch, wheelPixels } from '../zoom';

const wheel = (deltaY: number, deltaMode = 0, ctrlKey = false) => ({ deltaY, deltaMode, ctrlKey });
const finish = (glide: Glide, from: number) => {
  let sum = 0;
  for (let now = from + 16; glide.moving; now += 16) sum += glide.step(now);
  return sum;
};

describe('平滑缩放', () => {
  it('一格走完总量不变，走完就停', () => {
    const glide = new Glide();
    glide.push(100, 0);
    expect(glide.step(16)).toBeLessThan(40);
    expect(finish(glide, 16)).toBeGreaterThan(60);
    expect(glide.moving).toBe(false);
    glide.push(100, 1000);
    expect(finish(glide, 1000)).toBeCloseTo(100);
  });

  it('到头以后剩下的量不越积越多', () => {
    const glide = new Glide();
    glide.push(300, 0);
    glide.limit(-50, 120);
    expect(glide.rest).toBe(120);
    glide.push(-300, 1);
    glide.limit(-50, 120);
    expect(glide.rest).toBe(-50);
    glide.limit(0, 0);
    expect(glide.moving).toBe(false);
  });

  it('滚动量换成像素：向下滚是靠近，触控板双指张开是靠近', () => {
    expect(wheelPixels(wheel(100), false)).toBe(100);
    expect(wheelPixels(wheel(3, 1), false)).toBe(99);
    expect(wheelPixels(wheel(1, 2), false)).toBe(100);
    expect(wheelPixels(wheel(-5, 0, true), false)).toBe(50);
    // 真按着 Ctrl 滚轮：方向相反，不放大十倍
    expect(wheelPixels(wheel(100, 0, true), true)).toBe(-100);
    expect(wheelPixels(wheel(5000), false)).toBe(300);
  });

  it('分得开鼠标的一格和触控板的小步', () => {
    expect(isNotch(wheel(100))).toBe(true);
    expect(isNotch(wheel(-100))).toBe(true);
    expect(isNotch(wheel(8))).toBe(false);
    expect(isNotch(wheel(3, 1))).toBe(true);
    expect(isNotch(wheel(100, 0, true))).toBe(false);
  });
});
