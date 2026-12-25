import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setBackendBase } from '@/core/backend';
import { gateAvoided, NOTHING_TO_AVOID } from '@/shared/route/routeAvoid';
import {
  campAvoid,
  campsAsOf,
  campDetour,
  campsBehind,
  campsOnPath,
  campsPartialSince,
  campsWithin,
  loadCampSettings,
  loadGateCamps,
  sameGates,
  saveCampSettings,
  type CampSettings,
  type GateCamp,
} from '../camps';

const camp = (over: Partial<GateCamp> = {}): GateCamp => ({
  systemId: 1,
  gateId: 50,
  destinationId: 2,
  kinds: ['normal'],
  heat: 'high',
  kills: 6,
  attackers: 4,
  ships: [{ groupId: 27, pilots: 3 }],
  regulars: false,
  often: false,
  anchoredBubble: false,
  bubbleShips: false,
  lastAt: 2000,
  killIds: [9],
  ...over,
});

describe('堵门', () => {
  it('按最近一次击杀的时间和热度筛选', () => {
    const camps = [camp(), camp({ gateId: 51, lastAt: 2000 - 7200, heat: 'low' })];
    const ids = (...args: [number, 1 | 3, ('medium' | 'low')?]) =>
      campsWithin(camps, ...args).map((row) => row.gateId);
    expect(ids(2060, 1)).toEqual([50]);
    expect(ids(2060, 3)).toEqual([50, 51]);
    expect(ids(2060, 3, 'low')).toEqual([50, 51]);
    expect(ids(2060, 3, 'medium')).toEqual([50]);
    expect(ids(2000 + 3601, 1)).toEqual([]);
  });

  it('数据落后或覆盖不到所选范围时要能看出来', () => {
    const now = 1_000_000;
    const data = {
      generatedAt: now,
      windowSeconds: 86_400,
      coveredFrom: now - 4 * 3600,
      caughtUpAt: now - 10,
      camps: [],
    };
    expect(campsBehind(data, now + 60)).toBe(false);
    expect(campsBehind({ ...data, caughtUpAt: now - 1000 }, now)).toBe(true);
    expect(campsAsOf({ ...data, caughtUpAt: 0 })).toBeUndefined();
    expect(campsBehind({ ...data, caughtUpAt: 0 }, now)).toBe(true);
    expect(campsPartialSince(data, now, 3)).toBeUndefined();
    expect(campsPartialSince(data, now, 6)).toBe(now - 4 * 3600);
    const full = { ...data, coveredFrom: now - 86_400 };
    expect(campsPartialSince(full, now, 24)).toBeUndefined();
    expect(campsPartialSince(full, now + 600, 24)).toBeUndefined();
  });

  it('只避开选中的种类，两个方向都不走', () => {
    const camps = [camp(), camp({ systemId: 3, destinationId: 4, kinds: ['smartbomb', 'normal'] })];
    expect(campAvoid(camps, new Set())).toBe(NOTHING_TO_AVOID);
    const bombs = campAvoid(camps, new Set(['smartbomb']));
    expect(gateAvoided(bombs, 4, 3)).toBe(true);
    expect(gateAvoided(bombs, 3, 4)).toBe(true);
    expect(gateAvoided(bombs, 1, 2)).toBe(false);
    expect(sameGates(bombs, campAvoid([...camps], new Set(['smartbomb'])))).toBe(true);
    expect(sameGates(bombs, campAvoid(camps, new Set(['normal'])))).toBe(false);
  });

  it('找出路线经过的堵门，从哪边过都算；只路过那个星系不算', () => {
    const camps = [camp()];
    expect(campsOnPath(camps, [7, 2, 1])).toEqual(camps);
    expect(campsOnPath(camps, [7, 1, 2])).toEqual(camps);
    expect(campsOnPath(camps, [7, 1, 8])).toEqual([]);
  });

  it('算出绕路多几跳，和是不是因此走不通', () => {
    expect(campDetour([{ systems: [1, 5, 6, 2], plain: [1, 2] }])).toEqual({
      extra: 2,
      blocked: false,
    });
    expect(campDetour([{ systems: [], plain: [1, 2] }])).toEqual({ extra: 0, blocked: true });
    expect(campDetour([{ systems: [] }])).toEqual({ extra: 0, blocked: false });
  });

  it('选择存在本机，坏数据用默认值', () => {
    let saved = '';
    const chosen: CampSettings = {
      layer: false,
      range: 6,
      heat: 'medium',
      avoid: ['smartbomb', 'fleet'],
      avoidRange: 1,
      avoidHeat: 'low',
    };
    saveCampSettings(chosen, { setItem: (_, v) => (saved = v) });
    expect(loadCampSettings({ getItem: () => saved })).toEqual(chosen);
    for (const bad of [null, 'null', '{', '{"avoid":"x","range":5,"heat":"hot"}'])
      expect(loadCampSettings({ getItem: () => bad })).toEqual({
        layer: true,
        range: 1,
        heat: 'faint',
        avoid: [],
        avoidRange: null,
        avoidHeat: 'medium',
      });
  });
});

describe('loadGateCamps', () => {
  beforeEach(() => setBackendBase('https://backend.test'));

  it('后端出错或没有后端时抛错', async () => {
    const down = vi.fn(async () => new Response('{}', { status: 503 }));
    await expect(loadGateCamps(down as never)).rejects.toThrow('503');
    setBackendBase('');
    await expect(loadGateCamps(down as never)).rejects.toThrow('no backend');
    expect(down).toHaveBeenCalledTimes(1);
  });
});
