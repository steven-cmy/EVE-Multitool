/** 恒星的颜色。按物品类型，和游戏里看到的一致；光谱型和温度对不上游戏里的颜色 */
const HUES = {
  blue: '#8fb8ff',
  white: '#e6edff',
  yellow: '#ffdf8f',
  orange: '#ffb066',
  red: '#ff7a52',
  pink: '#ffb3b8',
  purple: '#b9a0ff',
} as const;

/** SDE 里 mapStars 用到的全部类型 */
export const STAR_TYPES: Record<keyof typeof HUES, readonly number[]> = {
  blue: [9, 3796, 3801, 45034, 45046, 56083, 56084, 56085, 56097, 56098, 73909, 78350],
  white: [10, 3803, 45035, 45042],
  yellow: [6, 3802, 45030, 45041, 45047, 56082, 56086],
  orange: [7, 3798, 3800, 45031, 45032, 45037, 45039, 45040],
  red: [8, 45033],
  pink: [3797, 3799, 45036, 45038],
  purple: [34331],
};
const BY_TYPE = new Map(
  Object.entries(STAR_TYPES).flatMap(([hue, types]) =>
    types.map((id) => [id, HUES[hue as keyof typeof HUES]] as const),
  ),
);

/** 类型不认识时（新加的）按表面温度 */
export const starColor = (typeID: number, temperature = 5800): string =>
  BY_TYPE.get(typeID) ??
  (temperature > 9000
    ? HUES.blue
    : temperature > 6500
      ? HUES.white
      : temperature > 5000
        ? HUES.yellow
        : temperature > 3800
          ? HUES.orange
          : HUES.red);

export const BLACK_HOLE = 30575;
/** 虫洞效应恒星 */
const EFFECT_COLORS: Record<number, string> = {
  30574: '#ffcf9a', // 磁星
  30575: '#ff9a5c', // 黑洞外圈
  30576: '#ff7a5a', // 红巨星
  30577: '#a9ccff', // 脉冲星
  30669: '#8fd0ff', // 沃尔夫-拉叶星
  30670: '#d9c6ff', // 激变变星
};
export const effectColor = (typeID: number): string => EFFECT_COLORS[typeID] ?? '#b79cff';
