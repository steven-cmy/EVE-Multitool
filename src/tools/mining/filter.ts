/** 采矿页的类别过滤器：可多选，默认全选，选择记在本机 */
export type Category = 'ore' | 'ice' | 'moon' | 'gas';

export const CATEGORIES: Category[] = ['ore', 'ice', 'moon', 'gas'];
export const FILTER_KEY = 'mining-filter-v1';

export const isCategory = (value: unknown): value is Category => CATEGORIES.includes(value as Category);

/** 链接里的 ?mode= 只勾选对应类别（旧的采矿、采集链接），其次是上次的选择，默认全选 */
export const readFilter = (queryMode?: unknown): Category[] => {
  const mode = Array.isArray(queryMode) ? queryMode[0] : queryMode;
  if (isCategory(mode)) return [mode];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(FILTER_KEY) ?? 'null');
    if (Array.isArray(parsed)) {
      const picked = CATEGORIES.filter((item) => parsed.includes(item));
      if (picked.length > 0) return picked;
    }
  } catch {
    // 存储损坏或不可用时用默认值
  }
  return [...CATEGORIES];
};

export const writeFilter = (value: Category[]) => {
  try {
    localStorage.setItem(FILTER_KEY, JSON.stringify(CATEGORIES.filter((item) => value.includes(item))));
  } catch {
    // 忽略存储错误
  }
};
