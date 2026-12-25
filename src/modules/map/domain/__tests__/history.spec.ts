import { beforeEach, expect, it, vi } from 'vitest';
import { setBackendBase } from '@/core/backend';
import type { MapSystem } from '@/shared/route/types';
import { COLORINGS, NO_VALUE_COLOR } from '../coloring';
import { discDetail } from '../discText';
import { loadNpcDay, loadSovereigntyHistory, recordedSince } from '../history';

const respond = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));
const DAY = 86_400;
const system = (id: number) => ({ id }) as MapSystem;
const coloring = (id: string) => COLORINGS.find((c) => c.id === id)!;

beforeEach(() => setBackendBase('https://backend.test'));

it('近 24 小时的 NPC 被毁数：出错时不缓存，成功后五分钟内不重复取', async () => {
  await expect(loadNpcDay(respond({}, 503) as never)).rejects.toThrow('503');
  const fetchImpl = respond({ from: 10, to: 20, hours: 3, systems: [{ systemId: 1, kills: 7 }] });
  const day = await loadNpcDay(fetchImpl as never);
  await loadNpcDay(fetchImpl as never);
  expect(day).toEqual({ from: 10, hours: 3, systems: new Map([[1, 7]]) });
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it('不满 24 小时时，没有数的星系不写 0', () => {
  const values = new Map([[1, 7]]);
  const detail = (id: number, partial: boolean) =>
    discDetail(system(id), coloring('npcDay'), { sources: {}, values, partial }, 'en-US');
  expect([detail(1, true), detail(2, true), detail(2, false)]).toEqual(['7', undefined, '0']);
});

it('失去主权只看原来有联盟占领的；重新被占领后仍然算失去过', async () => {
  const now = Math.floor(Date.now() / 1000);
  const sovChanges = await loadSovereigntyHistory(
    respond({
      from: now - 20 * DAY,
      checkedAt: now,
      changes: [
        { systemId: 1, at: now - 100, toAllianceId: 5 },
        { systemId: 2, at: now - 100, toAllianceId: 5 },
        { systemId: 1, at: now - 3 * DAY, fromAllianceId: 4 },
      ],
    }) as never,
  );
  const color = (id: string, at: number) =>
    coloring(id).color(system(at), { sources: { sovChanges } });
  expect(color('sovChanges', 1)).toBe(color('sovChanges', 2));
  expect(color('sovLoss', 1)).not.toBe(color('sovChanges', 1));
  expect(color('sovLoss', 2)).toBe(NO_VALUE_COLOR);
  expect(color('sovChanges', 3)).toBe(NO_VALUE_COLOR);
});

it('记录满 90 天后不再提示从什么时候开始', () => {
  expect(recordedSince(1_000_000, 1_000_000 + 20 * DAY)).toBe(1_000_000);
  expect(recordedSince(1_000_000, 1_000_000 + 90 * DAY)).toBeUndefined();
});
