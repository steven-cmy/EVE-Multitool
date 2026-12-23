import type { EsiGet } from './types';

/** ESI 殖民地（行星）响应的类型。 */

export type EsiPlanetSummary = EsiGet<'/characters/{character_id}/planets'>[number];
export type EsiPlanetDetail = EsiGet<'/characters/{character_id}/planets/{planet_id}'>;
export type EsiPin = EsiPlanetDetail['pins'][number];

export interface PlanetsData {
  planets: EsiPlanetSummary[];
  /** planet_id → 详情 */
  details: Record<number, EsiPlanetDetail>;
}
