/** 本地标记：只存在这台浏览器里 */
const KEY = 'map.marks';

export interface SystemMark {
  note: string;
}

export type Marks = Record<number, SystemMark>;

export const loadMarks = (storage: Pick<Storage, 'getItem'> = localStorage): Marks => {
  try {
    const value = JSON.parse(storage.getItem(KEY) ?? '{}') as unknown;
    return value && typeof value === 'object' ? (value as Marks) : {};
  } catch {
    return {};
  }
};

export const saveMarks = (marks: Marks, storage: Pick<Storage, 'setItem'> = localStorage): void => {
  try {
    storage.setItem(KEY, JSON.stringify(marks));
  } catch {
    // 存储已满或被禁用：本次会话里仍然有效
  }
};
