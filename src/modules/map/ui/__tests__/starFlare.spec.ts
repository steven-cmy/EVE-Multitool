/** 恒星的光晕：远近、方向、被挡住 */
import { expect, it, vi } from 'vitest';
import { drawFlare, flareLevel, openShare, streaksOf } from '../starFlare';

it('远处最亮，看得出圆盘以后退掉', () => {
  expect(flareLevel(5)).toBe(1);
  expect(flareLevel(19)).toBeCloseTo(0.5);
  expect(flareLevel(30)).toBe(0);
  expect(flareLevel(500)).toBe(0);
});

it('光条的方向和客户端一致：白太阳是竖的', () => {
  expect(streaksOf(3802)).toEqual(['across']);
  expect(streaksOf(10)).toEqual(['upright']);
  expect(streaksOf(45035)).toEqual(['upright']);
  expect(streaksOf(78350)).toEqual(['across', 'upright']);
});

it('中心被球挡住时没有，刚擦着边时变淡，离得远不受影响', () => {
  const ball = { x: 100, y: 100, size: 50 };
  expect(openShare([100, 100], [ball])).toBe(0);
  expect(openShare([146, 100], [ball])).toBe(0);
  expect(openShare([150, 100], [ball])).toBeCloseTo(0.5);
  expect(openShare([160, 100], [ball])).toBe(1);
  expect(openShare([0, 0], [])).toBe(1);
});

it('画完恢复画布的状态；没有亮度时不画', () => {
  const stops: string[] = [];
  const c = {
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    createRadialGradient: () => ({ addColorStop: (_: number, color: string) => stops.push(color) }),
  };
  drawFlare(c as never, [10, 10], '#ffdf8f', 3802, 0, 800);
  expect(c.fillRect).not.toHaveBeenCalled();
  drawFlare(c as never, [10, 10], '#ffdf8f', 3802, 1, 800);
  expect(c.fillRect).toHaveBeenCalledTimes(5);
  expect(c.save.mock.calls.length).toBe(c.restore.mock.calls.length);
  expect(stops.every((color) => /^#[0-9a-f]{8}$/.test(color))).toBe(true);
});
