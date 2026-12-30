// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZOOM_PER_PIXEL } from '@/shared/orbit/zoom';
import { MapZoom } from '@/shared/orbit/mapZoom';

let zoom = 0;
let still = false;
const wake = vi.fn();
/** 远近的对数在 -1 到 1 之间 */
const make = () =>
  new MapZoom({
    room: () => ({ nearer: 1 - zoom, farther: zoom + 1 }),
    apply: (amount) => (zoom += amount),
    wake,
    still: () => still,
  });
const wheel = (deltaY: number) => new WheelEvent('wheel', { deltaY });
const run = (map: MapZoom) => {
  for (let i = 0; map.moving && i < 200; i++) {
    vi.advanceTimersByTime(16);
    map.step();
  }
};

beforeEach(() => {
  vi.useFakeTimers();
  zoom = 0;
  still = false;
});
afterEach(() => vi.useRealTimers());

describe('地图的滚轮和加减号', () => {
  it('鼠标的一格分几帧走完，触控板的小步直接生效', () => {
    const map = make();
    map.wheel(wheel(100));
    expect(zoom).toBe(0);
    run(map);
    expect(zoom).toBeCloseTo(100 * ZOOM_PER_PIXEL);
    map.wheel(wheel(8));
    expect(map.moving).toBe(false);
    expect(zoom).toBeCloseTo(108 * ZOOM_PER_PIXEL);
  });

  it('滚过头也停在头上，往回滚马上掉头', () => {
    const map = make();
    for (let i = 0; i < 40; i++) map.wheel(wheel(100));
    run(map);
    expect(zoom).toBeCloseTo(1);
    map.wheel(wheel(-100));
    vi.advanceTimersByTime(16);
    map.step();
    expect(zoom).toBeLessThan(1);
  });

  it('加号靠近，减号远离', () => {
    const map = make();
    map.key(0.75);
    run(map);
    expect(zoom).toBeCloseTo(-Math.log(0.75));
    map.key(1 / 0.75);
    run(map);
    expect(zoom).toBeCloseTo(0);
  });

  it('减少动态效果时直接到位', () => {
    still = true;
    const map = make();
    map.wheel(wheel(100));
    expect(map.moving).toBe(false);
    expect(zoom).toBeCloseTo(100 * ZOOM_PER_PIXEL);
  });

  describe('到头以后', () => {
    const shares: (number | undefined)[] = [];
    const last = () => shares[shares.length - 1];
    const edged = (side: 'nearer' | 'farther') => {
      shares.length = 0;
      return new MapZoom({
        room: () => ({ nearer: 1 - zoom, farther: zoom + 1 }),
        apply: (amount) => (zoom += amount),
        wake,
        still: () => still,
        edge: { side, on: (share) => shares.push(share) },
      });
    };

    it('一格没走完就算到头；停一下再滚两格报 1，往回滚报离开', () => {
      const map = edged('nearer');
      for (let i = 0; i < 10; i++) map.wheel(wheel(100));
      expect(last()).toBe(0);
      run(map);
      expect(Math.max(...shares.map((share) => share ?? 0))).toBe(0);
      vi.advanceTimersByTime(300);
      map.wheel(wheel(100));
      expect(last()).toBeLessThan(1);
      map.wheel(wheel(100));
      expect(last()).toBe(1);
      map.wheel(wheel(-100));
      expect(last()).toBeUndefined();
    });

    it('星系里面看缩小那一头；按住减号不算', () => {
      const map = edged('farther');
      zoom = -1;
      map.key(1 / 0.75);
      map.key(1 / 0.75, true);
      expect(last()).toBe(1);
      map.release();
      expect(last()).toBe(0);
      zoom = 0;
      map.key(1 / 0.75);
      for (let i = 0; i < 20; i++) map.key(1 / 0.75, true);
      expect(last()).toBe(0);
    });

    it('双指：第二根手指按下时已经到头的才算', () => {
      const map = edged('nearer');
      zoom = 1;
      map.pinch(0.2, true);
      map.pinch(0.2, false);
      expect(last()).toBe(1);
      map.release();
      zoom = 0.5;
      map.pinch(0.5, true);
      zoom = 1;
      map.pinch(0.5, false);
      expect(last()).toBe(0);
    });
  });
});
