/**
 * 物流：把计划里要搬的东西分成一段段路（出发星系 → 到达星系），每段选一种运法，算费用和时间。
 *
 *  - in：买来的材料 → 用它的生产地点；move：反应和制造不在同一处时，中间品来回搬；out：成品 → 卖出的地方；
 *  - 出发和到达在同一个星系就没有这一段；
 *  - 没选运法的路段不收费也不花时间，结果和没有物流时一样；
 *  - 押金由承运方垫付、送到后退回，不是成本，只影响报价（按押金百分比计费时）和没送到时能拿回多少。
 */
import type { PlanJob, PlanNode, ResolvedPlan } from './resolve';
import { inventionMaterials } from './chain';
import type { JobKind } from './types';
import { onPlanet, planetaryNodes } from './planetary';
import type { RefiningMix } from './refining';
import { ROUTE_MODES } from '@/shared/route/routePlan';
import type { RouteMode } from '@/shared/route/routing';
import { gateSeconds, routeTime, type TimedLeg } from '@/shared/route/gateTime';
import { flightOf, jumpFuel, DEFAULT_HAULER, DEFAULT_JUMP_HAULER, type ShipSpec } from './travel';

export const FREIGHT_MODES = ['none', 'self', 'jump', 'courier'] as const;
export type FreightMode = (typeof FREIGHT_MODES)[number];
export type LegKind = 'in' | 'move' | 'out';

export interface CourierTerms {
  /** 直接填的总报价；填了就不用下面两项 */
  quote?: number;
  perM3: number;
  /** 押金的百分之几 */
  collateralPercent: number;
  /** 不填就等于货值 */
  collateral?: number;
  /** 预计几天送到 */
  days: number;
  /** 一份合同最多多少 m³；不填就当一份装得下 */
  maxVolume?: number;
}

export interface LegSettings {
  mode: FreightMode;
  /** 星门运输的船和跳货的船分开记，来回切换不丢 */
  shipTypeID: number;
  jumpShipTypeID: number;
  /** 手填的货舱容量 m³，两种自己运的方式共用 */
  capacity?: number;
  /** 手填的单程小时 */
  hours?: number;
  /** 走星门的路线：和星图的路线规划是同一组条件 */
  routeMode: RouteMode;
  via: number[];
  avoid: number[];
  /** 跳跃路线：和星图的跳跃规划是同一组条件 */
  jumpVia: number[];
  jumpAvoid: number[];
  /** 跳货最后跳到哪里（终点在高安时）；不填就自动找最近的 */
  landing?: number;
  courier: CourierTerms;
}

export interface FreightState {
  /** 材料从哪个星系运来、成品运到哪个星系；不填就跟着取价地点 */
  originSystemId?: number;
  destinationSystemId?: number;
  /** 行星开发的行星在哪个星系；不填就和制造在一起 */
  planetSystemId?: number;
  legs: Record<string, LegSettings>;
}

export const defaultLeg = (): LegSettings => ({
  mode: 'none',
  shipTypeID: DEFAULT_HAULER,
  jumpShipTypeID: DEFAULT_JUMP_HAULER,
  routeMode: 'avoid',
  via: [],
  avoid: [],
  jumpVia: [],
  jumpAvoid: [],
  courier: { perM3: 0, collateralPercent: 0, days: 0 },
});
export const defaultFreight = (): FreightState => ({ legs: {} });

const amount = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0);
const optional = (value: unknown, min = 0): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= min ? value : undefined;
const id = (value: unknown): number | undefined => (Number.isInteger(value) && (value as number) > 0 ? (value as number) : undefined);

const idList = (value: unknown): number[] => (Array.isArray(value) ? value.flatMap((entry) => id(entry) ?? []) : []);

export function parseLeg(raw: unknown): LegSettings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const c = (v.courier && typeof v.courier === 'object' ? v.courier : {}) as Record<string, unknown>;
  return {
    mode: FREIGHT_MODES.find((mode) => mode === v.mode) ?? 'none',
    shipTypeID: id(v.shipTypeID) ?? DEFAULT_HAULER,
    jumpShipTypeID: id(v.jumpShipTypeID) ?? DEFAULT_JUMP_HAULER,
    capacity: optional(v.capacity, 1),
    hours: optional(v.hours),
    routeMode: ROUTE_MODES.find((mode) => mode === v.routeMode) ?? 'avoid',
    via: idList(v.via),
    avoid: idList(v.avoid),
    jumpVia: idList(v.jumpVia),
    jumpAvoid: idList(v.jumpAvoid),
    landing: id(v.landing),
    courier: {
      quote: optional(c.quote),
      perM3: amount(c.perM3),
      collateralPercent: Math.min(100, amount(c.collateralPercent)),
      collateral: optional(c.collateral),
      days: amount(c.days),
      maxVolume: optional(c.maxVolume, 1),
    },
  };
}

export function parseFreight(raw: unknown): FreightState {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const legs = v.legs && typeof v.legs === 'object' ? Object.entries(v.legs) : [];
  return {
    originSystemId: id(v.originSystemId),
    destinationSystemId: id(v.destinationSystemId),
    planetSystemId: id(v.planetSystemId),
    legs: Object.fromEntries(legs.filter(([key]) => LEG_KEY.test(key)).map(([key, leg]) => [key, parseLeg(leg)])),
  };
}

// ---------------------------------------------------------------------------
// 路段和货物
// ---------------------------------------------------------------------------

export interface FreightSites {
  /** 材料从哪里来；不知道时不算这一段 */
  materials?: number;
  engineering: number;
  reaction: number;
  /** 行星开发的行星在哪里；没写就和制造在一起 */
  planet?: number;
  /** 成品卖到哪里 */
  products?: number;
  /** 要用的囤货放在哪里 */
  stockpile?: number;
}

export interface Cargo {
  key: string;
  kind: LegKind;
  from: number;
  to: number;
  /** typeID → 数量 */
  items: Map<number, number>;
}

/** 存档里认得的路段编号 */
export const LEG_KEY = /^(in|move|out):\d+:\d+$/;
export const legKey = (kind: LegKind, from: number, to: number) => `${kind}:${from}:${to}`;
export const siteOfKind = (kind: string, sites: FreightSites) => (kind === 'reaction' ? sites.reaction : kind === 'planetary' ? (sites.planet ?? sites.engineering) : sites.engineering);
const made = (node: PlanNode | undefined): node is PlanNode => !!node && node.runs > 0;
/** 在别处买矿、运到生产地点再精炼：那里用的矿物有多少不用从买的地方运 */
const refinedHere = (refining: RefiningMix | undefined, typeID: number, here: number) => {
  const mineral = refining && refining.place === here ? refining.minerals.get(typeID) : undefined;
  return mineral && mineral.need > 0 ? mineral.used / mineral.need : 0;
};
/** 要花钱买的那部分占用量的比例；自产的原料当作就在生产地点 */
export const boughtShare = (node: PlanNode) => (node.method === 'buy' && !node.self ? (node.demand - node.fromStock) / node.demand : 0);

export function planCargo(plan: ResolvedPlan, sites: FreightSites, extra?: ReadonlyMap<string, ReadonlyMap<number, number>>, refining?: RefiningMix): Cargo[] {
  const legs = new Map<string, Cargo>();
  const load = (kind: LegKind, from: number | undefined, to: number | undefined, typeID: number, quantity: number) => {
    if (!from || !to || from === to || !(quantity > 0)) return;
    const key = legKey(kind, from, to);
    const leg = legs.get(key) ?? { key, kind, from, to, items: new Map<number, number>() };
    leg.items.set(typeID, (leg.items.get(typeID) ?? 0) + quantity);
    legs.set(key, leg);
  };
  for (const node of plan.nodes.values()) {
    if (!made(node) || !node.recipe) continue;
    const here = siteOfKind(node.recipe.kind, sites);
    for (const material of node.materials) {
      const child = plan.nodes.get(material.typeID);
      if (!child) continue;
      if (made(child)) {
        const share = (child.demand - child.fromStock) / child.demand;
        load('move', siteOfKind(child.recipe!.kind, sites), here, material.typeID, material.quantity * share);
      } else load('in', sites.materials, here, material.typeID, material.quantity * boughtShare(child) * (1 - refinedHere(refining, material.typeID, here)));
    }
    if (node.invention) {
      for (const material of inventionMaterials(node.invention)) load('in', sites.materials, sites.engineering, material.typeID, material.quantity);
    }
  }
  for (const ore of refining?.ores ?? []) load('in', sites.materials, refining!.place, ore.typeID, ore.mined ? 0 : ore.quantity - ore.owned);
  for (const target of plan.targets) {
    const node = plan.nodes.get(target.typeID);
    if (made(node)) load('out', siteOfKind(node.recipe!.kind, sites), sites.products, target.typeID, target.quantity);
  }
  for (const [key, items] of extra ?? []) {
    const [kind, from, to] = key.split(':');
    for (const [typeID, quantity] of items) load(kind as LegKind, Number(from), Number(to), typeID, quantity);
  }
  const order: LegKind[] = ['in', 'move', 'out'];
  return [...legs.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/** 不管现在选了什么，这份计划可能用到的路段；比较买和造时要用 */
export function possibleLegs(sites: FreightSites): Omit<Cargo, 'items'>[] {
  const pairs: [LegKind, number | undefined, number | undefined][] = [
    ['in', sites.materials, sites.engineering],
    ['in', sites.materials, sites.reaction],
    ['move', sites.reaction, sites.engineering],
    ['move', sites.engineering, sites.reaction],
    ...(sites.stockpile && sites.stockpile !== sites.materials
      ? ([['move', sites.stockpile, sites.engineering], ['move', sites.stockpile, sites.reaction]] as [LegKind, number, number][])
      : []),
    ...(sites.planet
      ? ([
          ['in', sites.materials, sites.planet],
          ['move', sites.planet, sites.engineering],
          ['move', sites.planet, sites.reaction],
          ['move', sites.stockpile === sites.materials ? undefined : sites.stockpile, sites.planet],
          ['out', sites.planet, sites.products],
        ] as [LegKind, number | undefined, number | undefined][])
      : []),
    ['out', sites.engineering, sites.products],
    ['out', sites.reaction, sites.products],
  ];
  const seen = new Map<string, Omit<Cargo, 'items'>>();
  for (const [kind, from, to] of pairs) {
    if (from && to && from !== to) seen.set(legKey(kind, from, to), { key: legKey(kind, from, to), kind, from, to });
  }
  return [...seen.values()];
}

// ---------------------------------------------------------------------------
// 一段路的费用和时间
// ---------------------------------------------------------------------------

export interface JumpPath {
  /** 每一跳多少光年 */
  lightYears: number[];
  /** 跳到哪里，之后还要走几道星门（终点在高安，诱导开不进去） */
  landing?: number;
  gates: number;
  /** 落地后走星门的每一次跃迁（AU） */
  approach?: number[];
}

/** 一段路的客观条件；undefined = 还没算出来或走不通 */
export interface LegContext {
  /** 走星门时的每一次跃迁（AU），比星门数多一次 */
  gateWarps?: number[];
  ship?: ShipSpec;
  jumpShip?: ShipSpec;
  jumpPath?: JumpPath;
  /** 同位素单价 */
  fuelPrice?: number;
  /** 过一次星门、或跳跃一次要几秒 */
  pass?: number;
}

export interface Load {
  volume: number;
  value: number;
}

export type FreightIssue = 'volume' | 'value' | 'route' | 'fuelPrice' | 'ship';

export interface LegEstimate {
  mode: FreightMode;
  trips: number;
  capacity?: number;
  /** 按体积分摊的部分，和按货值分摊的部分（押金百分比） */
  byVolume: number;
  byValue: number;
  cost: number;
  /** 从出发到最后一趟送到 */
  seconds?: number;
  fuel?: number;
  collateral?: number;
  issues: FreightIssue[];
}

export function estimateLeg(settings: LegSettings, mode: FreightMode, load: Load, context: LegContext): LegEstimate {
  const issues: FreightIssue[] = [];
  const result = (part: Partial<LegEstimate>): LegEstimate => {
    const byVolume = part.byVolume ?? 0;
    const byValue = part.byValue ?? 0;
    return { mode, trips: 1, ...part, byVolume, byValue, cost: byVolume + byValue, issues };
  };
  if (mode === 'none') return result({ trips: 0 });
  if (!Number.isFinite(load.volume)) issues.push('volume');

  if (mode === 'courier') {
    const { quote, perM3, collateralPercent, days, maxVolume } = settings.courier;
    const collateral = settings.courier.collateral ?? load.value;
    const priced = quote === undefined && collateralPercent > 0;
    if (!Number.isFinite(collateral)) issues.push('value');
    return result({
      trips: maxVolume ? Math.max(1, Math.ceil(load.volume / maxVolume)) : 1,
      byVolume: quote ?? (perM3 > 0 ? perM3 * load.volume : 0),
      byValue: priced ? (collateral * collateralPercent) / 100 : 0,
      seconds: days * 86_400,
      collateral,
    });
  }

  const ship = mode === 'jump' ? context.jumpShip : context.ship;
  if (!ship) issues.push('ship');
  const capacity = settings.capacity ?? ship?.capacity;
  const trips = capacity ? Math.max(1, Math.ceil(load.volume / capacity - 1e-9)) : Number.NaN;
  /** 几趟之间要空船回来，最后一趟送到就算完 */
  const ways = 2 * trips - 1;
  const typed = settings.hours !== undefined ? settings.hours * 3600 * ways : undefined;

  if (mode === 'self') {
    const warps = context.gateWarps;
    const oneWay = ship && warps ? gateSeconds(flightOf(ship), warps.length - 1, warps, context.pass) : undefined;
    if (typed === undefined && ship && oneWay === undefined) issues.push('route');
    const seconds = typed ?? (oneWay === undefined ? undefined : oneWay * ways);
    return result({ trips, capacity, seconds: Number.isFinite(seconds) ? seconds : undefined });
  }

  const path = context.jumpPath;
  if (ship && !path) issues.push('route');
  if (context.fuelPrice === undefined) issues.push('fuelPrice');
  const fuel = ship && path ? jumpFuel(ship, path.lightYears) * ways : Number.NaN;
  let seconds = typed;
  if (seconds === undefined && ship && path && Number.isFinite(ways)) {
    // 趟数多时疲劳很快到上限，只模拟前 60 跳，其余按比例
    const sample = Math.min(ways, Math.max(1, Math.ceil(60 / path.lightYears.length)));
    seconds = routeTime(jumpTrips(path, sample), flightOf(ship), { multiplier: ship.fatigue, pass: context.pass }).total * (ways / sample);
  }
  return result({
    trips,
    capacity,
    fuel,
    byVolume: fuel * (context.fuelPrice ?? Number.NaN),
    seconds,
  });
}

/** 来回 ways 个单程：去时跳完再走星门，回来反着走 */
function jumpTrips({ lightYears, gates, approach = [] }: JumpPath, ways: number): TimedLeg[] {
  const back = [...lightYears].reverse();
  const walk: TimedLeg[] = gates ? [{ kind: 'gate', gates, warps: approach }] : [];
  return Array.from({ length: ways }, (_, way): TimedLeg[] =>
    way % 2 ? [...walk, { kind: 'jump', lightYears: back }] : [{ kind: 'jump', lightYears }, ...walk],
  ).flat();
}

/** 每 m³ 和每 1 ISK 货值多少运费，按装满算；挑买还是造时用，不受现在运多少影响 */
export function legRate(settings: LegSettings, load: Load, context: LegContext): { perM3: number; perIsk: number } {
  if (settings.mode === 'courier') {
    const { quote, perM3, collateralPercent } = settings.courier;
    if (quote !== undefined) return { perM3: load.volume > 0 ? quote / load.volume : 0, perIsk: 0 };
    return { perM3, perIsk: collateralPercent / 100 };
  }
  if (settings.mode === 'jump') {
    const one = estimateLeg(settings, 'jump', { volume: 0, value: 0 }, context);
    return { perM3: one.capacity ? one.cost / one.capacity : Number.NaN, perIsk: 0 };
  }
  return { perM3: 0, perIsk: 0 };
}

// ---------------------------------------------------------------------------
// 整份计划
// ---------------------------------------------------------------------------

export interface FreightLeg extends Cargo {
  settings: LegSettings;
  load: Load;
  estimate: LegEstimate;
}

/** 费用摊到物品上：成本、成本构成都从这里取 */
export interface FreightCosts {
  /** 每用一个要多付的运费：买的材料，和在两个生产地点之间搬的组件 */
  unit: ReadonlyMap<number, number>;
  /** 某个 T2 产物的发明材料的运费 */
  science: ReadonlyMap<number, number>;
  /** 已经有的货运到生产地点，每种一共多少运费 */
  stock: ReadonlyMap<number, number>;
  /** 精炼多出来的矿物，每种占了多少矿的运费 */
  refined?: ReadonlyMap<number, number>;
  /** 材料和中间品的运费合计 */
  inbound: number;
  /** 成品运出去的运费 */
  outbound: number;
}

export interface PlanFreight extends FreightCosts {
  legs: FreightLeg[];
}

export interface FreightInput {
  sites: FreightSites;
  state: FreightState;
  volumes: ReadonlyMap<number, number>;
  materialPrices: ReadonlyMap<number, number>;
  productPrices: ReadonlyMap<number, number>;
  contexts: ReadonlyMap<string, LegContext>;
  /** 已经有、但还不在要用的地方的货：路段 → 物品 → 数量 */
  extra?: ReadonlyMap<string, ReadonlyMap<number, number>>;
  /** 买压缩矿自己精炼的部分 */
  refining?: RefiningMix;
}

const settingsOf = (state: FreightState, key: string) => state.legs[key] ?? defaultLeg();
const share = (part: number, whole: number, portion: number) => (part === 0 || portion === 0 ? 0 : (part * portion) / whole);

export function planFreight(plan: ResolvedPlan, input: FreightInput): PlanFreight {
  const { sites } = input;
  const legs = planCargo(plan, sites, input.extra, input.refining).map((cargo): FreightLeg => {
    const prices = cargo.kind === 'out' ? input.productPrices : input.materialPrices;
    const load = { volume: 0, value: 0 };
    for (const [typeID, quantity] of cargo.items) {
      load.volume += quantity * (input.volumes.get(typeID) ?? Number.NaN);
      load.value += quantity * (prices.get(typeID) ?? Number.NaN);
    }
    const settings = settingsOf(input.state, cargo.key);
    return { ...cargo, settings, load, estimate: estimateLeg(settings, settings.mode, load, input.contexts.get(cargo.key) ?? {}) };
  });
  const byKey = new Map(legs.map((leg) => [leg.key, leg]));
  const costOf = (kind: LegKind, from: number | undefined, to: number | undefined, typeID: number, quantity: number): number => {
    const leg = from && to ? byKey.get(legKey(kind, from, to)) : undefined;
    if (!leg || leg.estimate.cost === 0) return 0;
    const { byVolume, byValue } = leg.estimate;
    return (
      share(byVolume, leg.load.volume, quantity * (input.volumes.get(typeID) ?? Number.NaN)) +
      share(byValue, leg.load.value, quantity * (input.materialPrices.get(typeID) ?? Number.NaN))
    );
  };

  const total = new Map<number, number>();
  const science = new Map<number, number>();
  for (const node of plan.nodes.values()) {
    if (!made(node) || !node.recipe) continue;
    const here = siteOfKind(node.recipe.kind, sites);
    for (const material of node.materials) {
      const child = plan.nodes.get(material.typeID);
      if (!child) continue;
      const cost = made(child)
        ? costOf('move', siteOfKind(child.recipe!.kind, sites), here, material.typeID, (material.quantity * (child.demand - child.fromStock)) / child.demand)
        : costOf('in', sites.materials, here, material.typeID, material.quantity * boughtShare(child) * (1 - refinedHere(input.refining, material.typeID, here)));
      if (cost !== 0) total.set(material.typeID, (total.get(material.typeID) ?? 0) + cost);
    }
    if (node.invention) {
      const cost = inventionMaterials(node.invention).reduce(
        (sum, material) => sum + costOf('in', sites.materials, sites.engineering, material.typeID, material.quantity),
        0,
      );
      if (cost !== 0) science.set(node.typeID, cost);
    }
  }
  // 矿的运费按价值摊到精炼出来的矿物上，用不上的那部分另外记
  const refined = new Map<number, number>();
  const { refining } = input;
  const oreFreight = (refining?.ores ?? []).reduce((sum, ore) => sum + costOf('in', sites.materials, refining!.place, ore.typeID, ore.mined ? 0 : ore.quantity - ore.owned), 0);
  if (refining && oreFreight !== 0) {
    const worth = (typeID: number, quantity: number) => quantity * (input.materialPrices.get(typeID) ?? Number.NaN);
    const all = [...refining.minerals.values()].reduce((sum, mineral) => sum + (mineral.refined > 0 ? worth(mineral.typeID, mineral.refined) : 0), 0);
    for (const { typeID, used, left } of refining.minerals.values()) {
      if (used > 0) total.set(typeID, (total.get(typeID) ?? 0) + (oreFreight * worth(typeID, used)) / all);
      if (left > 0) refined.set(typeID, (oreFreight * worth(typeID, left)) / all);
    }
  }
  const unit = new Map([...total].map(([typeID, cost]) => {
    const node = plan.nodes.get(typeID)!;
    return [typeID, cost / (node.demand - node.fromStock)] as const;
  }));
  const stock = new Map<number, number>();
  for (const [key, items] of input.extra ?? []) {
    const leg = byKey.get(key);
    if (!leg || leg.kind === 'out' || leg.estimate.cost === 0) continue;
    for (const [typeID, quantity] of items) stock.set(typeID, (stock.get(typeID) ?? 0) + legItemCost(leg, typeID, quantity, input));
  }
  const sum = (kinds: LegKind[]) => legs.filter((leg) => kinds.includes(leg.kind)).reduce((cost, leg) => cost + leg.estimate.cost, 0);
  return { legs, unit, science, stock, refined, inbound: sum(['in', 'move']), outbound: sum(['out']) };
}

/** 比较买和造用的运费：买的材料运到要用它的地方，自己造的组件搬到下一步要用它的地方；都按装满算 */
export function freightRates(
  input: FreightInput & {
    loads?: ReadonlyMap<string, Load>;
    /** 只给反应用的材料 */
    reactionOnly: (typeID: number) => boolean;
    /** 只给行星加工用的材料 */
    planetOnly?: (typeID: number) => boolean;
    recipeKind: (typeID: number) => string | undefined;
  },
): { inbound: (typeID: number, to?: number) => number; transfer: (typeID: number) => number } {
  const { sites } = input;
  const rates = new Map(
    possibleLegs(sites).map((leg) => [
      leg.key,
      legRate(settingsOf(input.state, leg.key), input.loads?.get(leg.key) ?? { volume: 0, value: 0 }, input.contexts.get(leg.key) ?? {}),
    ]),
  );
  const cost = (kind: LegKind, from: number | undefined, to: number, typeID: number) => {
    const rate = from ? rates.get(legKey(kind, from, to)) : undefined;
    if (!rate) return 0;
    const part = (each: number, of: ReadonlyMap<number, number>) => (each === 0 ? 0 : each * (of.get(typeID) ?? Number.NaN));
    return part(rate.perM3, input.volumes) + part(rate.perIsk, input.materialPrices);
  };
  const destination = (typeID: number) => siteOfKind(input.planetOnly?.(typeID) ? 'planetary' : input.reactionOnly(typeID) ? 'reaction' : 'manufacturing', sites);
  return {
    /** 不写运到哪里，就是要用它的地方 */
    inbound: (typeID, to = destination(typeID)) => cost('in', sites.materials, to, typeID),
    transfer: (typeID) => cost('move', siteOfKind(input.recipeKind(typeID) ?? 'manufacturing', sites), destination(typeID), typeID),
  };
}

// ---------------------------------------------------------------------------
// 时间：材料没到不能开工
// ---------------------------------------------------------------------------

/** 甘特图上不画的等待：东西已经在做或在路上，等它到手 */
export const WAIT_KEY = 'wait';

export interface TransportStep {
  key: string;
  seconds: number;
  /** 不是马上出发的，离现在多少秒才走；seconds 是送到的时间 */
  start?: number;
}

export interface Transport {
  /** 这个任务开工前要等哪些路段送到 */
  inbound: (job: PlanJob) => TransportStep[];
  /** 前一个任务的产物要搬到后一个任务那里 */
  lag: (from: PlanJob, to: PlanJob) => TransportStep | undefined;
  /** 成品运出去 */
  outbound: TransportStep[];
  /** 直接在行星上产出的成品什么时候好 */
  ready?: number;
}

/** 自己采的矿精炼出来以后才能运走：这一段路要晚多久出发 */
export const legDelay = (leg: Pick<FreightLeg, 'kind' | 'from' | 'items'>, refining: RefiningMix | undefined): number =>
  refining && refining.mineSeconds > 0 && leg.kind === 'in' && leg.from === refining.place && [...leg.items.keys()].some((typeID) => (refining.minerals.get(typeID)?.used ?? 0) > 0)
    ? refining.mineSeconds
    : 0;

/** 行星上的生产从什么时候到什么时候：要运进去的东西都到了才开始 */
export function planetaryWindow(plan: ResolvedPlan, freight: PlanFreight, sites: FreightSites): { start: number; end: number } | undefined {
  const needs = new Set(planetaryNodes(plan).flatMap((node) => node.materials.map((material) => material.typeID)));
  if (!needs.size) return undefined;
  const here = siteOfKind('planetary', sites);
  const start = Math.max(
    0,
    ...[...needs].map((typeID) => (plan.nodes.get(typeID)?.self ? plan.nodes.get(typeID)!.seconds : 0)),
    ...freight.legs.filter((leg) => leg.to === here && leg.kind !== 'out' && leg.estimate.mode !== 'none' && [...leg.items.keys()].some((typeID) => needs.has(typeID))).map((leg) => leg.estimate.seconds ?? 0),
  );
  return { start, end: start + plan.planetarySeconds };
}

export function planTransport(plan: ResolvedPlan, freight: PlanFreight, sites: FreightSites, refining?: RefiningMix): Transport {
  const byKey = new Map(freight.legs.map((leg) => [leg.key, leg]));
  const step = (kind: LegKind, from: number | undefined, to: number): TransportStep | undefined => {
    const leg = from ? byKey.get(legKey(kind, from, to)) : undefined;
    if (!leg || leg.estimate.mode === 'none') return undefined;
    const start = legDelay(leg, refining);
    return { key: leg.key, seconds: start + (leg.estimate.seconds ?? 0), ...(start > 0 ? { start } : {}) };
  };
  const planets = planetaryWindow(plan, freight, sites);
  /** 行星上产的，做好了再运过来 */
  const fromPlanets = (node: PlanNode | undefined, to: number): TransportStep[] => {
    if (!planets || !node?.materials.some((material) => onPlanet(plan.nodes.get(material.typeID)))) return [];
    const move = step('move', siteOfKind('planetary', sites), to);
    return [move ? { key: move.key, start: planets.end, seconds: planets.end + move.seconds } : { key: WAIT_KEY, seconds: planets.end }];
  };
  const isScience = (job: PlanJob) => job.kind === 'invention' || job.kind === 'copying';
  // 两个任务之间走哪段路只看各是什么活动；任务多时要问几十万次，记下来
  const moves: Partial<Record<JobKind, Partial<Record<JobKind, { step?: TransportStep }>>>> = {};
  const moveOf = (from: JobKind, to: JobKind) => ((moves[from] ??= {})[to] ??= { step: step('move', siteOfKind(from, sites), siteOfKind(to, sites)) }).step;
  return {
    inbound: (job) => {
      if (job.kind === 'copying') return [];
      const node = plan.nodes.get(job.typeID);
      const needs =
        job.kind === 'invention' ||
        !!node?.materials.some((material) => {
          const child = plan.nodes.get(material.typeID);
          return !!child && !made(child) && boughtShare(child) > 0;
        });
      const found = needs ? step('in', sites.materials, siteOfKind(job.kind, sites)) : undefined;
      // 自己产的要等产够
      const waits = (node?.materials ?? []).map(({ typeID }) => {
        const child = plan.nodes.get(typeID);
        if (child?.self) return child.seconds;
        return refining && (refining.minerals.get(typeID)?.used ?? 0) > 0 ? refining.mineSeconds : 0;
      });
      const own = isScience(job) ? 0 : Math.max(0, ...waits);
      return [...(found ? [found] : []), ...(own > 0 ? [{ key: WAIT_KEY, seconds: own }] : []), ...(isScience(job) ? [] : fromPlanets(node, siteOfKind(job.kind, sites)))];
    },
    lag: (from, to) => (isScience(from) || isScience(to) ? undefined : moveOf(from.kind, to.kind)),
    outbound: freight.legs
      .filter((leg) => leg.kind === 'out' && leg.estimate.mode !== 'none')
      .map((leg) => ({ key: leg.key, seconds: leg.estimate.seconds ?? 0 })),
    ready: plan.targets.some((target) => onPlanet(plan.nodes.get(target.typeID))) ? planets?.end : undefined,
  };
}

/** 一段路的费用里，某种物品分摊多少 */
export function legItemCost(leg: FreightLeg, typeID: number, quantity: number, input: Pick<FreightInput, 'volumes' | 'materialPrices' | 'productPrices'>): number {
  const prices = leg.kind === 'out' ? input.productPrices : input.materialPrices;
  return (
    share(leg.estimate.byVolume, leg.load.volume, quantity * (input.volumes.get(typeID) ?? Number.NaN)) +
    share(leg.estimate.byValue, leg.load.value, quantity * (prices.get(typeID) ?? Number.NaN))
  );
}

/** 每种物品在路上的运费和时间；同一种物品走几段路时费用相加，时间取最长的 */
export function freightByItem(
  freight: PlanFreight,
  input: Pick<FreightInput, 'volumes' | 'materialPrices' | 'productPrices'>,
): Map<number, { cost: number; seconds: number }> {
  const result = new Map<number, { cost: number; seconds: number }>();
  for (const leg of freight.legs) {
    if (leg.estimate.mode === 'none') continue;
    for (const [typeID, quantity] of leg.items) {
      const entry = result.get(typeID) ?? { cost: 0, seconds: 0 };
      entry.cost += legItemCost(leg, typeID, quantity, input);
      entry.seconds = Math.max(entry.seconds, leg.estimate.seconds ?? 0);
      result.set(typeID, entry);
    }
  }
  return result;
}

/** 从一种物品到用它的那个产物，中间要不要走一段选了运法的路 */
export function legBetween(plan: ResolvedPlan, freight: PlanFreight, sites: FreightSites, from: number, to: number): FreightLeg | undefined {
  const [child, node] = [plan.nodes.get(from), plan.nodes.get(to)];
  if (!child || !node?.recipe) return undefined;
  const origin = made(child) ? siteOfKind(child.recipe!.kind, sites) : sites.materials;
  const key = origin && legKey(made(child) ? 'move' : 'in', origin, siteOfKind(node.recipe.kind, sites));
  const leg = freight.legs.find((entry) => entry.key === key);
  return leg && leg.estimate.mode !== 'none' && leg.items.has(from) ? leg : undefined;
}

// ---------------------------------------------------------------------------
// 万一没送到
// ---------------------------------------------------------------------------

export interface LegLoss {
  /** 按现在的价格重新买齐要多少钱 */
  value: number;
  /** 拿到的押金；自己运没有 */
  collateral: number;
  net: number;
  /** 押金比货值少多少 */
  short: number;
  /** 自己加工过的货已经投进去的成本；买来的材料没有 */
  invested?: number;
  /** 重新买或重新造，再运一次要多久 */
  redoSeconds: number;
}

export function legLoss(leg: FreightLeg, plan: ResolvedPlan, landed?: ReadonlyMap<number, number>): LegLoss {
  const { value } = leg.load;
  const collateral = leg.estimate.mode === 'courier' ? (leg.estimate.collateral ?? 0) : 0;
  const invested =
    leg.kind === 'in' || !landed
      ? undefined
      : [...leg.items].reduce((sum, [typeID, quantity]) => sum + quantity * (landed.get(typeID) ?? Number.NaN), 0);
  const remake = leg.kind === 'in' ? 0 : Math.max(0, ...[...leg.items.keys()].map((typeID) => plan.nodes.get(typeID)?.finishSeconds ?? 0));
  return {
    value,
    collateral,
    net: value - collateral,
    short: Math.max(0, value - collateral),
    invested,
    redoSeconds: remake + (leg.estimate.seconds ?? 0),
  };
}
