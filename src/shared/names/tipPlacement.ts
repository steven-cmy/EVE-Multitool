import type { Box, Size } from '@/shared/ui/popoverPlacement';

const GAP = 6;
const EDGE = 4;

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/** 按 上、下、右、左 找一个不压住文字、也不压住已有弹窗的位置；都会压住时取压得最少的 */
export function placeTip(
  anchor: Box,
  size: Size,
  viewport: Size,
  occupied: readonly Box[],
): { left: number; top: number } {
  const middle = (anchor.top + anchor.bottom - size.height) / 2;
  const spots = [
    [anchor.left, anchor.top - GAP - size.height],
    [anchor.left, anchor.bottom + GAP],
    [anchor.right + GAP, middle],
    [anchor.left - GAP - size.width, middle],
  ].map(([x, y]) => {
    const left = Math.max(EDGE, Math.min(x!, viewport.width - EDGE - size.width));
    const top = Math.max(EDGE, Math.min(y!, viewport.height - EDGE - size.height));
    const box = { left, top, right: left + size.width, bottom: top + size.height };
    const covered = [anchor, ...occupied].reduce((sum, other) => sum + overlap(box, other), 0);
    return { left, top, covered };
  });
  const best = spots.reduce((a, b) => (b.covered < a.covered ? b : a));
  return { left: best.left, top: best.top };
}
