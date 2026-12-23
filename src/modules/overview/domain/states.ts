/**
 * 总览状态和颜色名。
 *
 * 编号和颜色名都从真实导出文件里统计得来；文件只存编号和颜色名，
 * 不存名称和 RGB，所以界面上的状态名称和预览颜色是近似，以客户端显示为准。
 */

/** 可用作色标和背景的状态，顺序是客户端默认的优先级（靠前的先匹配） */
export const APPEARANCE_STATES = [
  13, 44, 52, 11, 12, 14, 15, 16, 45, 49, 19, 18, 9, 51, 50, 53, 10, 21, 17, 48, 66, 68,
] as const;

/** 残骸状态只在过滤预设里出现，不会出现在色标和背景里 */
export const FILTER_ONLY_STATES = [36, 37] as const;

/** 游戏已移除的状态：20 有悬赏。界面不列出，也不参与预览；旧文件里的内容原样保留 */
export const REMOVED_STATES: ReadonlySet<number> = new Set([20]);

export const FILTER_STATES: readonly number[] = [...APPEARANCE_STATES, ...FILTER_ONLY_STATES];

/** 客户端认得的全部颜色名 → 预览用的颜色 */
export const STATE_COLORS: Record<string, string> = {
  white: '#b3b3b3',
  red: '#bf0000',
  orange: '#ff5900',
  yellow: '#ffb300',
  green: '#1a991a',
  turquoise: '#00a191',
  darkTurquoise: '#005754',
  blue: '#3380ff',
  darkBlue: '#002699',
  indigo: '#4d0080',
  purple: '#9926e6',
  black: '#000000',
};

/** 文件里没写颜色的状态由客户端决定；这里只给预览一个近似颜色 */
const FALLBACK: Record<number, string> = {
  9: '#bf0000',
  10: '#ffb300',
  11: '#9926e6',
  12: '#1a991a',
  13: '#bf0000',
  14: '#002699',
  15: '#002699',
  16: '#3380ff',
  17: '#b3b3b3',
  18: '#ff5900',
  19: '#bf0000',
  21: '#3380ff',
  44: '#ff5900',
  45: '#4d0080',
  48: '#b3b3b3',
  49: '#002699',
  50: '#ffb300',
  51: '#bf0000',
  52: '#00a191',
  53: '#ff5900',
  66: '#1a991a',
  68: '#ffb300',
};

/** 文件里没写是否闪烁时，客户端默认闪烁的项 */
export const DEFAULT_BLINKS: ReadonlySet<string> = new Set([
  'flag_50',
  'flag_51',
  'flag_52',
  'background_13',
  'background_44',
]);

export const fallbackColor = (state: number): string => FALLBACK[state] ?? '#808080';
