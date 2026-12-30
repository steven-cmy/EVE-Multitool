import { getImageUrl } from '@/core/images';
import type { AbilityCode } from '../domain/spawns';

/** 每种能力用哪件装备的图标；扰频和扰断加底色 */
export const ABILITY_LOOK: Record<AbilityCode, { typeID: number; color?: string }> = {
  scram: { typeID: 447, color: '#d3202a' },
  disrupt: { typeID: 3242, color: '#e07b12' },
  web: { typeID: 526 },
  neut: { typeID: 533 },
  nos: { typeID: 12257 },
  paint: { typeID: 12709 },
  damp: { typeID: 1968 },
  track: { typeID: 2108 },
  guide: { typeID: 37543 },
  ecm: { typeID: 1957 },
  armor: { typeID: 11357 },
  shield: { typeID: 3596 },
};
export const abilityIcon = (code: AbilityCode) =>
  getImageUrl({ category: 'types', id: ABILITY_LOOK[code].typeID, variation: 'icon', size: 64 });

const icons = new Map<AbilityCode, Promise<HTMLImageElement>>();
/** 画在图上的图标，用到才取；读不到时不缓存 */
export function abilityImage(code: AbilityCode): Promise<HTMLImageElement> {
  let pending = icons.get(code);
  if (!pending) {
    const image = new Image();
    image.src = abilityIcon(code);
    pending = image.decode().then(() => image);
    pending.catch(() => icons.delete(code));
    icons.set(code, pending);
  }
  return pending;
}
