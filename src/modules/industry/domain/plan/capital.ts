/**
 * 资金占用：每个时间点有多少钱已经付出、还没靠出售收回，压在哪一类东西里。
 *
 *  - 把步骤按时间走一遍。货值跟着东西走：材料开工后变成在制品，造好变成组件或成品，只换分类，不重复加；
 *  - 任务费、运费、中介费付了就算「已付的费用」，等用它们做出来的东西卖掉时一起收回；
 *  - 卖掉时收回的是成本，不是售价，所以全部卖完后只剩余料；
 *  - 原版图纸能一直用：买的钱一直算占用，不随成品卖掉收回；
 *  - 押金由承运方垫付，不算。
 */
import { gotOf, partial, progressOf, projectTimes, sourcesOf, weightOf, type Flow, type PlanRun, type RunStep } from './run';
import { runTotals } from './runStock';

export const CAPITAL_KINDS = ['materials', 'making', 'products', 'transit', 'surplus', 'fees', 'blueprints'] as const;
export type CapitalKind = (typeof CAPITAL_KINDS)[number];
export type CapitalParts = Record<CapitalKind, number>;

export interface CapitalPoint {
  /** 毫秒时间戳；到下一个点之前不变 */
  at: number;
  parts: CapitalParts;
  /** 各类相加 */
  total: number;
  /** 另外记的：到这时一共付出的减去收回的，应当和 total 相等 */
  outstanding: number;
}

export interface CapitalResult {
  points: CapitalPoint[];
  start: number;
  /** 最后一批卖掉；没填多久卖掉时是成品备齐 */
  end: number;
  peak: CapitalPoint;
  average: number;
  /** 一共付出的，和卖掉后收回的成本 */
  paid: number;
  released: number;
  profit: number;
  /** 利润 ÷ 平均占用；时间太短或没有占用时没有 */
  yield?: number;
  yieldPerDay?: number;
  /** 从开始到全部卖掉多少秒；没填多久卖掉时没有 */
  payback?: number;
}

export interface CapitalInput {
  run: PlanRun;
  now: number;
  /** 成品备齐后多少天卖掉；没填就不算出售 */
  sellDays?: number;
  /** 挂单时付的中介费 ÷ 卖掉到手的钱 */
  listingShare?: (typeID: number) => number;
}

const DAY = 86_400_000;
const EPSILON = 1e-6;

/** 一批东西：数量、货值、花在上面的费用 */
interface Lot {
  quantity: number;
  goods: number;
  fees: number;
}
interface Event {
  at: number;
  /** 需要的东西齐了才轮到它 */
  takes: Flow[];
  run: () => void;
}

const noLot = (): Lot => ({ quantity: 0, goods: 0, fees: 0 });
const merge = (into: Lot, lot: Lot) => {
  into.quantity += lot.quantity;
  into.goods += lot.goods;
  into.fees += lot.fees;
};

export function capitalOf({ run, now, sellDays, listingShare }: CapitalInput): CapitalResult | undefined {
  const times = projectTimes(run, now);
  const products = new Set(run.steps.flatMap((step) => (step.kind === 'sell' ? step.takes.map((flow) => flow.typeID) : [])));
  // 要卖的拷贝是成品，不是生产用掉的图纸
  const blueprints = new Set(run.steps.flatMap((step) => (step.job && !products.has(step.job.blueprintTypeID) ? [step.job.blueprintTypeID] : [])));
  const made = new Set(run.steps.flatMap((step) => (step.job || step.kind === 'planet' ? step.gives.map((flow) => flow.typeID) : [])));

  /** 地点 → 物品 → 手上的一批 */
  const held = new Map<number, Map<number, Lot>>();
  const making = new Map<string, Lot>();
  const moving = new Map<string, Lot>();
  /** 没有东西可跟的费用：全丢了的货、失败的发明 */
  let sunk = 0;
  /** 买原版图纸的钱 */
  let assets = 0;
  let paid = 0;
  let released = 0;
  /** 还有成品不知道什么时候卖掉 */
  let unsold = false;
  /** 每种东西后面还要用多少，超出的就是余料 */
  const need = new Map<number, number>();
  const wants = (flow: Flow, quantity: number) => need.set(flow.typeID, (need.get(flow.typeID) ?? 0) + quantity);

  const put = (place: number, typeID: number, lot: Lot) => {
    const here = held.get(place) ?? new Map<number, Lot>();
    held.set(place, here);
    const pool = here.get(typeID) ?? noLot();
    here.set(typeID, pool);
    merge(pool, lot);
  };
  const placesFor = (flow: Flow) => new Set([...sourcesOf(run, flow.place), ...held.keys()]);
  const take = (flow: Flow, quantity: number): Lot => {
    const taken = noLot();
    for (const place of placesFor(flow)) {
      const pool = held.get(place)?.get(flow.typeID);
      const used = Math.min(pool?.quantity ?? 0, quantity - taken.quantity);
      if (!pool || used <= 0) continue;
      const share = used / pool.quantity;
      const lot = { quantity: used, goods: pool.goods * share, fees: pool.fees * share };
      merge(taken, lot);
      merge(pool, { quantity: -lot.quantity, goods: -lot.goods, fees: -lot.fees });
    }
    return taken;
  };
  /** 做完了：花的钱按得到的数量分给每样东西，什么都没得到就只剩费用 */
  const spread = (gives: readonly { flow: Flow; quantity: number; weight: number }[], lot: Lot) => {
    const all = gives.reduce((sum, entry) => sum + (entry.quantity > 0 ? entry.weight : 0), 0);
    if (!(all > 0)) {
      sunk += lot.goods + lot.fees;
      return;
    }
    for (const { flow, quantity, weight } of gives) {
      if (quantity > 0) put(flow.place, flow.typeID, { quantity, goods: (lot.goods * weight) / all, fees: (lot.fees * weight) / all });
    }
  };

  const events: Event[] = [];
  let last = Number.NEGATIVE_INFINITY;
  const add = (at: number, takes: Flow[], action: () => void) => {
    events.push({ at, takes, run: action });
    last = Math.max(last, at);
  };
  const expected = (step: RunStep, flow: Flow) => (step.status === 'done' ? gotOf(step, flow.typeID) : flow.quantity);

  const addPart = (step: RunStep, at: number, share: number, money: number, quantityOf: (flow: Flow) => number) => {
    if (share <= 0) return;
    if (step.kind === 'buy') {
      add(at, [], () => {
        paid += money;
        if (step.asset) assets += money;
        else spread(step.gives.map((flow) => ({ flow, quantity: quantityOf(flow), weight: quantityOf(flow) })), { quantity: 0, goods: money, fees: 0 });
      });
      return;
    }
    const takes = step.takes.map((flow) => ({ ...flow, quantity: quantityOf(flow) }));
    for (const flow of takes) wants(flow, flow.quantity);
    add(at, takes, () => {
      for (const flow of takes) {
        const lot = take(flow, flow.quantity);
        released += lot.goods + lot.fees;
        wants(flow, -flow.quantity);
      }
    });
  };

  for (const step of run.steps) {
    const time = times.get(step.id)!;
    const cost = step.paid ?? step.cost ?? Number.NaN;
    if (partial(step)) {
      const share = progressOf(step);
      const begun = step.startedAt ?? time.start;
      const wait = step.kind === 'sell' && step.status !== 'done' ? sellDays : 0;
      const rest = step.status === 'done' ? 0 : 1 - share;
      const money = step.status === 'doing' ? (step.paid ?? (step.cost ?? Number.NaN) * share) : cost;
      // 做完的按完成时间，做了一部分的按开始时间
      addPart(step, step.status === 'done' ? time.end : begun, share, share > 0 ? money : 0, (flow) => gotOf(step, flow.typeID));
      if (rest > 0) {
        if (step.kind === 'sell') last = Math.max(last, time.start);
        if (wait === undefined) {
          unsold = true;
          for (const flow of step.takes) wants(flow, flow.quantity - gotOf(step, flow.typeID));
          continue;
        }
        addPart(step, time.start + wait * DAY, rest, (step.cost ?? Number.NaN) * rest, (flow) => flow.quantity - gotOf(step, flow.typeID));
        // 没有售价就不知道经纪费多少，不算进占用，别的照常
        const listing = step.kind === 'sell' && wait > 0 ? (step.income ?? 0) * rest * (listingShare?.(step.takes[0]!.typeID) ?? 0) : 0;
        if (listing !== 0) {
          // 挂单时付，卖掉时收回；利润里已经扣过
          add(time.start, step.takes.map((flow) => ({ ...flow, quantity: flow.quantity - gotOf(step, flow.typeID) })), () => {
            paid += listing;
            sunk += listing;
          });
        }
      }
      continue;
    }
    for (const flow of step.takes) wants(flow, flow.quantity);
    const doing = step.kind === 'haul' ? moving : making;
    const begin = () => {
      paid += cost;
      const lot = noLot();
      const lots = new Map<number, Lot>();
      for (const flow of step.takes) {
        const taken = take(flow, flow.quantity);
        wants(flow, -flow.quantity);
        merge(lot, taken);
        lots.set(flow.typeID, taken);
      }
      lot.fees += cost;
      doing.set(step.id, lot);
      return lots;
    };
    const finish = (lots: ReadonlyMap<number, Lot>) => {
      const lot = doing.get(step.id)!;
      doing.delete(step.id);
      if (step.kind !== 'haul') {
        spread(step.gives.map((flow) => ({ flow, quantity: expected(step, flow), weight: weightOf(step, flow, expected(step, flow)) })), lot);
        return;
      }
      // 运输：各自的货值跟着各自的货，运费按计划分摊
      const planned = step.gives.reduce((sum, flow) => sum + (flow.cost ?? 0), 0);
      for (const flow of step.gives) {
        const own = lots.get(flow.typeID) ?? noLot();
        const freight = cost === 0 ? 0 : cost * (planned > 0 ? (flow.cost ?? 0) / planned : 1 / step.gives.length);
        spread([{ flow, quantity: expected(step, flow), weight: 1 }], { quantity: 0, goods: own.goods, fees: own.fees + freight });
      }
    };
    if (time.end - time.start < 1) add(time.start, step.takes, () => finish(begin()));
    else {
      let lots: ReadonlyMap<number, Lot> = new Map();
      add(time.start, step.takes, () => (lots = begin()));
      add(time.end, [], () => finish(lots));
    }
  }
  if (!events.length) return undefined;

  // ---- 按时间走 ----
  const points: CapitalPoint[] = [];
  const record = (at: number) => {
    const parts: CapitalParts = { materials: 0, making: 0, products: 0, transit: 0, surplus: 0, fees: sunk, blueprints: assets };
    const totals = new Map<number, Lot>();
    for (const here of held.values()) for (const [typeID, lot] of here) merge(totals.get(typeID) ?? totals.set(typeID, noLot()).get(typeID)!, lot);
    for (const [typeID, lot] of totals) {
      if (lot.quantity <= EPSILON) continue;
      const spare = Math.max(0, lot.quantity - (need.get(typeID) ?? 0)) / lot.quantity;
      // 多出来的蓝图拷贝不能当材料囤，花的钱算费用
      const extra = (lot.goods + lot.fees) * spare;
      if (blueprints.has(typeID)) parts.fees += extra;
      else parts.surplus += extra;
      parts[products.has(typeID) ? 'products' : made.has(typeID) ? 'making' : 'materials'] += lot.goods * (1 - spare);
      parts.fees += lot.fees * (1 - spare);
    }
    for (const lot of making.values()) {
      parts.making += lot.goods;
      parts.fees += lot.fees;
    }
    for (const lot of moving.values()) {
      parts.transit += lot.goods;
      parts.fees += lot.fees;
    }
    for (const kind of CAPITAL_KINDS) if (Math.abs(parts[kind]) < 0.005) parts[kind] = 0;
    points.push({ at, parts, total: CAPITAL_KINDS.reduce((sum, kind) => sum + parts[kind], 0), outstanding: paid - released });
  };

  const start = Math.min(run.startedAt, ...events.map((event) => event.at));
  for (const flow of run.opening) {
    // 库存里本来就有的不知道花了多少，不算进这份计划的占用
    const goods = flow.pile ? (flow.cost ?? Number.NaN) : 0;
    paid += goods;
    put(flow.place, flow.typeID, { quantity: flow.quantity, goods, fees: 0 });
  }
  const ready = (event: Event) =>
    event.takes.every((flow) => {
      let have = 0;
      for (const place of sourcesOf(run, flow.place)) have += held.get(place)?.get(flow.typeID)?.quantity ?? 0;
      return have >= flow.quantity - Math.max(EPSILON, flow.quantity * 1e-9);
    });
  const queue = events.map((event, index) => ({ event, index })).sort((a, b) => a.event.at - b.event.at || a.index - b.index).map(({ event }) => event);
  if (queue[0]!.at > start) record(start);
  while (queue.length) {
    const { at } = queue[0]!;
    // 同一时刻可能有好几步，先做东西已经在当地的；没运到就开工的排最后
    let same = queue.findIndex((event) => event.at > at);
    if (same < 0) same = queue.length;
    const batch = queue.splice(0, same);
    while (batch.length) {
      const next = batch.findIndex(ready);
      batch.splice(Math.max(0, next), 1)[0]!.run();
    }
    // 没有东西再要卖时，丢掉的和失败的也随着这份计划了结
    if (!queue.length && !unsold) {
      released += sunk;
      sunk = 0;
      for (const here of held.values()) {
        for (const [typeID, lot] of here) {
          if (!blueprints.has(typeID)) continue;
          released += lot.goods + lot.fees;
          here.delete(typeID);
        }
      }
    }
    record(at);
  }

  const end = Math.max(last, start);
  if (points.some((point) => !Number.isFinite(point.total)) || !Number.isFinite(paid)) return undefined;
  let area = 0;
  points.forEach((point, index) => (area += point.total * ((points[index + 1]?.at ?? end) - point.at)));
  const average = end > start ? area / (end - start) : points[points.length - 1]!.total;
  const { profit } = runTotals(run, now);
  const days = (end - start) / DAY;
  // 不到一小时的（多半是补记进度）折成每天没有意义
  const known = average > 0 && days > 1 / 24 && Number.isFinite(profit);
  return {
    points,
    start,
    end,
    peak: points.reduce((best, point) => (point.total > best.total ? point : best)),
    average,
    paid,
    released,
    profit,
    yield: known ? profit / average : undefined,
    yieldPerDay: known ? profit / average / days : undefined,
    // 没有售价，不知道收不收得回
    payback: unsold || !Number.isFinite(profit) ? undefined : (end - start) / 1000,
  };
}

/** 某个时间点的占用；开始之前没有 */
export function capitalAt(points: readonly CapitalPoint[], at: number): CapitalPoint | undefined {
  let found: CapitalPoint | undefined;
  for (const point of points) {
    if (point.at > at) break;
    found = point;
  }
  return found;
}
