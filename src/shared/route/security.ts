/** 安等的归类与显示（与游戏一致：0.45 起算高安，0 到 0.05 之间显示成 0.1） */
export type SecurityClass = 'high' | 'low' | 'null';

export const securityClass = (security: number): SecurityClass =>
  security >= 0.45 ? 'high' : security > 0 ? 'low' : 'null';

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

export const securityColor = (security: number): string =>
  COLORS[Math.min(10, Math.max(0, Math.round(displaySecurity(security) * 10)))]!;
