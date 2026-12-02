/**
 * 星系间直线距离（光年），给订单列表的「距离」列和排序用（纯函数）。
 *
 * 数据：SDE mapSolarSystems 的 position 单位是米；构建脚本（scripts/build-sde-index.mjs）
 * 按 1 光年 = 9.4607304725808e15 米折成「0.001 光年」的整数存进 system-positions.json，
 * 精度约 0.001 光年，对显示的 1–2 位小数足够。
 */

/** 1 光年 = 9.4607304725808e15 米 */
export const METERS_PER_LIGHT_YEAR = 9.4607304725808e15;

/** 位置存储精度：每光年 1000 个单位 */
export const UNITS_PER_LIGHT_YEAR = 1000;

export type Position = readonly [number, number, number];

/** 米 → 存储单位（0.001 光年，取整）；构建脚本里是同样的换算 */
export const metersToUnits = (meters: number): number =>
  Math.round((meters / METERS_PER_LIGHT_YEAR) * UNITS_PER_LIGHT_YEAR);

/** [id, x, y, z] 行 → 星系 ID 到位置的映射 */
export const buildPositionMap = (
  rows: readonly (readonly [number, number, number, number])[],
): ReadonlyMap<number, Position> => new Map(rows.map(([id, x, y, z]) => [id, [x, y, z] as const]));

/** 两星系的直线距离（光年）；任一星系位置未知返回 undefined，同一星系为 0 */
export function distanceLy(
  positions: ReadonlyMap<number, Position>,
  from: number,
  to: number,
): number | undefined {
  if (from === to) return positions.has(from) ? 0 : undefined;
  const a = positions.get(from);
  const b = positions.get(to);
  if (!a || !b) return undefined;
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / UNITS_PER_LIGHT_YEAR;
}
