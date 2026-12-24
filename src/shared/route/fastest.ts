/**
 * 自动找最快的路线（纯函数）：过门和跳跃随便混，计入冷却和疲劳，等多久再跳也一起选。
 *
 * 状态是“到了哪个星系、什么时候、冷却和疲劳什么时候走完”。三个时刻都不晚于另一个的走法一定不差，
 * 每个星系只留互相比不过的走法；再用“不计疲劳也至少还要多久”剪掉不可能更快的。
 *
 * 结果是近似的：
 * - 搜索时多等的时间只试 HOLDS 里的几档，差得很少的走法当作一样；
 * - 搜到的前几条路线，再按 STEP 分钟一档重新排一遍每一跳前等多久；
 * - 先粗搜一遍得到一个不差的结果，再用它剪枝细搜一遍；
 * - 搜索有步数上限，到了上限就用已经找到的里面最快的（complete 是 false）。
 */
import type { GateDistance } from '@/core/sde/gatePositions';
import type { GateGraph } from '@/core/sde/gateRoute';
import { gateBlocked, type GateLimits } from './gateLimits';
import { AVERAGE_WARP_AU, warpSeconds, type Flight } from './gateTime';
import { canJumpTo, FIRST_UNKNOWN_SPACE_ID, lightYears } from './jump';
import { afterJump, MAX_FATIGUE, MIN_FATIGUE, type JumpTimer } from './jumpCost';
import { MinQueue } from './queue';
import { gateAvoided, type RouteAvoid } from './routeAvoid';
import type { RouteMode } from './routing';
import { securityClass } from './security';
import type { MapSystem } from './types';

export interface FastestInput {
  systems: ReadonlyMap<number, MapSystem>;
  graph: GateGraph;
  distance?: GateDistance;
  /** 起点、途经点、终点 */
  stops: readonly number[];
  avoid: RouteAvoid;
  /** shortest 以外的两种都只过高安的星门；avoid 实在走不通时放开 */
  mode: RouteMode;
  limits?: GateLimits;
  range: number;
  /** 舰船的疲劳倍率 */
  multiplier: number;
  /** 通过时间，秒 */
  pass: number;
  flight: Flight;
  start?: JumpTimer;
  /** 到达时疲劳最多剩几分钟；不填就不管 */
  maxFatigue?: number;
  /** 中途只在这些星系落地；途经点和终点不受限制 */
  landings?: ReadonlySet<number>;
}

export interface FastestStep {
  kind: 'gate' | 'jump';
  to: number;
  /** 走这一步之前，冷却结束后再多等几分钟 */
  hold: number;
}
export type FastestResult =
  | {
      steps: FastestStep[];
      /** 全程分钟数、到达时的疲劳 */
      minutes: number;
      fatigue: number;
      /** 搜完了；false 是到了步数上限 */
      complete: boolean;
    }
  /** 走不到；minFatigue：能走到，但到达时的疲劳最低也有这么多 */
  | { failed: true; minFatigue?: number };

/** 搜索时试着多等的分钟数；另外总会试等到疲劳降到 10 分钟（再等没有用） */
const HOLDS = [0, 1, 2, 4, 7, 11, 16, 23, 32, 45, 60, 80, 105, 135, 170, 210];
/** 重新排等待时的一档 */
const STEP = 0.25;
/** 差在这以内的走法当作一样，分钟 */
const PASSES = [
  { near: 0.5, nearFatigue: 15 },
  { near: 0.1, nearFatigue: 3 },
];
const MAX_LABELS = 250_000;
/** 重新排等待的路线条数 */
const FINALISTS = 24;
/** 下界里过门时间占多少，其余是冷却：任意比例都是下界，取最大的 */
const SHARES = [0, 0.35, 0.65, 1];

const wholeSeconds = (minutes: number) => Math.max(0, Math.ceil(minutes * 60 - 1e-6) / 60);

/** 一条定下来的路线：几次跳跃，每次跳跃之前和最后过门各要几分钟 */
interface Skeleton {
  /** 每一跳之前过门的分钟数 */
  gates: number[];
  distances: number[];
  tail: number;
}

/** 路线定了以后，每一跳前等到什么时候最好；到不了要求的疲劳时返回 undefined */
export function bestHolds(
  { gates, distances, tail }: Skeleton,
  pass: number,
  start: JumpTimer,
  maxFatigue = Infinity,
  step = STEP,
): { minutes: number; fatigue: number; holds: number[] } | undefined {
  interface Row {
    /** 落地时刻、冷却走完、疲劳走完 */
    at: number;
    ready: number;
    clear: number;
    hold: number;
    from?: Row;
  }
  let rows: Row[] = [{ at: 0, ready: start.cooldown, clear: start.fatigue, hold: 0 }];
  distances.forEach((effective, index) => {
    const next: Row[] = [];
    for (const row of rows) {
      const earliest = Math.max(row.at + gates[index]!, row.ready);
      const spare = Math.max(0, row.clear - earliest - MIN_FATIGUE);
      for (let k = 0; ; k++) {
        const hold = Math.min(k * step, spare);
        const leave = earliest + hold;
        const timer = afterJump(Math.max(0, row.clear - leave), effective);
        const at = leave + pass;
        next.push({ at, ready: at + timer.cooldown, clear: at + timer.fatigue, hold, from: row });
        if (hold >= spare) break;
      }
    }
    // 下一次能起跳的时刻越晚，疲劳必须越早走完才值得留
    const after = gates[index + 1] ?? tail;
    const last = index === distances.length - 1;
    const key = (row: Row) => (last ? row.at + after : Math.max(row.at + after, row.ready));
    next.sort((a, b) => key(a) - key(b) || a.clear - b.clear);
    rows = [];
    let clear = Infinity;
    for (const row of next) {
      if (row.clear >= clear - 1e-9) continue;
      clear = row.clear;
      rows.push(row);
    }
  });
  let best: { row: Row; minutes: number } | undefined;
  for (const row of rows) {
    // 最后还要过门时，可以落地后先等一会再走
    const arrive = row.at + tail;
    const minutes =
      tail > 0 || !distances.length ? Math.max(arrive, row.clear - maxFatigue) : arrive;
    if (row.clear - minutes > maxFatigue + 1e-9) continue;
    if (!best || minutes < best.minutes) best = { row, minutes };
  }
  if (!best) return undefined;
  const holds = [best.minutes - best.row.at - tail];
  for (let row: Row = best.row; row.from; row = row.from) holds.unshift(row.hold);
  return { minutes: best.minutes, fatigue: Math.max(0, best.row.clear - best.minutes), holds };
}

export function findFastest(input: FastestInput): FastestResult {
  const result = search(input, input.mode !== 'shortest');
  return 'failed' in result && input.mode === 'avoid' ? search(input, false) : result;
}

function search(input: FastestInput, onlyHigh: boolean): FastestResult {
  const { systems, graph, distance, stops, avoid, limits, range, multiplier, flight } = input;
  const pass = input.pass / 60;
  const start = input.start ?? { fatigue: 0, cooldown: 0 };
  const limit = input.maxFatigue ?? Infinity;
  const wanted = new Set(stops);
  const nodes = [...systems.values()].filter(
    (system) =>
      wanted.has(system.id) ||
      (!avoid.systems.has(system.id) && (graph.has(system.id) || canJumpTo(system))),
  );
  const count = nodes.length;
  const indexOf = new Map(nodes.map((system, index) => [system.id, index]));
  const path = stops.map((id) => indexOf.get(id) ?? -1);
  if (path.includes(-1)) return { failed: true };

  // ---- 能走的边 ----
  const landable = nodes.map(
    (system) =>
      canJumpTo(system) &&
      (wanted.has(system.id) || !input.landings || input.landings.has(system.id)),
  );
  /** 能跳去 v 的星系，和乘过倍率的距离 */
  const reach = nodes.map((): { ids: number[]; far: number[] } => ({ ids: [], far: [] }));
  const from = nodes.map((): { ids: number[]; far: number[] } => ({ ids: [], far: [] }));
  if (range > 0) {
    nodes.forEach((goal, v) => {
      if (!landable[v]) return;
      const [x, y, z] = goal.position;
      for (let u = 0; u < count; u++) {
        const system = nodes[u]!;
        const [a, b, c] = system.position;
        if (
          u === v ||
          Math.abs(a - x) > range ||
          Math.abs(b - y) > range ||
          Math.abs(c - z) > range
        )
          continue;
        if (system.id >= FIRST_UNKNOWN_SPACE_ID) continue;
        const far = lightYears(system, goal);
        if (far > range) continue;
        from[v]!.ids.push(u);
        from[v]!.far.push(far * multiplier);
        reach[u]!.ids.push(v);
        reach[u]!.far.push(far * multiplier);
      }
    });
  }
  const doors = nodes.map((system) =>
    (graph.get(system.id) ?? []).flatMap((id) => {
      const v = indexOf.get(id);
      if (v === undefined || (limits && gateBlocked(nodes[v], limits))) return [];
      if (gateAvoided(avoid, system.id, id)) return [];
      if (onlyHigh && !wanted.has(id) && securityClass(nodes[v]!.security) !== 'high') return [];
      return [v];
    }),
  );
  const doorsInto = nodes.map((): number[] => []);
  doors.forEach((list, u) => list.forEach((v) => doorsInto[v]!.push(u)));
  const flown = new Map<number, number>();
  /** 跃迁一次几分钟，按 0.1 AU 记住 */
  const warp = (au: number): number => {
    if (au <= 0) return 0;
    const key = Math.round(au * 10);
    let minutes = flown.get(key);
    if (minutes === undefined) {
      minutes = (flight.align + warpSeconds(au, flight.warp, flight.speed)) / 60;
      flown.set(key, minutes);
    }
    return minutes;
  };
  const average = warp(AVERAGE_WARP_AU);
  /** 从 came 过门进 u，再过门去 v；came 是 -1 时不知道在星系里的哪里 */
  const gateTime = (came: number, u: number, v: number): number => {
    if (came === v) return pass;
    const au = came < 0 ? undefined : distance?.(nodes[u]!.id, nodes[came]!.id, nodes[v]!.id);
    return (au === undefined ? average : warp(au)) + pass;
  };
  const lags = new Map<number, number>();
  /** 从 a 进 u 的，接下来过门最多比从 b 进来的慢几分钟；原路返回只在途经点有意义 */
  const lag = (u: number, a: number, b: number): number => {
    if (a === b) return 0;
    const key = (u * (count + 1) + a + 1) * (count + 1) + b + 1;
    let most = lags.get(key);
    if (most === undefined) {
      most = 0;
      for (const v of doors[u]!) {
        if (v === b && !wanted.has(nodes[u]!.id)) continue;
        most = Math.max(most, gateTime(a, u, v) - gateTime(b, u, v));
      }
      lags.set(key, most);
    }
    return most;
  };
  /** 不管从哪座门进来，去 v 至少要多久 */
  const gateLeast = (u: number, v: number): number => {
    let least = average + pass;
    for (const came of doorsInto[u]!) least = Math.min(least, gateTime(came, u, v));
    return least;
  };

  // ---- 下界：到最后一站至少还要几分钟（不计疲劳） ----
  const stages = stops.length - 1;
  /** bounds[段][比例]：still 是后面不再跳，more 是后面至少还跳一次 */
  const bounds: { still: Float64Array; more: Float64Array }[][] = [];
  const least = doors.map((list, u) => list.map((v) => gateLeast(u, v)));
  for (let stage = stages - 1; stage >= 0; stage--) {
    bounds[stage] = SHARES.map((share, which) => {
      const still = new Float64Array(count).fill(Infinity);
      const more = new Float64Array(count).fill(Infinity);
      const goal = path[stage + 1]!;
      const next = bounds[stage + 1]?.[which];
      still[goal] = next ? next.still[goal]! : share * average;
      more[goal] = next ? next.more[goal]! : Infinity;
      // 到最后一站时如果是跳过去的，不用再跃迁
      const landed = next ? still[goal]! : 0;
      const queue = new MinQueue<number>();
      const put = (list: Float64Array, node: number, cost: number, tag: number) => {
        if (cost >= list[node]!) return;
        list[node] = cost;
        queue.push(cost, node * 2 + tag);
      };
      if (still[goal]! < Infinity) queue.push(still[goal]!, goal * 2);
      if (more[goal]! < Infinity) queue.push(more[goal]!, goal * 2 + 1);
      while (queue.size) {
        const { cost, value } = queue.pop()!;
        const node = value >> 1;
        const jumps = value & 1;
        if (cost > (jumps ? more : still)[node]!) continue;
        for (const u of doorsInto[node]!) {
          const step = share * least[u]![doors[u]!.indexOf(node)]!;
          put(jumps ? more : still, u, cost + step, jumps);
        }
        const { ids, far } = from[node]!;
        const base = jumps ? cost : node === goal ? landed : cost;
        for (let i = 0; i < ids.length; i++) {
          put(more, ids[i]!, base + pass + (jumps ? (1 - share) * (1 + far[i]!) : 0), 1);
        }
      }
      return { still, more };
    });
  }
  /** 冷却还剩 cooling 分钟时，至少还要多久 */
  const bound = (stage: number, node: number, cooling: number): number => {
    let best = 0;
    for (let i = 0; i < SHARES.length; i++) {
      const { still, more } = bounds[stage]![i]!;
      const value = Math.min(still[node]!, more[node]! + (1 - SHARES[i]!) * cooling);
      if (value > best) best = value;
    }
    return best;
  };

  /** 冷却已经走完时的下界，先算好 */
  const floor = Array.from({ length: stages }, (_, stage) =>
    Float64Array.from({ length: count }, (_, node) => bound(stage, node, 0)),
  );

  // ---- 搜索 ----
  interface Label {
    node: number;
    stage: number;
    at: number;
    ready: number;
    clear: number;
    /** 从哪个星系过门进来的；跳进来的和起点是 -1 */
    came: number;
    parent?: Label;
    dead?: boolean;
  }
  let kept: (Label[] | undefined)[] = [];
  let queue = new MinQueue<Label>();
  let near = 0;
  let nearFatigue = 0;
  const finished: { label: Label; minutes: number }[] = [];
  let worst = Infinity;
  const finish = (label: Label) => {
    let minutes = label.at;
    if (label.came >= 0) minutes = Math.max(minutes + average, label.clear - limit);
    else if (label.clear - minutes > limit + 1e-9) return;
    finished.push({ label, minutes });
    if (minutes < worst) worst = minutes;
  };
  const add = (
    node: number,
    stage: number,
    at: number,
    ready: number,
    clear: number,
    came: number,
    parent?: Label,
  ) => {
    while (stage < stages && node === path[stage + 1]) stage++;
    if (stage === stages) return finish({ node, stage, at, ready, clear, came, parent });
    // 疲劳走完的时刻只会往后推，所以到达不会早于 clear − limit
    const cost = Math.max(at + bound(stage, node, Math.max(0, ready - at)), clear - limit);
    if (!(cost < worst)) return;
    const list = (kept[stage * count + node] ??= []);
    for (const other of list) {
      if (
        other.at <= at + near &&
        other.ready <= ready + near &&
        other.clear <= clear + nearFatigue &&
        other.at + lag(node, other.came, came) <= at + near
      )
        return;
    }
    let size = 0;
    for (const other of list) {
      if (
        at <= other.at &&
        ready <= other.ready &&
        clear <= other.clear &&
        at + lag(node, came, other.came) <= other.at
      )
        other.dead = true;
      else list[size++] = other;
    }
    list.length = size;
    const label = { node, stage, at, ready, clear, came, parent };
    list.push(label);
    queue.push(cost, label);
  };
  let complete = false;
  for (const settings of PASSES) {
    ({ near, nearFatigue } = settings);
    kept = new Array(stages * count);
    queue = new MinQueue();
    add(path[0]!, 0, 0, start.cooldown, Math.min(MAX_FATIGUE, start.fatigue), -1);
    complete = expand();
  }

  /** 搜完了返回 true */
  function expand(): boolean {
    let popped = 0;
    while (queue.size) {
      if (popped >= MAX_LABELS) return false;
      const { cost, value: label } = queue.pop()!;
      // 剩下的都不会更快
      if (cost >= worst) break;
      if (label.dead) continue;
      popped++;
      const { node, stage, at, ready, clear, came } = label;
      for (const v of doors[node]!)
        add(v, stage, at + gateTime(came, node, v), ready, clear, node, label);
      const earliest = Math.max(at, ready);
      const spare = Math.max(0, clear - earliest - MIN_FATIGUE);
      const { ids, far } = reach[node]!;
      for (let k = 0; k <= HOLDS.length; k++) {
        const hold = Math.min(HOLDS[k] ?? spare, spare);
        const leave = earliest + hold;
        const fatigue = Math.max(0, clear - leave);
        const landed = leave + pass;
        if (landed >= worst) break;
        const room = worst - landed;
        const least = floor[stage]!;
        const target = path[stage + 1]!;
        for (let i = 0; i < ids.length; i++) {
          const v = ids[i]!;
          // 跳到这一段的终点时不用再跃迁，下界里多算了
          if (v !== target && least[v]! >= room) continue;
          const timer = afterJump(fatigue, far[i]!);
          add(v, stage, landed, landed + timer.cooldown, landed + timer.fatigue, -1, label);
        }
        if (hold >= spare) break;
      }
    }

    return true;
  }

  // ---- 前几条路线重新排等待 ----
  finished.sort((a, b) => a.minutes - b.minutes);
  let best: { steps: FastestStep[]; minutes: number; fatigue: number } | undefined;
  const seen = new Set<string>();
  for (const { label } of finished) {
    if (seen.size >= FINALISTS) break;
    const chain: Label[] = [];
    for (let at: Label | undefined = label; at; at = at.parent) chain.unshift(at);
    const key = chain.map((row) => `${row.came < 0 ? 'j' : 'g'}${row.node}`).join();
    if (seen.has(key)) continue;
    seen.add(key);
    const gates: number[] = [];
    const distances: number[] = [];
    let walked = 0;
    for (let i = 1; i < chain.length; i++) {
      const [before, row] = [chain[i - 1]!, chain[i]!];
      if (row.came >= 0) walked += row.at - before.at;
      else {
        gates.push(walked);
        walked = 0;
        distances.push(multiplier * lightYears(nodes[before.node]!, nodes[row.node]!));
      }
    }
    if (label.came >= 0) walked += average;
    const timing = bestHolds({ gates, distances, tail: walked }, pass, start, limit);
    if (!timing || (best && timing.minutes >= best.minutes)) continue;
    // 过门段前面多等的，放在最后一次跳跃落地以后
    let jump = 0;
    let lastJump = 0;
    chain.forEach((row, i) => i && row.came < 0 && (lastJump = i));
    best = {
      minutes: timing.minutes,
      fatigue: timing.fatigue,
      // 等待取整到秒，往多里取，不会超过疲劳上限
      steps: chain.slice(1).map((row, i) => ({
        kind: row.came < 0 ? 'jump' : 'gate',
        to: nodes[row.node]!.id,
        hold:
          row.came < 0
            ? wholeSeconds(timing.holds[jump++]!)
            : i === lastJump
              ? wholeSeconds(timing.holds[distances.length]!)
              : 0,
      })),
    };
  }
  if (best) return { ...best, complete };
  return { failed: true, minFatigue: limit < Infinity ? leastFatigue() : undefined };

  /** 到达时疲劳最低能到多少：不管花多久，只看最后一跳多近、落地后还要过几道门 */
  function leastFatigue(): number | undefined {
    const goal = path[stages]!;
    // 从起点能到的星系
    const seen = new Set([path[0]!]);
    for (const node of seen) {
      for (const v of doors[node]!) seen.add(v);
      for (const v of reach[node]!.ids) seen.add(v);
    }
    if (path.some((node) => !seen.has(node))) return undefined;
    let least = Infinity;
    const { ids, far } = from[goal]!;
    ids.forEach((u, i) => {
      if (seen.has(u)) least = Math.min(least, afterJump(0, far[i]!).fatigue);
    });
    return least < Infinity ? least : undefined;
  }
}
