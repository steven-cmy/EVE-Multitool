/** zKillboard 统计里的活跃时段：7 天（0 = 周日）× 24 小时（EVE 时间） */
export type ActivityGrid = number[][];

/** 一天可能是 24 项数组，也可能是只列非零小时的对象；没有任何击杀时返回 undefined */
export function activityGrid(raw: Record<string, unknown> | undefined): ActivityGrid | undefined {
  const grid = Array.from({ length: 7 }, (_, day) => {
    const hours = (raw?.[day] ?? {}) as Record<string, unknown>;
    return Array.from({ length: 24 }, (_, hour) => Number(hours[hour]) || 0);
  });
  return grid.some((day) => day.some((kills) => kills > 0)) ? grid : undefined;
}
