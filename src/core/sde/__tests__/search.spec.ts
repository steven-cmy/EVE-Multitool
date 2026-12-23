import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SdeSearchRow } from '../types';

const TYPES: SdeSearchRow[] = [
  [34, 'Tritanium', '三钛合金', 18, 1857],
  [35, 'Tritanium Bar', '三钛合金棒', 18, 0],
  [587, 'Rifter', '裂谷级', 25, 64, { de: 'Rifter', ja: 'リフター', ru: 'Рифтер' }],
  [1230, 'Veldspar', '凡晶石', 462, 516],
];

const stubIndex = (ok = true) => {
  const fetchMock = vi.fn(async () => ({
    ok,
    status: ok ? 200 : 404,
    json: async () => ({ release: 'test-release', generatedAt: '2026-11-28T00:00:00.000Z', types: TYPES }),
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

vi.mock('../queries', () => ({
  getType: async (id: number) => {
    if (id === 777) return { typeID: 777, groupID: 1, name: { en: 'Hidden' }, published: false };
    if (id === 503) throw new Error('offline');
    return undefined;
  },
}));

const load = async () => await import('../search');

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
  stubIndex();
});

describe('searchTypes', () => {
  it('中文片段能找到对应物品', async () => {
    const { searchTypes } = await load();
    const rows = await searchTypes('三钛');
    expect(rows.map((row) => row[0])).toEqual([34, 35]);
  });

  it('英文片段匹配，且名称更短的排在前面', async () => {
    const { searchTypes } = await load();
    const rows = await searchTypes('trit');
    expect(rows[0]?.[0]).toBe(34);
    expect(rows[1]?.[0]).toBe(35);
  });

  it('SDE 其他官方语言名称也能命中', async () => {
    const { searchTypes, findTypeByExactName } = await load();
    expect((await searchTypes('リフ'))[0]?.[0]).toBe(587);
    expect(await findTypeByExactName('Рифтер')).toBe(587);
  });

  it('纯数字时 typeID 完全相等的那条排第一', async () => {
    const { searchTypes } = await load();
    const rows = await searchTypes('587');
    expect(rows[0]?.[0]).toBe(587);
  });

  it('忽略大小写与首尾空白（含全角空格）', async () => {
    const { searchTypes } = await load();
    const upper = await searchTypes('  RIFTER  ');
    const fullWidth = await searchTypes('\u3000587\u3000');
    expect(upper[0]?.[0]).toBe(587);
    expect(fullWidth[0]?.[0]).toBe(587);
  });

  it('空查询返回空数组，且不请求索引', async () => {
    const fetchMock = stubIndex();
    const { searchTypes } = await load();
    expect(await searchTypes('')).toEqual([]);
    expect(await searchTypes('   ')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('限制返回条数', async () => {
    const { searchTypes } = await load();
    const rows = await searchTypes('三钛', 1);
    expect(rows).toHaveLength(1);
  });

  it('默认不搜未发布的物品，也不下载它们的索引；打开后才下载', async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => ({
        types: url.includes('unpublished') ? [[900, 'Tritanium Test', '', 1, 0, {}]] : TYPES,
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const { searchTypes } = await load();
    expect((await searchTypes('trit')).map((row) => row[0])).toEqual([34, 35]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const rows = await searchTypes('trit', 50, { unpublished: true });
    expect(rows.map((row) => row[0])).toEqual([34, 35, 900]);
    expect(rows[2][8]).toBe(true);
    expect(rows[0][8]).toBeFalsy();
  });

  it('索引里没有的物品 ID 可以直接查到；查不到或出错时没有结果', async () => {
    const { searchTypes } = await load();
    expect(await searchTypes('777')).toEqual([]);
    const [row] = await searchTypes('777', 50, { anyId: true });
    expect([row[0], row[1], row[8]]).toEqual([777, 'Hidden', true]);
    expect(await searchTypes('778', 50, { anyId: true })).toEqual([]);
    expect(await searchTypes('503', 50, { anyId: true })).toEqual([]);
  });

  it('索引缺失时抛出明确错误，并允许重试', async () => {
    vi.unstubAllGlobals();
    const failing = stubIndex(false);
    const { searchTypes } = await load();

    await expect(searchTypes('trit')).rejects.toThrow(/SDE search index missing/);

    // 失败后缓存被清掉，下一次会重新请求
    stubIndex();
    const rows = await searchTypes('trit');
    expect(rows[0]?.[0]).toBe(34);
    expect(failing).toHaveBeenCalled();
  });
});

describe('findTypeByExactName', () => {
  it('英文名忽略大小写完全匹配', async () => {
    const { findTypeByExactName } = await load();
    expect(await findTypeByExactName('TRITANIUM')).toBe(34);
  });

  it('中文名完全匹配', async () => {
    const { findTypeByExactName } = await load();
    expect(await findTypeByExactName('三钛合金')).toBe(34);
  });

  it('只接受完全匹配，不做包含匹配', async () => {
    const { findTypeByExactName } = await load();
    expect(await findTypeByExactName('trit')).toBeUndefined();
    expect(await findTypeByExactName('')).toBeUndefined();
  });

  it('同名冲突时保留 typeID 较小的那个', async () => {
    vi.unstubAllGlobals();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          release: 'test-release',
          generatedAt: '2026-11-28T00:00:00.000Z',
          types: [
            [900, 'Same Name', '', 1, 0],
            [100, 'same name', '', 1, 0],
          ] satisfies SdeSearchRow[],
        }),
      })),
    );
    const { findTypeByExactName } = await load();
    expect(await findTypeByExactName('same name')).toBe(100);
  });
});
