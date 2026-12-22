import { getImageUrl } from '@/core/images';
import { pickUiIcon } from '@/core/sde/uiIcon';

/** 分类 / 市场分组的小图标地址：本地界面图标优先，没有就用代表物品的图标（和 CrumbIcon 用的同一个） */
export const crumbIconUrl = (
  iconId: number | undefined,
  iconTypeId: number | undefined,
  size = 16,
): string | undefined => {
  const source = pickUiIcon(iconId, iconTypeId);
  if (source.kind === 'local') return source.url;
  const typeId = source.kind === 'type' ? source.typeId : iconTypeId;
  return typeId
    ? getImageUrl({ id: typeId, category: 'types', variation: 'icon', size: size > 32 ? 64 : 32 })
    : undefined;
};

/** 物品图标地址（和 TypeImage 用的同一个） */
export const typeIconUrl = (typeId: number): string | undefined => {
  try {
    return getImageUrl({ id: typeId, variation: 'icon', category: 'types' });
  } catch {
    return undefined;
  }
};
