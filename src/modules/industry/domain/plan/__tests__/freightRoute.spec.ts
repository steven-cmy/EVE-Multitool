import { describe, expect, it } from 'vitest';
import { mapRouteLocation, parseRouteOffer } from '@/shared/route/routePlan';
import { defaultLeg } from '../freight';
import { applyOffer, fromTemplate, offerOf, parseTemplates } from '../freightRoute';

const leg = { from: 1, to: 4 };
const roundTrip = (offer: ReturnType<typeof offerOf>) => parseRouteOffer(mapRouteLocation(offer, { use: 'industry-plan', key: 'in:1:4' }).query)!;

describe('路线在物流和星图之间来回带', () => {
  it('星门路线：条件原样带回，运法改成自己运', () => {
    const settings = { ...defaultLeg(), via: [2], avoid: [9], hours: 3 };
    expect(applyOffer(leg, settings, roundTrip(offerOf(leg, settings, 'route')), false)).toEqual({ mode: 'self', routeMode: 'avoid', via: [2], avoid: [9], hours: undefined });
  });
  it('跳跃路线：终点在高安时，最后一段过门；带回来的终点是落地星系，换了船要重新取货舱', () => {
    const settings = { ...defaultLeg(), jumpVia: [2], capacity: 5 };
    const sent = offerOf(leg, settings, 'jump', 3, 5);
    expect(sent).toMatchObject({ from: 1, to: 4, via: [2, 3], legs: ['jump', 'jump', 'gate'] });
    expect(mapRouteLocation(sent).query).toMatchObject({ legs: 'jjg' });
    const offer = roundTrip({ ...sent, to: 3, via: [2] });
    expect(offer).toMatchObject({ from: 1, to: 3, ship: settings.jumpShipTypeID });
    expect(applyOffer(leg, settings, { ...offer, ship: 28848 }, false)).toMatchObject({ mode: 'jump', landing: 3, jumpVia: [2], jumpShipTypeID: 28848, capacity: undefined });
    expect(applyOffer(leg, settings, offer, true)).toBeUndefined();
  });
  it('起点或终点对不上时不采用', () => {
    const offer = offerOf(leg, defaultLeg(), 'route');
    expect(applyOffer({ from: 7, to: 4 }, defaultLeg(), offer, false)).toBeUndefined();
    expect(applyOffer({ from: 1, to: 7 }, defaultLeg(), offer, false)).toBeUndefined();
  });
});

describe('运法模板', () => {
  const settings = { ...defaultLeg(), mode: 'courier' as const, via: [2], hours: 3, courier: { quote: 1e8, perM3: 800, collateralPercent: 1, collateral: 5, days: 2 } };
  const template = { name: '常用', ...leg, settings };
  it('报价和押金不带；路线只在同一段路上带', () => {
    expect(fromTemplate(template, leg)).toMatchObject({ via: [2], hours: 3, courier: { quote: undefined, collateral: undefined, perM3: 800, days: 2 } });
    expect(fromTemplate(template, { from: 1, to: 9 })).toMatchObject({ mode: 'courier', via: [], hours: undefined });
  });
  it('存档里坏的模板丢掉', () => {
    expect(parseTemplates(JSON.parse(JSON.stringify([template, { name: '' }, 3])))).toHaveLength(1);
    expect(parseTemplates('x')).toEqual([]);
  });
});
