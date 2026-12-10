/** 各拨的颜色：时间线图和分享图共用；`other` 固定灰色 */
export const SIDE_COLORS = ['#5aa9e6', '#e66a5a', '#e6c35a', '#7bc67b', '#b58ae0'];
export const OTHER_COLOR = '#8a98a5';

export const sideColor = (id: string, index: number): string =>
  id === 'other' ? OTHER_COLOR : SIDE_COLORS[index % SIDE_COLORS.length]!;
