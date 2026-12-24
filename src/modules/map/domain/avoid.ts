/** 要避开的星系：只存在这台浏览器里 */
const KEY = 'map.avoid';

export const loadAvoid = (storage: Pick<Storage, 'getItem'> = localStorage): number[] => {
  try {
    const value = JSON.parse(storage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(value)
      ? value.filter((id): id is number => Number.isInteger(id) && id > 0)
      : [];
  } catch {
    return [];
  }
};

export const saveAvoid = (
  ids: readonly number[],
  storage: Pick<Storage, 'setItem'> = localStorage,
): void => {
  try {
    storage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // 存储已满或被禁用：本次会话里仍然有效
  }
};
