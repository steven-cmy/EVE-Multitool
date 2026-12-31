export interface ShowPlace {
  path: string;
  /** 放多少秒 */
  lasts: number;
  translation?: number[];
}
type Variables = Record<string, number>;

/** 有光明之子的那座星门 */
export const CLOUD_GATE: number;
/** Jita 4-4 的物品类型 */
export const JITA: number;
export const CLOUD_ON: Variables;
export const CLOUD_OFF: Variables;
export const CLOUD_STILL: Variables;
export const CLOUD_FADE: number;
export const STATION_DARK: Variables;
export const STATION_BRIGHT: Variables;
export const FIREWORKS_AFTER: number;
export const FIREWORKS_DARK: number;
export type ShowKind = 'cloud' | 'fireworks';
export const REACH: Record<ShowKind, number>;
export function cloudShow(): ShowPlace[];
export function fireworksShow(random?: () => number): ShowPlace[];
