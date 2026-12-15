import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/core/sde', async (original) => original<typeof import('@/core/sde')>());

const rigs = {
  release: 'test',
  generatedAt: 'x',
  rigs: [
    {
      typeID: 43920,
      groupID: 1816,
      name: { en: 'Rig', zh: '改装件' },
      materialPercent: -2,
      timePercent: 0,
      costPercent: 0,
      hiSec: 1,
      lowSec: 1.9,
      nullSec: 2.1,
      size: 2,
      calibration: 100,
    },
  ],
};

describe('制造改装件目录运行时只加载一个文件', () => {
  beforeEach(() => vi.resetModules());

  it('缺少 rigs.json 时报错提示运行 sde:index', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })),
    );
    const { loadManufacturingRigIndex } = await import('@/core/sde/rigs');
    await expect(loadManufacturingRigIndex()).rejects.toThrow(/sde:index/);
  });

  it('只请求 rigs.json，不逐个请求 typeDogma / types', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('sde/rigs.json')) {
        return { ok: true, status: 200, json: async () => rigs };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);
    const { loadManufacturingRigCatalog } = await import('../rigCatalog');
    const catalog = await loadManufacturingRigCatalog();
    expect(catalog.get(43920)).toMatchObject({
      groupID: 1816,
      materialPercent: -2,
      size: 2,
      calibration: 100,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toContain('sde/rigs.json');
  });
});
