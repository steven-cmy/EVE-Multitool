import { COLORINGS } from './coloring';

/** 上次在图下方选的功能和它自己的选项，写法和地址栏一样；只存在这台浏览器里 */
const KEY = 'map.mode';
const FIELDS = ['color', 'variant', 'period', 'players', 'entity', 'edays'] as const;
export type SavedMode = Partial<Record<(typeof FIELDS)[number], string>>;

/**
 * 没存过或存的已经不能用时返回空，图上按安全等级着色；存的内容不动，能用时再恢复。
 * `canRead`：登录角色授权了这种财产
 */
export function loadMode(
  canRead: (kind: string) => boolean,
  storage: Pick<Storage, 'getItem'> = localStorage,
): SavedMode {
  try {
    const value = JSON.parse(storage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    const saved: SavedMode = {};
    for (const field of FIELDS) {
      const text = value?.[field];
      if (typeof text === 'string') saved[field] = text;
    }
    const known = COLORINGS.find((c) => c.id === saved.color);
    if (!known) return {};
    if (known.variants && !known.variants.includes(saved.variant ?? '')) return {};
    if (known.id === 'mine' && !canRead(saved.variant!)) return {};
    if (known.id === 'entity' && !saved.entity) return {};
    return saved;
  } catch {
    return {};
  }
}

export function saveMode(mode: SavedMode, storage: Pick<Storage, 'setItem'> = localStorage): void {
  try {
    storage.setItem(KEY, JSON.stringify(mode));
  } catch {
    // 存储已满或被禁用：下次从安全等级开始
  }
}
