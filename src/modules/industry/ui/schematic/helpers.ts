import { getImageUrl } from '@/core/images';

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export const iconUrl = (typeID: number | undefined, variation: 'bp' | 'bpc' | 'icon') => {
  if (!typeID) {
    return '';
  }
  try {
    return getImageUrl({ id: typeID, variation, category: 'types', size: 128 });
  } catch {
    return '';
  }
};
