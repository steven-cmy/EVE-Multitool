// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, effectScope, ref, shallowRef, type EffectScope } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { EsiRequestError } from '@/core/esi/authed';
import { NAVIGATION_KEY, startNavigation, type NavStep } from '../../domain/navigation';
import { useNavigation } from '../useNavigation';
import type { RoutePlanner } from '../useRoutePlan';

const esi = vi.hoisted(() => ({
  location: vi.fn(),
  ship: vi.fn(),
  online: vi.fn(),
  fatigue: vi.fn(),
}));
vi.mock('@/core/esi/location', () => ({
  getCharacterLocation: esi.location,
  dockIdOf: (place: { station_id?: number }) => place.station_id,
}));
vi.mock('@/core/esi/currentShip', () => ({ getCurrentShip: esi.ship }));
vi.mock('@/core/esi/presence', () => ({
  isCharacterOnline: esi.online,
  getCharacterFatigue: esi.fatigue,
}));

const NOW = Date.UTC(2026, 11, 24, 12);
const step = (from: number, to: number): NavStep => ({
  kind: 'gate',
  from,
  to,
  manual: 60,
  autopilot: 100,
  lightYears: 0,
  effective: 0,
  hold: 0,
});
const plan = {
  hasJump: ref(false),
  shipID: ref<number | null>(null),
  shipFailed: ref(false),
} as unknown as RoutePlanner;

let scope: EffectScope;
/** 接着上次存下来的导航 */
const open = () => {
  scope = effectScope();
  return scope.run(() =>
    useNavigation({
      plan,
      universe: shallowRef(),
      graph: shallowRef(),
      distance: shallowRef(),
      mode: computed(() => 'shortest' as const) as never,
      resume: true,
    }),
  )!;
};
const wait = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  localStorage.setItem(
    'sso-characters',
    JSON.stringify({
      version: 1,
      activeId: 7,
      characters: {
        7: {
          id: 7,
          name: 'A',
          scopes: [],
          refreshToken: 'r',
          refreshExpiresAt: NOW + 1e9,
          addedAt: 1,
        },
      },
    }),
  );
  const steps = [step(1, 2), step(2, 3)];
  const state = startNavigation({ steps, legs: [{ kind: 'gate', end: 2 }] }, 587, NOW);
  localStorage.setItem(
    NAVIGATION_KEY,
    JSON.stringify({ version: 1, character: 7, savedAt: NOW, state }),
  );
  setActivePinia(createPinia());
  esi.location.mockReset().mockResolvedValue({ solar_system_id: 1 });
  esi.ship.mockReset().mockResolvedValue({ ship_type_id: 587 });
  esi.online.mockReset().mockResolvedValue(true);
});
afterEach(() => {
  scope.stop();
  vi.useRealTimers();
  localStorage.clear();
});

describe('导航的位置读取', () => {
  it('5 秒读一次位置，到了就停；没有跳跃时不读疲劳', async () => {
    const nav = open();
    await wait(11);
    expect(esi.location).toHaveBeenCalledTimes(3);
    expect(esi.online).toHaveBeenCalledTimes(1);
    esi.location.mockResolvedValue({ solar_system_id: 3 });
    await wait(5);
    expect(nav.state.value?.arrivedAt).toBeDefined();
    const calls = esi.location.mock.calls.length;
    await wait(120);
    expect(esi.location).toHaveBeenCalledTimes(calls);
    expect(esi.fatigue).not.toHaveBeenCalled();
  });
  it('限速时按要求的时间等，之后自动恢复', async () => {
    esi.location.mockRejectedValueOnce(
      new EsiRequestError('rateLimited', '', { retryAfterSeconds: 45 }),
    );
    const nav = open();
    await wait(44);
    expect(nav.trouble.value).toBe('limited');
    expect(esi.location).toHaveBeenCalledTimes(1);
    await wait(2);
    expect(nav.trouble.value).toBeUndefined();
  });
  it('授权失效时停止，不再请求', async () => {
    esi.online.mockRejectedValue(new EsiRequestError('unauthorized', ''));
    const nav = open();
    await wait(300);
    expect(nav.trouble.value).toBe('auth');
    expect(esi.online).toHaveBeenCalledTimes(1);
  });
  it('离线时不读位置、不计时；15 分钟后停下，点继续再读', async () => {
    esi.online.mockResolvedValue(false);
    const nav = open();
    await wait(300);
    expect(esi.location).not.toHaveBeenCalled();
    expect(nav.outlook.value!.remaining).toBeCloseTo(120);
    await wait(700);
    expect(nav.suspended.value).toBe(true);
    const calls = esi.online.mock.calls.length;
    await wait(300);
    expect(esi.online).toHaveBeenCalledTimes(calls);
    esi.online.mockResolvedValue(true);
    nav.resume();
    await wait(1);
    expect(esi.location).toHaveBeenCalled();
  });
  it('换了船会提示；结束后清掉存下来的导航', async () => {
    esi.ship.mockResolvedValue({ ship_type_id: 670 });
    const nav = open();
    await wait(1);
    expect(nav.otherShip.value).toBe(670);
    nav.stop();
    expect(localStorage.getItem(NAVIGATION_KEY)).toBeNull();
    const calls = esi.location.mock.calls.length;
    await wait(60);
    expect(esi.location).toHaveBeenCalledTimes(calls);
  });
});
