import { bracketUrl } from '@/shared/ui/brackets/icons';
import type { BodyKind } from '../domain/systemBodies';

/** 各类实体在游戏里的图标 */
export const BODY_ICONS: Record<BodyKind, string> = {
  star: bracketUrl('sun'),
  effect: bracketUrl('sun'),
  planet: bracketUrl('planet'),
  moon: bracketUrl('moon'),
  belt: bracketUrl('asteroidmedium'),
  gate: bracketUrl('stargate'),
  station: bracketUrl('station'),
};
