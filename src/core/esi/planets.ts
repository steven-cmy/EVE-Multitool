/** ESI 殖民地（行星）响应的类型。 */

export interface EsiPlanetSummary {
  last_update: string;
  num_pins: number;
  owner_id: number;
  planet_id: number;
  planet_type: string;
  solar_system_id: number;
  upgrade_level: number;
}

export interface EsiPin {
  pin_id: number;
  type_id: number;
  install_time?: string;
  expiry_time?: string;
  last_cycle_start?: string;
  schematic_id?: number;
  extractor_details?: {
    cycle_time?: number;
    head_radius?: number;
    heads: { head_id: number }[];
    product_type_id?: number;
    qty_per_cycle?: number;
  };
  factory_details?: { schematic_id: number };
}

export interface EsiPlanetDetail {
  pins: EsiPin[];
  links?: unknown[];
  routes?: unknown[];
}

export interface PlanetsData {
  planets: EsiPlanetSummary[];
  /** planet_id → 详情 */
  details: Record<number, EsiPlanetDetail>;
}
