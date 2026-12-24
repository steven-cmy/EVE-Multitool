import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setBackendBase } from '@/core/backend';
import { gateAvoided, NOTHING_TO_AVOID } from '@/shared/route/routeAvoid';
import {
  campAvoid,
  campsAsOf,
  campDetour,
  campKinds,
  campsBehind,
  campsOnPath,
  campsPartialSince,
  campsWithin,
  latestPerGate,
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
  kills: 6,
  incidents: 3,
  victims: 3,
  attackers: 4,
  smartbombKills: 0,
  interdictorKills: 0,
  firstAt: 1000,
  lastAt: 2000,
  killIds: [9],
  ...over,
});

describe('堵门', () => {
  it('按立体炸弹的击杀数分种类，可以两种都是', () => {
    expect(campKinds(camp())).toEqual(['normal']);
    expect(campKinds(camp({ smartbombKills: undefined }))).toEqual(['normal']);
    expect(campKinds(camp({ smartbombKills: 1 }))).toEqual(['normal']);
    expect(campKinds(camp({ smartbombKills: 6 }))).toEqual(['smartbomb']);
    expect(campKinds(camp({ smartbombKills: 3 }))).toEqual(['smartbomb', 'normal']);
  });

  it('按最近一次击杀的时间筛选范围', () => {
    const camps = [camp(), camp({ gateId: 51, lastAt: 2000 - 7200 })];
    expect(campsWithin(camps, 2060, 1).map((row) => row.gateId)).toEqual([50]);
    expect(campsWithin(camps, 2060, 3).map((row) => row.gateId)).toEqual([50, 51]);
    expect(campsWithin(camps, 2000 + 3601, 1)).toEqual([]);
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

  it('同一道门的几次堵门合成一行，只留最近的', () => {
    const [a, b, c] = [camp(), camp({ gateId: 51 }), camp({ lastAt: 100 })];
    expect(latestPerGate([a, b, c])).toEqual([
      { camp: a, earlier: 1 },
      { camp: b, earlier: 0 },
    ]);
  });

  it('只避开选中的种类，两个方向都不走', () => {
    const camps = [camp(), camp({ systemId: 3, destinationId: 4, smartbombKills: 6 })];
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
    const chosen: CampSettings = { layer: false, range: 6, avoid: ['smartbomb'], avoidRange: 1 };
    saveCampSettings(chosen, { setItem: (_, v) => (saved = v) });
    expect(loadCampSettings({ getItem: () => saved })).toEqual(chosen);
    for (const bad of [null, 'null', '{', '{"avoid":"x","range":5}'])
      expect(loadCampSettings({ getItem: () => bad })).toEqual({
        layer: true,
        range: 1,
        avoid: [],
        avoidRange: null,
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
