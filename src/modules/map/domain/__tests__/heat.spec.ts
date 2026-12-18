import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setBackendBase } from '@/core/backend';
import { loadKillHeat } from '../heat';
import { killScale, scaleColor, scaleLegend } from '../scale';

const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('killScale', () => {
  it('按数据分布分档，不写死上限', () => {
    const steps = killScale([0, ...Array.from({ length: 100 }, (_, i) => i + 1)]);
    expect(steps.map((s) => s.min)).toEqual([1, 51, 76, 91, 99]);
    expect(scaleColor(steps, 0, 'none')).toBe('none');
    expect(scaleColor(steps, 100, 'none')).toBe(steps[4]!.color);
    expect(scaleLegend(steps).map(([, text]) => text)).toEqual([
      '1–50',
      '51–75',
      '76–90',
      '91–98',
      '≥99',
    ]);
  });

  it('数值很少时合并重复的档，没有击杀时为空', () => {
    expect(killScale([1, 1, 1]).map((s) => s.min)).toEqual([1]);
    expect(killScale([])).toEqual([]);
  });
});

describe('loadKillHeat', () => {
  beforeEach(() => setBackendBase('https://backend.test'));

  it('读汇总，后端覆盖不到整个时间段时给出起点', async () => {
    const fetchImpl = vi.fn(async (url: RequestInfo | URL) =>
      String(url).includes('/heat')
        ? respond({
            generatedAt: 1_000_000,
            systems: [{ systemId: 30000142, kills: 5, npcKills: 1, podKills: 2, value: 10 }],
          })
        : respond({ coverageFrom: 999_000 }),
    );
    const heat = await loadKillHeat(24, fetchImpl as never);
    expect(heat.systems.get(30000142)).toEqual({ kills: 5, npcKills: 1, podKills: 2, value: 10 });
    expect(heat.partialSince).toBe(999_000);
    await loadKillHeat(24, fetchImpl as never);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('后端出错时抛错且不缓存', async () => {
    const fetchImpl = vi.fn(async () => respond({}, 503));
    await expect(loadKillHeat(168, fetchImpl as never)).rejects.toThrow('503');
    await expect(loadKillHeat(168, fetchImpl as never)).rejects.toThrow('503');
    expect(fetchImpl.mock.calls.length).toBeGreaterThanOrEqual(4);
  });

  it('没配置后端时直接失败', async () => {
    setBackendBase('');
    await expect(loadKillHeat(1)).rejects.toThrow('no backend');
  });
});
