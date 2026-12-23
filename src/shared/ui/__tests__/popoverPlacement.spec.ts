import { describe, expect, it } from 'vitest';
import { EDGE, offscreen, placePopover } from '../popoverPlacement';

const viewport = { width: 1200, height: 800 };
const size = { width: 340, height: 500 };
const anchor = (left: number, top: number, width = 200, height = 30) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

describe('placePopover', () => {
  it.each([
    ['左上角', anchor(0, 0), 'right'],
    ['右上角', anchor(1000, 0), 'left'],
    ['左下角', anchor(0, 770), 'right'],
    ['右下角', anchor(1000, 770), 'left'],
    ['右边缘', anchor(1000, 300), 'left'],
    ['底边缘整行', anchor(0, 770, 1200), 'top'],
  ])('%s', (_name, box, side) => {
    const result = placePopover(box, viewport, size);
    expect(result.side).toBe(side);
    expect(result.left).toBeGreaterThanOrEqual(EDGE);
    expect(result.left + size.width).toBeLessThanOrEqual(viewport.width - EDGE);
    expect(result.top).toBeGreaterThanOrEqual(EDGE);
    expect(result.top + Math.min(size.height, result.maxHeight)).toBeLessThanOrEqual(
      viewport.height - EDGE,
    );
  });

  it('哪边都放不下时取空间大的一侧并限制高度', () => {
    const result = placePopover(anchor(0, 100, 1200), viewport, { width: 340, height: 2000 });
    expect(result.side).toBe('bottom');
    expect(result.maxHeight).toBe(800 - 130 - 6 - EDGE);
  });

  it('触发元素滚出视口', () => {
    expect(offscreen(anchor(0, -40), viewport)).toBe(true);
    expect(offscreen(anchor(0, 10), viewport)).toBe(false);
  });
});
