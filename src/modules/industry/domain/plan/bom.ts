/**
 * 按地点的物料清单：每个地点要备齐什么、已有多少、还缺多少、缺的从哪里来。
 *
 *  - 从执行步骤推出来，和运输清单、执行进度是同一份数据；规划时用现在就开始会有的步骤；
 *  - 采购地点也是一个地点：要准备的是买来运走的东西，写明运到哪里；
 *  - 同一批货在出发地和目的地各出现一次，但只在买的那个地点算采购和金额；
 *  - 自己造的（制造、反应、精炼、行星上产、拷贝和发明）可以显示，但不进任何复制的列表，从别处运来的也一样；
 *    一部分自己造、一部分买的，只复制买的那部分；
 *  - 手上的和会送来的先分给先处理的需要，分出去就减掉，不会两处都算成自己的。
 */
import { ANYWHERE, gotOf, ledgerOf, partial, type PlanRun } from './run';

/** 运来、路上或正在做、当地造、当地精炼、当地行星上产、当地买、自己准备 */
export const BOM_SOURCES = ['haul', 'coming', 'make', 'refine', 'planet', 'buy', 'self'] as const;
/** 在当地做出来的 */
const LOCAL: readonly string[] = ['make', 'refine', 'planet'];
export type BomSourceKind = (typeof BOM_SOURCES)[number];

export interface BomSource {
  kind: BomSourceKind;
  quantity: number;
  /** 其中计划里自己造出来的 */
  made: number;
  /** 运来的：从哪里 */
  from?: number;
  /** 当地买的：计划里一共花多少；缺价格时是 NaN */
  cost: number;
  /** 当地买的：什么时候买多少 */
  batches: BomBatch[];
}

export interface BomBatch {
  /** 毫秒时间戳 */
  at: number;
  quantity: number;
  cost: number;
}

export interface BomLine {
  typeID: number;
  need: number;
  have: number;
  /** 已有的里面自己造出来的 */
  haveMade: number;
  sources: BomSource[];
  /** 没有任何步骤会送来的，要重排才有着落 */
  missing: number;
  /** 要运走的部分运到哪里 */
  to: { place: number; quantity: number }[];
  /** 最后用在哪种活动上，合计等于需要的数量；要运走的按运到以后的用途算 */
  uses: Map<BomActivity, number>;
}

/** 按活动分组时的顺序；other 是没有哪个活动用到的 */
export const BOM_ACTIVITIES = ['manufacturing', 'reaction', 'copying', 'invention', 'refine', 'planet', 'other'] as const;
export type BomActivity = (typeof BOM_ACTIVITIES)[number];

/** 这个地点在计划里用来做什么；一个地点可以身兼数职 */
export const BOM_ROLES = ['buy', 'refine', 'planet', 'reaction', 'engineering', 'stockpile'] as const;
export type BomRole = (typeof BOM_ROLES)[number];

export interface BomSite {
  place: number;
  roles: BomRole[];
  lines: BomLine[];
}

const EPSILON = 1e-6;

interface Pool {
  place: number;
  typeID: number;
  left: number;
  kind: BomSourceKind | 'have';
  from?: number;
  /** 每个多少钱 */
  unit: number;
  /** 自己造的占多少，0 到 1；运来的要看出发地 */
  made: number;
  /** 买的：什么时候 */
  at?: number;
}

export function bomOf(run: PlanRun): BomSite[] {
  const ledger = ledgerOf(run);
  const pools: Pool[] = [];
  const pool = (entry: Pool) => {
    if (entry.left > EPSILON) pools.push(entry);
  };
  const origin = originsOf(run);
  /** 手上和路上的分不出是哪一批：没有买过的都算自己造的，也买过的最多算到造出来的数 */
  const madeShare = (typeID: number, quantity: number): number => {
    const { made = false, bought = false, done = 0 } = origin.get(typeID) ?? {};
    if (!made || !(quantity > 0)) return 0;
    if (!bought) return 1;
    const used = Math.min(quantity, done);
    origin.set(typeID, { made, bought, done: done - used });
    return used / quantity;
  };
  for (const [place, here] of ledger.held) for (const [typeID, left] of here) pool({ place, typeID, left, kind: 'have', unit: 0, made: madeShare(typeID, left) });
  for (const { place, typeID, quantity } of ledger.coming) pool({ place, typeID, left: quantity, kind: 'coming', unit: 0, made: madeShare(typeID, quantity) });
  const open = run.steps.filter((step) => step.status === 'todo' || (step.status === 'doing' && partial(step)));
  for (const step of open) {
    if (step.asset) continue;
    const kind = step.kind === 'haul' ? 'haul' : step.kind === 'refine' || step.kind === 'planet' ? step.kind : step.kind === 'job' ? 'make' : step.self ? 'self' : 'buy';
    for (const flow of step.gives) {
      const unit = kind === 'buy' ? (step.cost ?? Number.NaN) / flow.quantity : 0;
      pool({ place: flow.place, typeID: flow.typeID, left: flow.quantity - gotOf(step, flow.typeID), kind, from: step.leg?.from, unit, made: LOCAL.includes(kind) ? 1 : 0, at: kind === 'buy' ? step.start : undefined });
    }
  }
  const rank = (entry: Pool) => (entry.kind === 'have' ? -1 : BOM_SOURCES.indexOf(entry.kind));
  pools.sort((a, b) => rank(a) - rank(b) || (a.at ?? 0) - (b.at ?? 0));

  const byType = new Map<number, Pool[]>();
  for (const entry of pools) (byType.get(entry.typeID) ?? byType.set(entry.typeID, []).get(entry.typeID)!).push(entry);

  const sites = new Map<number, Map<number, BomLine>>();
  const lineOf = (place: number, typeID: number): BomLine => {
    const site = sites.get(place) ?? new Map<number, BomLine>();
    sites.set(place, site);
    const line = site.get(typeID) ?? { typeID, need: 0, have: 0, haveMade: 0, sources: [], missing: 0, to: [], uses: new Map() };
    site.set(typeID, line);
    return line;
  };
  const addSource = (line: BomLine, { at, ...rest }: Omit<BomSource, 'batches'> & { at?: number }) => {
    const source: BomSource = { ...rest, batches: at === undefined ? [] : [{ at, quantity: rest.quantity, cost: rest.cost }] };
    const same = line.sources.find((entry) => entry.kind === source.kind && entry.from === source.from);
    if (same) {
      same.quantity += source.quantity;
      same.made += source.made;
      same.cost += source.cost;
      for (const batch of source.batches) {
        const known = same.batches.find((entry) => entry.at === batch.at);
        if (known) {
          known.quantity += batch.quantity;
          known.cost += batch.cost;
        } else same.batches.push(batch);
      }
    } else line.sources.push(source);
  };
  const addUse = (line: BomLine, activity: BomActivity | undefined, quantity: number) => {
    if (activity && quantity > 0) line.uses.set(activity, (line.uses.get(activity) ?? 0) + quantity);
  };
  const addTo = (line: BomLine, place: number, quantity: number) => {
    const same = line.to.find((entry) => entry.place === place);
    if (same) same.quantity += quantity;
    else line.to.push({ place, quantity });
  };
  /** 从一个地点运到另一个地点的：多少是在那里造的，多少又是从更远的地方运来的 */
  const moves = new Map<string, Move>();
  const moveKey = (from: number, to: number, typeID: number) => `${from}:${to}:${typeID}`;
  const addMove = (to: number, place: number, entry: Pool, quantity: number) => {
    const key = moveKey(place, to, entry.typeID);
    const move = moves.get(key) ?? { quantity: 0, made: 0, hauled: [] };
    moves.set(key, move);
    move.quantity += quantity;
    if (entry.kind === 'haul' && entry.from !== undefined) move.hauled.push({ from: entry.from, quantity });
    else move.made += quantity * entry.made;
  };
  /** 从一个地点（和不限地点的）拿，返回还差多少。运走的不算当地造出来的：那是产出，不用备 */
  const supply = (place: number, typeID: number, quantity: number, { to, activity }: { to?: number; activity?: BomActivity }): number => {
    let left = quantity;
    for (const entry of byType.get(typeID) ?? []) {
      if (left <= EPSILON) break;
      if (entry.left <= EPSILON || (entry.place !== place && entry.place !== ANYWHERE)) continue;
      const used = Math.min(entry.left, left);
      if (used <= EPSILON) continue;
      entry.left -= used;
      left -= used;
      if (to !== undefined) addMove(to, place, entry, used);
      if (to !== undefined && LOCAL.includes(entry.kind)) continue;
      const line = lineOf(place, typeID);
      line.need += used;
      addUse(line, activity, used);
      if (entry.kind === 'have') {
        line.have += used;
        line.haveMade += used * entry.made;
      } else addSource(line, { kind: entry.kind, from: entry.from, quantity: used, made: used * entry.made, cost: used * entry.unit, at: entry.at });
      if (to !== undefined) addTo(line, to, used);
    }
    return left > EPSILON ? left : 0;
  };

  const short: { place: number; typeID: number; quantity: number; activity: BomActivity }[] = [];
  for (const step of open) {
    if (step.kind !== 'job' && step.kind !== 'refine' && step.kind !== 'planet') continue;
    const activity = step.job?.kind ?? (step.kind === 'refine' ? 'refine' : 'planet');
    for (const { place, typeID, quantity } of step.takes) {
      const left = supply(place, typeID, quantity, { activity });
      if (left > 0) short.push({ place, typeID, quantity: left, activity });
    }
  }
  for (const step of open) {
    // 成品运去卖，不是要备的料
    if (step.kind !== 'haul' || !step.leg || step.leg.key.startsWith('out:')) continue;
    for (const { place, typeID, quantity } of step.takes) {
      const left = supply(place, typeID, quantity, { to: step.leg.to });
      if (left <= 0) continue;
      const line = lineOf(place, typeID);
      line.need += left;
      line.missing += left;
      addTo(line, step.leg.to, left);
    }
  }
  // 两地之间没选运法：没有运输步骤，但东西还是要从那边拿过来
  for (const { place, typeID, quantity, activity } of short) {
    const line = lineOf(place, typeID);
    line.need += quantity;
    addUse(line, activity, quantity);
    let left = quantity;
    for (const [from, to] of run.links) {
      if (to !== place || left <= 0) continue;
      const rest = supply(from, typeID, left, { to: place });
      if (left - rest > EPSILON) addSource(line, { kind: 'haul', from, quantity: left - rest, made: 0, cost: 0 });
      left = rest;
    }
    line.missing += left;
  }

  // 原版图纸不会用掉，没有哪一步拿走它，单独列
  for (const step of open) {
    for (const flow of step.asset ? step.gives : []) {
      const line = lineOf(flow.place, flow.typeID);
      line.need += flow.quantity;
      addUse(line, run.steps.find((entry) => entry.job?.blueprintTypeID === flow.typeID)?.job?.kind, flow.quantity);
      addSource(line, { kind: 'buy', quantity: flow.quantity, made: 0, cost: step.cost ?? Number.NaN, at: step.start });
    }
  }

  /** 从 from 运到 to 的里面，自己造的占多少 */
  const madeMoved = (from: number, to: number, typeID: number, seen: readonly number[] = []): number => {
    const move = moves.get(moveKey(from, to, typeID));
    if (!move || seen.includes(from)) return 0;
    const made = move.hauled.reduce((sum, entry) => sum + entry.quantity * madeMoved(entry.from, from, typeID, [...seen, from]), move.made);
    return made / move.quantity;
  };
  for (const [place, lines] of sites) {
    for (const line of lines.values()) {
      for (const source of line.sources) if (source.kind === 'haul' && source.from !== undefined) source.made = source.quantity * madeMoved(source.from, place, line.typeID);
    }
  }

  settleUses(sites);

  const roles = new Map<number, Set<BomRole>>();
  const addRole = (place: number | undefined, role: BomRole) => {
    if (place !== undefined) roles.set(place, (roles.get(place) ?? new Set()).add(role));
  };
  addRole(run.sites.stockpile, 'stockpile');
  for (const step of open) {
    if (step.kind === 'buy' && !step.self) for (const flow of step.gives) addRole(flow.place, 'buy');
    if (step.kind === 'refine' || step.kind === 'planet') for (const flow of step.takes) addRole(flow.place, step.kind);
    if (step.job) for (const flow of step.gives) addRole(flow.place, step.job.kind === 'reaction' ? 'reaction' : 'engineering');
  }

  const { materials, planet, reaction, engineering, stockpile } = run.sites;
  const order = [materials, planet, reaction, engineering, stockpile];
  const orderOf = (place: number) => (order.includes(place) ? order.indexOf(place) : order.length);
  return [...sites]
    .map(([place, lines]) => ({ place, roles: BOM_ROLES.filter((role) => roles.get(place)?.has(role)), lines: [...lines.values()].filter((line) => line.need > EPSILON) }))
    .filter((site) => site.lines.length > 0)
    .sort((a, b) => orderOf(a.place) - orderOf(b.place) || a.place - b.place);
}

interface Move {
  quantity: number;
  made: number;
  hauled: { from: number; quantity: number }[];
}

/** 每种东西在计划里是不是自己造、有没有买，已经造出来或正在造的有多少 */
function originsOf(run: PlanRun) {
  const origins = new Map<number, { made: boolean; bought: boolean; done: number }>();
  for (const step of run.steps) {
    const makes = step.kind === 'job' || step.kind === 'refine' || step.kind === 'planet';
    if (!makes && (step.kind !== 'buy' || step.asset)) continue;
    for (const flow of step.gives) {
      const known = origins.get(flow.typeID) ?? { made: false, bought: false, done: 0 };
      if (makes) {
        known.made = true;
        if (step.status === 'done') known.done += gotOf(step, flow.typeID);
        else if (step.status === 'doing') known.done += flow.quantity;
      } else known.bought = true;
      origins.set(flow.typeID, known);
    }
  }
  return origins;
}

/** 运走的部分按运到以后的用途分；运到哪里都没人用的算其他 */
function settleUses(sites: ReadonlyMap<number, ReadonlyMap<number, BomLine>>) {
  const done = new Set<BomLine>();
  const settle = (line: BomLine) => {
    if (done.has(line)) return line.uses;
    done.add(line);
    for (const { place, quantity } of line.to) {
      const there = sites.get(place)?.get(line.typeID);
      const uses = there && there !== line ? [...settle(there)] : [];
      const total = uses.reduce((sum, [, amount]) => sum + amount, 0);
      for (const [activity, amount] of total > 0 ? uses : ([['other', 1]] as const)) line.uses.set(activity, (line.uses.get(activity) ?? 0) + (quantity * amount) / (total || 1));
    }
    return line.uses;
  };
  for (const lines of sites.values()) lines.forEach(settle);
}

/** 一行按用途拆成几行，每一列加起来都和原来一样 */
export function splitLine(line: BomLine): { activity: BomActivity; line: BomLine }[] {
  const parts = BOM_ACTIVITIES.flatMap((activity) => {
    const amount = line.uses.get(activity) ?? 0;
    return amount > EPSILON ? [{ activity, amount }] : [];
  });
  if (parts.length < 2) return [{ activity: parts[0]?.activity ?? 'other', line }];
  const total = parts.reduce((sum, part) => sum + part.amount, 0);
  let before = 0;
  return parts.map(({ activity, amount }) => {
    const [from, to] = [before / total, (before + amount) / total];
    before += amount;
    /** 数量是整数，分到每一份也取整 */
    const cut = (quantity: number) => Math.round(quantity * to) - Math.round(quantity * from);
    const money = (cost: number) => cost * (to - from);
    return {
      activity,
      line: {
        ...line,
        need: cut(line.need),
        have: cut(line.have),
        haveMade: money(line.haveMade),
        missing: cut(line.missing),
        sources: line.sources
          .map((source) => ({ ...source, quantity: cut(source.quantity), made: Math.min(cut(source.quantity), money(source.made)), cost: money(source.cost), batches: source.batches.map((batch) => ({ ...batch, quantity: cut(batch.quantity), cost: money(batch.cost) })) }))
          .filter((source) => source.quantity > 0),
        to: line.to.map((entry) => ({ ...entry, quantity: cut(entry.quantity) })).filter((entry) => entry.quantity > 0),
        uses: new Map([[activity, amount]]),
      },
    };
  });
}

/** 还缺多少 */
export const shortOf = (line: BomLine): number => {
  const short = line.need - line.have;
  return short > EPSILON ? short : 0;
};
/** 就在这个地点做出来的 */
const localOf = (line: BomLine): number => line.sources.reduce((sum, source) => sum + (LOCAL.includes(source.kind) ? source.quantity : 0), 0);
/** 还要从外面弄来多少：当地造、当地精炼的不算缺 */
export const outsideOf = (line: BomLine): number => {
  const outside = shortOf(line) - localOf(line);
  return outside > EPSILON ? outside : 0;
};
/** 缺的全部就在这里做，不用另外准备 */
export const madeHere = (line: BomLine): boolean => localOf(line) > 0 && outsideOf(line) === 0;
/** 在这个地点买的 */
export const boughtHere = (line: BomLine): BomSource | undefined => line.sources.find((source) => source.kind === 'buy');

/** 会送来的里面自己造的，不管是不是在这里造 */
const madeOf = (line: BomLine): number => line.sources.reduce((sum, source) => sum + source.made, 0);

/** 这个地点还要从外面弄来的：自己造的都不列，不管在哪里造 */
export const outstanding = (site: BomSite): { typeID: number; quantity: number }[] =>
  site.lines.flatMap((line) => {
    const quantity = shortOf(line) - madeOf(line);
    return quantity > EPSILON ? [{ typeID: line.typeID, quantity: Math.ceil(quantity - EPSILON) }] : [];
  });

/** 这个地点要备齐的全部数量，不扣已有的；自己造的都不列 */
export const everything = (site: BomSite): { typeID: number; quantity: number }[] =>
  site.lines.flatMap((line) => {
    const quantity = line.need - line.haveMade - madeOf(line);
    return quantity > EPSILON ? [{ typeID: line.typeID, quantity: Math.ceil(quantity - EPSILON) }] : [];
  });

/** 在这个地点要买的：会从别处运来的不列，免得买重 */
export const purchases = (site: BomSite): { typeID: number; quantity: number }[] =>
  site.lines.flatMap((line) => {
    const quantity = (boughtHere(line)?.quantity ?? 0) + line.missing;
    return quantity > EPSILON ? [{ typeID: line.typeID, quantity: Math.ceil(quantity - EPSILON) }] : [];
  });

/** 这个地点分几次买：每次什么时候、一共多少钱 */
export function buyDates(site: BomSite): { at: number; cost: number }[] {
  const dates = new Map<number, number>();
  for (const line of site.lines) for (const { at, cost } of boughtHere(line)?.batches ?? []) dates.set(at, (dates.get(at) ?? 0) + cost);
  return [...dates].map(([at, cost]) => ({ at, cost })).sort((a, b) => a.at - b.at);
}
/** 某一次要买的 */
export const boughtAt = (site: BomSite, at: number): { typeID: number; quantity: number }[] =>
  site.lines.flatMap((line) => {
    const batch = boughtHere(line)?.batches.find((entry) => entry.at === at);
    return batch ? [{ typeID: line.typeID, quantity: Math.ceil(batch.quantity - EPSILON) }] : [];
  });

/** 每行「名称 + 制表符 + 数量」，游戏里复制物品栏也是这个格式 */
export const bomText = (items: readonly { typeID: number; quantity: number }[], nameOf: (typeID: number) => string): string =>
  items.map((item) => `${nameOf(item.typeID)}\t${item.quantity}`).join('\n');
