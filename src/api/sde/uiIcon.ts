import iconIds from './uiIconIds.json';

/**
 * 界面图标（市场分组、分类、分组、属性等用 iconID 的图标）。
 *
 * 图标来自 TurtleTools 提取的游戏图标，构建时只打包站内用到的子集
 * （scripts/build-ui-icons.mjs），以 iconID 命名放在 public/ui-icons/。
 * 不在子集里的条目由调用方回退到代表物品的图标。
 */
const available = new Set<number>(iconIds);

/** 有本地图标时返回它的地址（同域静态文件），否则返回 undefined */
export function getUiIconUrl(
  iconId: number | undefined,
  ids: ReadonlySet<number> = available,
  baseUrl: string = import.meta.env.BASE_URL,
): string | undefined {
  // iconID 0 是 SDE 里的「没有图标」占位，当作没有，让调用方回退到代表物品
  if (!iconId || !ids.has(iconId)) return undefined;
  return `${baseUrl}ui-icons/${iconId}.png`;
}

export type UiIconSource =
  | { kind: 'local'; url: string }
  | { kind: 'type'; typeId: number }
  | { kind: 'none' };

/** 选图标：有 iconID 且在列表里用本地图标；否则用代表物品；都没有就是通用图标 */
export function pickUiIcon(
  iconId: number | undefined,
  representativeTypeId: number | undefined,
  ids?: ReadonlySet<number>,
  baseUrl?: string,
): UiIconSource {
  const url = getUiIconUrl(iconId, ids, baseUrl);
  if (url) return { kind: 'local', url };
  if (representativeTypeId) return { kind: 'type', typeId: representativeTypeId };
  return { kind: 'none' };
}
