/**
 * 导航（纯函数）：路线定下来以后，按角色所在的星系往前推，估算剩余时间。
 *
 * ESI 只给所在星系和停靠的地方，没有跃迁进度，也没有是不是在自动导航：
 * - 星系内的进度按进入这个星系的时间估算，进了下一个星系再校准；
 * - 手动还是自动导航，看每个星系实际用的时间更接近哪一种估算。
 */
import type { LegKind } from '@/shared/route/legKinds';
import { gateSeconds, type Flight, type TimedLeg } from '@/shared/route/gateTime';
import { afterJump } from '@/shared/route/jumpCost';
import { legKey, type RouteLeg } from '@/shared/route/mixedRoute';
import type { RouteDraft } from './editRoute';

const MINUTE = 60_000;

export interface NavStep {
  kind: LegKind;
  from: number;
  to: number;
  /** 在 from 里要花几秒：跃迁和通过时间；跳跃只有通过时间 */
  manual: number;
  /** 过门用自动导航时 */
  autopilot: number;
  /** 跳跃：光年，和乘上舰船疲劳倍率以后的 */
  lightYears: number;
  effective: number;
  /** 出发前（跳跃是冷却结束后）再多等几分钟 */
  hold: number;
}

/** 用户定的每一段：到第 end 个点为止 */
export interface NavLeg {
  kind: LegKind;
  end: number;
}
export interface NavRoute {
  steps: NavStep[];
  legs: NavLeg[];
}

/** 在一段路上实际用的时间，和两种估算 */
export interface NavSample {
  actual: number;
  manual: number;
  autopilot: number;
  /** 进出星系的时刻最多差几秒 */
  doubt: number;
}

/** 跳跃的计时，毫秒时间戳；esi：来自 ESI，否则是按跳跃时刻估算的 */
export interface NavTimer {
  cooldownUntil: number;
  fatigueUntil: number;
  jumpedAt: number;
  esi: boolean;
}

export type NavPace = 'manual' | 'autopilot';

export interface NavState extends NavRoute {
  /** 时间按哪艘船算 */
  ship: number;
  startedAt: number;
  /** 已经走完几步；等于 steps.length 就是到了 */
  at: number;
  /** 进入现在这个星系的时间；停靠时一直往后挪 */
  enteredAt: number;
  /** enteredAt 最多差几秒；开始时已经在星系里，或停靠过，就不知道 */
  doubt?: number;
  readAt?: number;
  docked: boolean;
  /** 不在路线上时，现在在哪个星系 */
  away?: number;
  samples: NavSample[];
  /** 判断不出来时为空 */
  pace?: NavPace;
  timer: NavTimer;
  arrivedAt?: number;
}

export interface NavReading {
  at: number;
  system: number;
  docked: boolean;
}

/** 从第 index 个点起的星系；0 是起点 */
export const nodeAt = (steps: readonly NavStep[], index: number): number =>
  index < steps.length ? steps[index]!.from : steps[steps.length - 1]!.to;
export const nodesOf = (steps: readonly NavStep[]): number[] =>
  steps.length ? [steps[0]!.from, ...steps.map((step) => step.to)] : [];

export interface StepOptions {
  flight: Flight;
  /** 通过时间，秒 */
  pass: number;
  /** 自动导航每道门多花几秒 */
  crawl: number;
  multiplier: number;
}

/** 算好的路线拆成一步一步；timed 和 legs 一一对应 */
export function navRoute(
  legs: readonly RouteLeg[],
  timed: readonly TimedLeg[],
  { flight, pass, crawl, multiplier }: StepOptions,
): NavRoute {
  const steps: NavStep[] = [];
  const ends = legs.map((leg, index): NavLeg => {
    const time = timed[index]!;
    leg.systems.slice(1).forEach((to, i) => {
      const base = { kind: leg.kind, from: leg.systems[i]!, to };
      if (time.kind === 'jump') {
        const lightYears = time.lightYears[i]!;
        steps.push({
          ...base,
          manual: pass,
          autopilot: pass,
          lightYears,
          effective: lightYears * multiplier,
          hold: time.holds?.[i] ?? 0,
        });
        return;
      }
      const warp = [time.warps[i]!];
      steps.push({
        ...base,
        manual: gateSeconds(flight, 1, warp, pass),
        autopilot: gateSeconds(flight, 1, warp, pass + crawl),
        lightYears: 0,
        effective: 0,
        hold: i ? 0 : (time.hold ?? 0),
      });
    });
    return { kind: leg.kind, end: steps.length };
  });
  return { steps, legs: ends };
}

export const startNavigation = (
  route: NavRoute,
  ship: number,
  now: number,
  timer: NavTimer = { cooldownUntil: 0, fatigueUntil: 0, jumpedAt: 0, esi: false },
): NavState => ({
  ...route,
  ship,
  startedAt: now,
  at: 0,
  enteredAt: now,
  docked: false,
  samples: [],
  timer,
});

/** 两次位置隔得比这久（页面在后台、断网），进入星系的时刻就不准 */
const MAX_DOUBT = 60;
const KEPT_SAMPLES = 6;

/** 路线上离现在最近的这个星系：先往前找，再往回找 */
function placeOnRoute({ steps, at }: NavState, system: number): number | undefined {
  const nodes = nodesOf(steps);
  const ahead = nodes.indexOf(system, at);
  if (ahead >= 0) return ahead;
  const behind = nodes.lastIndexOf(system, at);
  return behind >= 0 ? behind : undefined;
}

/** 收到一次位置 */
export function observe(state: NavState, reading: NavReading): NavState {
  if (state.arrivedAt || (state.readAt && reading.at <= state.readAt)) return state;
  const next: NavState = { ...state, readAt: reading.at, docked: reading.docked, away: undefined };
  const place = placeOnRoute(state, reading.system);
  if (place === undefined) return { ...next, away: reading.system, doubt: undefined };

  if (place === state.at && state.away === undefined) {
    // 停靠时不计时；出站后从头估算这个星系
    return reading.docked || state.docked
      ? { ...next, enteredAt: reading.at, doubt: undefined }
      : next;
  }
  // 在上一次和这一次之间进来的，取中间
  const gap = state.readAt ? (reading.at - state.readAt) / 1000 : Number.POSITIVE_INFINITY;
  const known = Number.isFinite(gap) && gap <= 2 * MAX_DOUBT;
  const enteredAt = known ? reading.at - (gap * 1000) / 2 : reading.at;
  const doubt = known && !reading.docked ? gap / 2 : undefined;
  const passed = state.steps.slice(state.at, place);
  const moved: NavState = { ...next, at: place, enteredAt, doubt };

  if (doubt !== undefined && state.doubt !== undefined && state.away === undefined) {
    if (passed.length && passed.every((step) => step.kind === 'gate' && !step.hold)) {
      const sum = (key: 'manual' | 'autopilot') =>
        passed.reduce((total, step) => total + step[key], 0);
      const sample: NavSample = {
        actual: (enteredAt - state.enteredAt) / 1000,
        manual: sum('manual'),
        autopilot: sum('autopilot'),
        doubt: state.doubt + doubt,
      };
      // 比自动导航还慢很多：中途停下来了，说明不了快慢
      if (sample.actual <= sample.autopilot * 1.5 + 60)
        moved.samples = [...state.samples, sample].slice(-KEPT_SAMPLES);
    }
  }
  moved.pace = paceOf(moved.samples, state.pace);
  // 跳了：计时从落地开始，等 ESI 更新后再换成它的。第一次收到位置时，前面的不是现在跳的
  for (const step of state.readAt ? passed : []) {
    if (step.kind !== 'jump' || state.timer.jumpedAt >= enteredAt) continue;
    const before = Math.max(0, moved.timer.fatigueUntil - enteredAt) / MINUTE;
    const after = afterJump(before, step.effective);
    moved.timer = {
      cooldownUntil: enteredAt + after.cooldown * MINUTE,
      fatigueUntil: enteredAt + after.fatigue * MINUTE,
      // 不知道准确时刻时记最早可能的，ESI 的数据才不会被当成旧的
      jumpedAt: known ? enteredAt : state.readAt!,
      esi: false,
    };
  }
  if (place === state.steps.length) moved.arrivedAt = enteredAt;
  return moved;
}

/** 最近两段路更接近哪一种；差得不够大、时刻又不准时，沿用原来的判断 */
export function paceOf(samples: readonly NavSample[], before?: NavPace): NavPace | undefined {
  const recent = samples.slice(-2);
  const sum = (key: keyof NavSample) => recent.reduce((total, row) => total + row[key], 0);
  const gap = sum('autopilot') - sum('manual');
  if (!recent.length || gap < 15 * recent.length || sum('doubt') > gap * 0.4) return before;
  const part = (sum('actual') - sum('manual')) / gap;
  if (part >= 0.7) return 'autopilot';
  return part <= 0.4 ? 'manual' : before;
}

/** 实际比估算慢多少倍；样本少时接近 1 */
export function paceFactor({
  samples,
  pace = 'manual',
}: Pick<NavState, 'samples' | 'pace'>): number {
  // 换了飞法以后，之前的不算
  const same = samples.filter((row) => paceOf([row], pace) === pace);
  const PRIOR = 120;
  const actual = same.reduce((sum, row) => sum + row.actual, PRIOR);
  const expected = same.reduce((sum, row) => sum + row[pace], PRIOR);
  return Math.min(2, Math.max(0.7, actual / expected));
}

export interface NavOutlook {
  step?: NavStep;
  /** wait：等冷却或多等的时间；go：跃迁去星门；ready：可以跳了 */
  phase: 'go' | 'wait' | 'ready';
  /** 这一步还要几秒 */
  left: number;
  /** 比估算多用了几秒 */
  over: number;
  /** 等待里，冷却结束后为了消退疲劳多等的部分 */
  resting: boolean;
  /** 全程还要几秒 */
  remaining: number;
  /** 现在的冷却和疲劳，秒 */
  cooldown: number;
  fatigue: number;
}

/** 现在的倒计时和剩余时间。超时以后剩余时间不再减少，到达时间一秒一秒往后推 */
export function outlook(state: NavState, now: number): NavOutlook {
  const { steps, at, timer } = state;
  const factor = paceFactor(state);
  const flying = (step: NavStep) =>
    step[state.pace ?? 'manual'] * (step.kind === 'gate' ? factor : 1);
  const step = steps[at];
  const cooldown = Math.max(0, timer.cooldownUntil - now) / 1000;
  const fatigue = Math.max(0, timer.fatigueUntil - now) / 1000;
  const base = { step, cooldown, fatigue };
  if (!step || state.arrivedAt)
    return {
      ...base,
      step: undefined,
      phase: 'go',
      left: 0,
      over: 0,
      resting: false,
      remaining: 0,
    };

  const entered = state.docked || state.away !== undefined ? now : state.enteredAt;
  let left: number;
  let over = 0;
  let phase: NavOutlook['phase'] = 'go';
  let resting = false;
  if (step.kind === 'jump') {
    const free = Math.max(state.enteredAt, timer.cooldownUntil) + step.hold * MINUTE;
    const wait = Math.max(0, free - now, timer.cooldownUntil - now) / 1000;
    phase = wait > 0 ? 'wait' : 'ready';
    resting = wait > 0 && cooldown <= 0;
    left = wait + flying(step);
  } else {
    const holdLeft = Math.max(0, state.enteredAt + step.hold * MINUTE - now) / 1000;
    if (holdLeft > 0) {
      [phase, resting] = ['wait', true];
      left = holdLeft + flying(step);
    } else {
      const spent = (now - entered) / 1000 - (entered === now ? 0 : step.hold * 60);
      left = Math.max(0, flying(step) - spent);
      over = Math.max(0, spent - flying(step));
    }
  }

  // 后面每一步照样推演冷却和疲劳，分钟
  let clock = left / 60;
  let cool = cooldown / 60;
  let tired = fatigue / 60;
  const spend = (minutes: number) => {
    cool = Math.max(0, cool - minutes);
    tired = Math.max(0, tired - minutes);
  };
  spend(clock);
  if (step.kind === 'jump') ({ cooldown: cool, fatigue: tired } = afterJump(tired, step.effective));
  for (const row of steps.slice(at + 1)) {
    const wait = row.kind === 'jump' ? cool + row.hold : row.hold;
    const minutes = wait + flying(row) / 60;
    clock += minutes;
    spend(minutes);
    if (row.kind === 'jump') ({ cooldown: cool, fatigue: tired } = afterJump(tired, row.effective));
  }
  return { ...base, phase, left, over, resting, remaining: clock * 60 };
}

/** ESI 的疲劳接口；三个时间都可能没有 */
export interface FatigueReading {
  jump_fatigue_expire_date?: string;
  last_jump_date?: string;
  last_update_date?: string;
}

/**
 * ESI 的疲劳换成计时。它最多落后 5 分钟：比已知的那次跳跃更早时不用，返回 undefined。
 * 冷却什么时候结束，规范写得不清楚：last_jump_date 晚于 last_update_date 时它就是结束时间；
 * 否则按疲劳推算，跳之前疲劳不到 10 分钟时正好，超过时偏大，所以手上有同一次跳跃的估算就用估算。
 */
export function timerFromEsi(reading: FatigueReading, known: NavTimer): NavTimer | undefined {
  const time = (text?: string) => (text ? Date.parse(text) || 0 : 0);
  const activation = time(reading.last_jump_date);
  const updated = time(reading.last_update_date);
  const jumpedAt = updated && activation > updated ? updated : Math.max(activation, updated);
  if (!jumpedAt || jumpedAt < known.jumpedAt - MINUTE) return undefined;
  const fatigueUntil = time(reading.jump_fatigue_expire_date);
  const exact = !!updated && activation > updated;
  const same = known.jumpedAt > 0 && Math.abs(known.jumpedAt - jumpedAt) <= MINUTE;
  const guess = jumpedAt + Math.min(30 * MINUTE, Math.max(0, fatigueUntil - jumpedAt) / 10);
  return {
    cooldownUntil: exact ? activation : same ? known.cooldownUntil : guess,
    fatigueUntil,
    jumpedAt,
    esi: true,
  };
}

/** 要回到原路线：离 from 最近的、还没走过的那个点；一样近时取更靠后的 */
export function nearestAhead(
  state: Pick<NavState, 'steps' | 'at'>,
  from: number,
  neighbours: (id: number) => readonly number[],
): number | undefined {
  const last = new Map(nodesOf(state.steps).map((id, index) => [id, index]));
  let ring = [from];
  const seen = new Set(ring);
  while (ring.length) {
    const hits = ring.map((id) => last.get(id) ?? -1).filter((index) => index >= state.at);
    if (hits.length) return Math.max(...hits);
    ring = ring.flatMap((id) => neighbours(id).filter((to) => !seen.has(to) && seen.add(to)));
  }
  return undefined;
}

/** 剩下的路从 here 重新规划；后面各段途经的星系照旧。here 还在路线上时，这一段剩下的也照旧 */
export function restDraft(state: NavState, here: number): RouteDraft {
  const nodes = nodesOf(state.steps);
  const rest = state.legs.filter((leg) => leg.end > state.at);
  const picks = new Map<string, readonly number[]>();
  rest.forEach((leg, index) => {
    const start = index ? rest[index - 1]!.end : state.at;
    if (nodes[start] !== here && !index) return;
    if (leg.end - start > 1)
      picks.set(legKey(nodes[start]!, nodes[leg.end]!), nodes.slice(start + 1, leg.end));
  });
  return {
    stops: [here, ...rest.map((leg) => nodes[leg.end]!)],
    kinds: rest.map((leg) => leg.kind),
    picks,
  };
}

/** 换成新算的路线，从现在的位置重新开始；识别结果和计时留着 */
export const replaceRoute = (
  state: NavState,
  route: NavRoute,
  ship: number,
  now: number,
): NavState => ({
  ...state,
  ...route,
  ship,
  at: 0,
  away: undefined,
  enteredAt: now,
  doubt: undefined,
  // 换了船，之前的快慢不能用
  samples: ship === state.ship ? state.samples : [],
});

/** 先走 detour 回到原路线的第 index 个点，再按原路线走 */
export const rejoin = (
  state: NavState,
  detour: readonly NavStep[],
  index: number,
  now: number,
): NavState =>
  replaceRoute(
    state,
    {
      steps: [...detour, ...state.steps.slice(index)],
      legs: [
        { kind: 'gate', end: detour.length },
        ...state.legs
          .filter((leg) => leg.end > index)
          .map((leg) => ({ ...leg, end: leg.end - index + detour.length })),
      ],
    },
    state.ship,
    now,
  );

// ---- 刷新页面后接着导航 ----

const KEY = 'map.navigation';
/** 这么久没有更新的导航不再恢复 */
const MAX_AGE = 12 * 60 * MINUTE;

export interface SavedNavigation {
  version: 1;
  character: number;
  savedAt: number;
  state: NavState;
}

export function loadNavigation(
  now: number,
  storage: Pick<Storage, 'getItem'> = localStorage,
): SavedNavigation | undefined {
  try {
    const saved = JSON.parse(storage.getItem(KEY) ?? 'null') as SavedNavigation | null;
    const steps = saved?.state?.steps;
    if (saved?.version !== 1 || !(saved.character > 0) || !Array.isArray(steps) || !steps.length)
      return undefined;
    if (now - saved.savedAt > MAX_AGE || saved.state.arrivedAt) return undefined;
    return saved;
  } catch {
    return undefined;
  }
}
export function saveNavigation(
  saved: SavedNavigation | undefined,
  storage: Pick<Storage, 'setItem' | 'removeItem'> = localStorage,
): void {
  try {
    if (saved) storage.setItem(KEY, JSON.stringify(saved));
    else storage.removeItem(KEY);
  } catch {
    // 存储已满或被禁用：不能恢复，不影响正在进行的导航
  }
}
export const NAVIGATION_KEY = KEY;
