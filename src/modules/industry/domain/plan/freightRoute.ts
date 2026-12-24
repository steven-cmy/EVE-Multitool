/** 物流和星图之间传路线，以及运法模板（纯函数） */
import type { RouteOffer } from '@/modules/map/domain/routePlan';
import { parseLeg, type Cargo, type LegSettings } from './freight';

type Ends = Pick<Cargo, 'from' | 'to'>;

/** 带去星图的路线；终点在高安时，跳跃路线的终点是落地的星系 */
export const offerOf = (leg: Ends, settings: LegSettings, tab: 'route' | 'jump', landing?: number, skill?: number): RouteOffer =>
  tab === 'jump'
    ? { tab, from: leg.from, to: landing ?? leg.to, via: settings.jumpVia, avoid: settings.jumpAvoid, mode: 'shortest', ship: settings.jumpShipTypeID, skill }
    : { tab, from: leg.from, to: leg.to, via: settings.via, avoid: settings.avoid, mode: settings.routeMode };

/** 星图带回来的路线 → 要改的设置；起点或终点对不上时不采用 */
export function applyOffer(leg: Ends, settings: LegSettings, offer: RouteOffer, canLand: boolean): Partial<LegSettings> | undefined {
  if (offer.from !== leg.from) return undefined;
  if (offer.tab === 'route') {
    return offer.to === leg.to ? { mode: 'self', routeMode: offer.mode, via: offer.via, avoid: offer.avoid, hours: undefined } : undefined;
  }
  // 终点能直接跳进去时，跳跃路线必须到终点
  if (offer.to !== leg.to && canLand) return undefined;
  const ship = offer.ship ?? settings.jumpShipTypeID;
  return {
    mode: 'jump',
    jumpVia: offer.via,
    jumpAvoid: offer.avoid,
    landing: offer.to === leg.to ? undefined : offer.to,
    jumpShipTypeID: ship,
    hours: undefined,
    ...(ship === settings.jumpShipTypeID ? {} : { capacity: undefined }),
  };
}

export interface FreightTemplate extends Ends {
  name: string;
  settings: LegSettings;
}

/** 用模板：总报价和押金只跟当时那批货有关，不带；路线和单程时间只在同一段路上带 */
export function fromTemplate(template: FreightTemplate, leg: Ends): LegSettings {
  const settings = parseLeg(template.settings);
  settings.courier = { ...settings.courier, quote: undefined, collateral: undefined };
  if (template.from === leg.from && template.to === leg.to) return settings;
  return { ...settings, hours: undefined, routeMode: 'avoid', via: [], avoid: [], jumpVia: [], jumpAvoid: [], landing: undefined };
}

export function parseTemplates(raw: unknown): FreightTemplate[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry: unknown) => {
    const v = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    return typeof v.name === 'string' && v.name && Number.isInteger(v.from) && Number.isInteger(v.to)
      ? [{ name: v.name, from: v.from as number, to: v.to as number, settings: parseLeg(v.settings) }]
      : [];
  });
}
