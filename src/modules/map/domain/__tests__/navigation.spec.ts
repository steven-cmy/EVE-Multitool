import { describe, expect, it } from 'vitest';
import {
  loadNavigation,
  navRoute,
  nearestAhead,
  observe,
  outlook,
  rejoin,
  restDraft,
  saveNavigation,
  startNavigation,
  timerFromEsi,
  type NavRoute,
  type NavState,
  type NavStep,
} from '../navigation';

const T = Date.UTC(2026, 11, 24, 12);
const S = 1000;
const gate = (from: number, to: number, manual = 60, autopilot = 100): NavStep => ({
  kind: 'gate',
  from,
  to,
  manual,
  autopilot,
  lightYears: 0,
  effective: 0,
  hold: 0,
});
const jump = (from: number, to: number, effective: number, hold = 0): NavStep => ({
  ...gate(from, to, 5, 5),
  kind: 'jump',
  lightYears: effective,
  effective,
  hold,
});
/** 1 → 2 → … → n，都过门 */
const chain = (n: number): NavRoute => ({
  steps: Array.from({ length: n - 1 }, (_, i) => gate(i + 1, i + 2)),
  legs: [{ kind: 'gate', end: n - 1 }],
});

/** 每 5 秒读一次位置；stays[i] 是在第 i 个星系待几秒 */
function fly(state: NavState, systems: number[], stays: number[], from = T) {
  let clock = from;
  systems.forEach((system, index) => {
    const leave = clock + stays[index]! * S;
    for (; clock < leave; clock += 5 * S)
      state = observe(state, { at: clock, system, docked: false });
  });
  return { state, clock };
}

describe('导航：过门', () => {
  it('进了下一个星系就往前推，剩余时间按两种估算走', () => {
    const start = startNavigation(chain(4), 1, T);
    expect(outlook(start, T)).toMatchObject({ left: 60, remaining: 180, phase: 'go' });
    const { state } = fly(start, [1, 2], [60, 5]);
    expect(state.at).toBe(1);
    expect(outlook(state, state.enteredAt + 20 * S).left).toBeCloseTo(40);
  });
  it('超过估算以后剩余时间停住，到达时间往后推，不跳', () => {
    const { state } = fly(startNavigation(chain(4), 1, T), [1], [5]);
    const [a, b] = [outlook(state, T + 100 * S), outlook(state, T + 130 * S)];
    expect([a.left, a.over, a.remaining]).toEqual([0, 40, 120]);
    expect([b.left, b.over, b.remaining]).toEqual([0, 70, 120]);
  });
  it('一两个星系后认出自动导航，途中改成手动也跟着改', () => {
    const start = startNavigation(chain(12), 1, T);
    const auto = fly(start, [1, 2, 3, 4], [30, 100, 100, 5]);
    expect(auto.state.pace).toBe('autopilot');
    const manual = fly(auto.state, [4, 5, 6, 7], [55, 60, 60, 5], auto.clock);
    expect(manual.state.pace).toBe('manual');
    expect(outlook(manual.state, manual.clock).remaining).toBeLessThan(330);
  });
  it('第一个星系从哪里出发不知道，不用来判断', () => {
    const { state } = fly(startNavigation(chain(4), 1, T), [1, 2], [100, 5]);
    expect(state.samples).toEqual([]);
    expect(state.pace).toBeUndefined();
  });
  it('两种估算差得太少时不下结论，只按实际快慢修正', () => {
    const steps = chain(6).steps.map((step) => ({ ...step, autopilot: 65 }));
    const start = startNavigation({ ...chain(6), steps }, 1, T);
    const { state, clock } = fly(start, [1, 2, 3, 4], [30, 80, 80, 5]);
    expect(state.pace).toBeUndefined();
    expect(state.samples).toHaveLength(2);
    expect(outlook(state, clock).remaining).toBeGreaterThan(120);
  });
  it('停很久、停靠过、位置断过的星系都不算进去', () => {
    const start = startNavigation(chain(6), 1, T);
    expect(fly(start, [1, 2, 3], [30, 900, 5]).state.samples).toEqual([]);

    let { state, clock } = fly(start, [1, 2], [30, 20]);
    state = observe(state, { at: clock, system: 2, docked: true });
    expect(outlook(state, clock + 300 * S).left).toBe(60);
    state = observe(state, { at: clock + 300 * S, system: 2, docked: true });
    state = observe(state, { at: (clock += 305 * S), system: 2, docked: false });
    expect(outlook(state, clock).left).toBe(60);
    expect(observe(state, { at: clock + 5 * S, system: 3, docked: false }).samples).toEqual([]);

    const gap = fly(start, [1, 2], [30, 20]);
    const later = observe(gap.state, { at: gap.clock + 600 * S, system: 4, docked: false });
    expect([later.at, later.samples.length, later.doubt]).toEqual([3, 0, undefined]);
  });
  it('开始时已经在路上，从那里接着走；到终点就结束', () => {
    const middle = observe(startNavigation(chain(4), 1, T), { at: T, system: 3, docked: false });
    expect(middle.at).toBe(2);
    const done = observe(middle, { at: T + 5 * S, system: 4, docked: true });
    expect(done.arrivedAt).toBeDefined();
    expect(outlook(done, T + 99 * S).remaining).toBe(0);
  });
});

describe('导航：跳跃', () => {
  const route: NavRoute = {
    steps: [jump(1, 2, 5), jump(2, 3, 5), gate(3, 4)],
    legs: [
      { kind: 'jump', end: 2 },
      { kind: 'gate', end: 3 },
    ],
  };
  it('跳完按落地时刻算冷却和疲劳，剩余时间含后面要等的', () => {
    const start = startNavigation(route, 1, T);
    const plan = outlook(start, T);
    // 第一跳后疲劳 60 分、冷却 6 分
    expect(plan.phase).toBe('ready');
    expect(plan.remaining).toBeCloseTo(5 + 360 + 5 + 60);
    const { state } = fly(start, [1, 2], [10, 5]);
    const landed = outlook(state, state.enteredAt);
    expect(landed).toMatchObject({ phase: 'wait', cooldown: 360, fatigue: 3600 });
    expect(landed.remaining).toBeCloseTo(360 + 5 + 60);
    expect(outlook(state, state.enteredAt + 400 * S)).toMatchObject({ phase: 'ready', left: 5 });
  });
  it('开始时就在中途，前面的跳跃不算刚跳的', () => {
    const state = observe(startNavigation(route, 1, T), { at: T, system: 2, docked: false });
    expect(state.timer.cooldownUntil).toBe(0);
  });
  it('冷却结束后还要多等时，写明是为了消退疲劳', () => {
    const steps = [jump(1, 2, 5), jump(2, 3, 5, 10)];
    const start = startNavigation({ steps, legs: [{ kind: 'jump', end: 2 }] }, 1, T);
    const { state } = fly(start, [1, 2], [10, 5]);
    const at = state.enteredAt + 420 * S;
    expect(outlook(state, at)).toMatchObject({ phase: 'wait', resting: true, cooldown: 0 });
    expect(outlook(state, at).left).toBeCloseTo(9 * 60 + 5);
  });
});

describe('ESI 的疲劳', () => {
  const none = { cooldownUntil: 0, fatigueUntil: 0, jumpedAt: 0, esi: false };
  const iso = (ms: number) => new Date(ms).toISOString();
  it('写明结束时间的直接用；没写明的按疲劳推算', () => {
    const fatigue = iso(T + 3600 * S);
    expect(
      timerFromEsi(
        {
          jump_fatigue_expire_date: fatigue,
          last_jump_date: iso(T + 360 * S),
          last_update_date: iso(T),
        },
        none,
      ),
    ).toMatchObject({ cooldownUntil: T + 360 * S, jumpedAt: T, esi: true });
    expect(
      timerFromEsi(
        { jump_fatigue_expire_date: fatigue, last_jump_date: iso(T), last_update_date: iso(T) },
        none,
      ),
    ).toMatchObject({ cooldownUntil: T + 360 * S, fatigueUntil: T + 3600 * S });
  });
  it('比已知的跳跃更早的是旧数据，不用', () => {
    expect(
      timerFromEsi({ last_jump_date: iso(T) }, { ...none, jumpedAt: T + 300 * S }),
    ).toBeUndefined();
    expect(timerFromEsi({}, none)).toBeUndefined();
  });
});

describe('走偏以后', () => {
  const near: Record<number, number[]> = { 9: [8], 8: [9, 3], 3: [8, 2, 4], 2: [1, 3], 4: [3, 5] };
  const off = () => {
    const { state, clock } = fly(startNavigation(chain(5), 1, T), [1, 2], [30, 20]);
    return observe(state, { at: clock, system: 9, docked: false });
  };
  it('不在路线上时记下现在的星系，回来后接着走', () => {
    const away = off();
    expect(away).toMatchObject({ away: 9, at: 1 });
    const back = observe(away, { at: away.readAt! + 5 * S, system: 3, docked: false });
    expect([back.at, back.away, back.samples.length]).toEqual([2, undefined, 0]);
  });
  it('回到原路线：走到最近的、还没走过的点', () => {
    const away = off();
    const target = nearestAhead(away, 9, (id) => near[id] ?? [])!;
    expect(target).toBe(2);
    const state = rejoin(away, [gate(9, 8), gate(8, 3)], target, T);
    expect(state.steps.map((step) => step.to)).toEqual([8, 3, 4, 5]);
    expect(state.legs).toEqual([
      { kind: 'gate', end: 2 },
      { kind: 'gate', end: 4 },
    ]);
  });
  it('重新规划：保留后面的途经点和走过的星系', () => {
    const state: NavState = {
      ...startNavigation(chain(5), 1, T),
      at: 1,
      legs: [
        { kind: 'gate', end: 2 },
        { kind: 'gate', end: 4 },
      ],
    };
    expect(restDraft(state, 9)).toEqual({
      stops: [9, 3, 5],
      kinds: ['gate', 'gate'],
      picks: new Map([['3>5', [4]]]),
    });
  });
});

it('计划拆成一步一步，每步的时间加起来和计划一样', () => {
  const flight = { align: 10, warp: 3, speed: 200 };
  const { steps, legs } = navRoute(
    [
      { kind: 'gate', from: 1, to: 3, systems: [1, 2, 3] },
      { kind: 'jump', from: 3, to: 4, systems: [3, 4] },
    ],
    [
      { kind: 'gate', gates: 2, warps: [20, 30], hold: 2 },
      { kind: 'jump', lightYears: [4], holds: [3] },
    ],
    { flight, pass: 5, crawl: 40, multiplier: 0.5 },
  );
  expect(steps.map((step) => step.hold)).toEqual([2, 0, 3]);
  expect(steps[1]!.autopilot - steps[1]!.manual).toBeCloseTo(40);
  expect(steps[2]).toMatchObject({ manual: 5, lightYears: 4, effective: 2 });
  expect(legs.map((leg) => leg.end)).toEqual([2, 3]);
});

it('刷新页面后能接着导航；太久以前的、坏的、已经到了的不恢复', () => {
  const box = new Map<string, string>();
  const storage = {
    getItem: (key: string) => box.get(key) ?? null,
    setItem: (key: string, value: string) => void box.set(key, value),
    removeItem: (key: string) => void box.delete(key),
  };
  const state = startNavigation(chain(3), 1, T);
  saveNavigation({ version: 1, character: 7, savedAt: T, state }, storage);
  expect(loadNavigation(T + S, storage)?.state.steps).toEqual(state.steps);
  expect(loadNavigation(T + 13 * 3600 * S, storage)).toBeUndefined();
  saveNavigation(
    { version: 1, character: 7, savedAt: T, state: { ...state, arrivedAt: T } },
    storage,
  );
  expect(loadNavigation(T, storage)).toBeUndefined();
  box.set('map.navigation', '{');
  expect(loadNavigation(T, storage)).toBeUndefined();
});
