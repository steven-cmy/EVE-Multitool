import { POCHVEN_REGION, ZARZAKH } from './jump';
import { securityClass } from './security';
import type { MapSystem } from './types';

/** 走星门时的限制，按 SDE 属性：disallowInHighSec（1970）、isCapitalSize（1785） */
export interface GateLimits {
  noHighsec: boolean;
  capitalSize: boolean;
}

/** 这艘船过星门进不去的星系 */
export const gateBlocked = (system: MapSystem | undefined, limits: GateLimits): boolean =>
  !!system &&
  ((limits.noHighsec &&
    (securityClass(system.security) === 'high' || system.regionID === POCHVEN_REGION)) ||
    (limits.capitalSize && system.id === ZARZAKH));
