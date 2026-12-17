/** 各拨的颜色：时间线图和分享图共用；`other` 固定灰色 */
export const SIDE_COLORS = ['#5aa9e6', '#e66a5a', '#e6c35a', '#7bc67b', '#b58ae0'];
export const OTHER_COLOR = '#8a98a5';

/** 颜色跟着 `side-N` 的编号走，团队按人数换了位置颜色也不变 */
export const sideColor = (id: string): string => {
  const n = Number(/^side-(\d+)$/.exec(id)?.[1] ?? 0);
  return n ? SIDE_COLORS[(n - 1) % SIDE_COLORS.length]! : OTHER_COLOR;
};
