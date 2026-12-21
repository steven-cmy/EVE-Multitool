/** 弹窗和触发元素、视口边缘的最小间距 */
export const EDGE = 8;
export const GAP = 6;

export type PopoverSide = 'right' | 'left' | 'bottom' | 'top';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Placement {
  side: PopoverSide;
  left: number;
  top: number;
  maxHeight: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

/**
 * 按 右 → 左 → 下 → 上 选第一个放得下的方向；都放不下时取上下里空间大的一侧，
 * 靠最大高度和内部滚动兜底。结果保证离视口边缘至少 EDGE。
 */
export function placePopover(anchor: Box, viewport: Size, size: Size): Placement {
  const full = viewport.height - 2 * EDGE;
  const below = viewport.height - anchor.bottom - GAP - EDGE;
  const above = anchor.top - GAP - EDGE;
  const sideFits = (room: number) => room >= size.width && size.height <= full;
  const side: PopoverSide = sideFits(viewport.width - anchor.right - GAP - EDGE)
    ? 'right'
    : sideFits(anchor.left - GAP - EDGE)
      ? 'left'
      : below >= size.height
        ? 'bottom'
        : above >= size.height
          ? 'top'
          : below >= above
            ? 'bottom'
            : 'top';

  const beside = side === 'right' || side === 'left';
  const maxHeight = Math.max(0, beside ? full : side === 'bottom' ? below : above);
  const height = Math.min(size.height, maxHeight);
  const left =
    side === 'right'
      ? anchor.right + GAP
      : side === 'left'
        ? anchor.left - GAP - size.width
        : anchor.left;
  const top = beside
    ? anchor.top
    : side === 'bottom'
      ? anchor.bottom + GAP
      : anchor.top - GAP - height;
  return {
    side,
    left: clamp(left, EDGE, viewport.width - EDGE - size.width),
    top: clamp(top, EDGE, viewport.height - EDGE - height),
    maxHeight,
  };
}

export const offscreen = (anchor: Box, viewport: Size): boolean =>
  anchor.bottom <= 0 ||
  anchor.right <= 0 ||
  anchor.top >= viewport.height ||
  anchor.left >= viewport.width;
