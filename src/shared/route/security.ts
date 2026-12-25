/** 安等的归类与显示（与游戏一致：0.45 起算高安，0 到 0.05 之间显示成 0.1） */
export type SecurityClass = 'high' | 'low' | 'null';

export const securityClass = (security: number): SecurityClass =>
  security >= 0.45 ? 'high' : security > 0 ? 'low' : 'null';

/**
 * 尽量避开低安和零安时，进入一个星系算几份代价：零安是低安的两倍，和 ESI 的 POST /route（preference Safer）一致。
 * 用 scripts/check-esi-routes.mjs 核对。
 */
export const unsafeWeight = (security: number): number =>
  ({ high: 0, low: 1, null: 2 })[securityClass(security)];

export const displaySecurity = (security: number): number => {
  if (security > 0 && security < 0.05) return 0.1;
  const rounded = Math.round(security * 10) / 10;
  return rounded === 0 ? 0 : rounded;
};

/** 按显示值取色，下标 0 是 0.0 及以下 */
const COLORS = [
  '#8d3163',
  '#722020',
  '#bc1116',
  '#ce440f',
  '#dc6c06',
  '#f5ff83',
  '#72e755',
  '#60dba3',
  '#4ecff8',
  '#3a9aeb',
  '#2c75e2',
];

/** -0.1 到 -1.0，从 0.0 的颜色接着变亮，避开蓝色和红色 */
const NULL_COLORS = [
  '#a23279',
  '#b43694',
  '#c440b4',
  '#d052d1',
  '#d76aeb',
  '#d985fe',
  '#d6a6ff',
  '#d9c0ff',
  '#e1d8fe',
  '#eeecfd',
];

/** `splitNull`：-0.1 到 -1.0 各用一种颜色；不给时和游戏一样，0.0 及以下同色 */
export const securityColor = (security: number, splitNull = false): string => {
  const step = Math.min(10, Math.max(-10, Math.round(displaySecurity(security) * 10)));
  return splitNull && step < 0 ? NULL_COLORS[-step - 1]! : COLORS[Math.max(0, step)]!;
};
