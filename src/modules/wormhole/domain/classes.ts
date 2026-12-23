/** 空间等级，沿用 SDE 的 wormholeClassID */
export const HIGH = 7;
export const LOW = 8;
export const NULL = 9;
export const THERA = 12;
export const POCHVEN = 25;

/** 虫洞星系的等级，按筛选栏里的顺序；12 是席拉，13 是小船破碎洞，14–18 是五个流浪者虫洞 */
export const SYSTEM_CLASSES = [1, 2, 3, 4, 5, 6, 13, THERA, 14, 15, 16, 17, 18] as const;

/** 固定洞可能的去向 */
export const STATIC_TARGETS = [1, 2, 3, 4, 5, 6, HIGH, LOW, NULL] as const;

/** 只有一个星系的等级（席拉、流浪者虫洞）：直接用星系名当等级名 */
export const isNamedClass = (id: number): boolean => id === THERA || (id >= 14 && id <= 18);

const COLORS: Record<number, string> = {
  1: '#6f8dff',
  2: '#4cc3d9',
  3: '#5fc77a',
  4: '#d9c04c',
  5: '#e08a3c',
  6: '#e86b63',
  [HIGH]: '#6fe0a0',
  [LOW]: '#e6d35c',
  [NULL]: '#e07a86',
};

export const classColor = (id: number): string => COLORS[id] ?? 'var(--text)';
