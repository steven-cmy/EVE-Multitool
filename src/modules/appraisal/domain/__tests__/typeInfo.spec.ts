import { describe, expect, it, vi } from 'vitest';
import type { SdeSearchRow, SdeType } from '@/core/sde/types';
import { infoFromSearchRow, loadTypeInfos } from '../typeInfo';

const row = (
  id: number,
  extra: Partial<Record<'volume' | 'meta' | 'names', unknown>> = {},
): SdeSearchRow => [
  id,
  `Item ${id}`,
  `物品 ${id}`,
  25,
  64,
  (extra.names as Record<string, string>) ?? {},
  (extra.volume as number) ?? 0.5,
  (extra.meta as number) ?? 0,
];

describe('搜索索引行（8 列）', () => {
  it('取出体积、元组别、名称；索引里的物品都是已发布的', () => {
    const info = infoFromSearchRow(
      row(587, { volume: 27289, meta: 1, names: { de: 'Rifter DE' } }),
      'de',
    );
    expect(info).toEqual({
      typeID: 587,
      name: 'Rifter DE',
      published: true,
      metaGroupID: 1,
      volume: 27289,
    });
  });

  it('元组别 0 表示没有；缺省的体积是 0', () => {
    const info = infoFromSearchRow([34, 'Tritanium', '三钛合金', 18, 1857, {}, 0, 0], 'en');
    expect(info?.metaGroupID).toBeUndefined();
    expect(info?.volume).toBe(0);
    expect(info?.name).toBe('Tritanium');
  });

  it('中文界面用中文名，没有该语言的名称时回退英文', () => {
    expect(infoFromSearchRow(row(1), 'zh')?.name).toBe('物品 1');
    expect(infoFromSearchRow(row(1), 'ko')?.name).toBe('Item 1');
  });

  it('旧索引（只有 5～6 列）没有体积和元组别：不当作有效资料，让调用方回退', () => {
    expect(infoFromSearchRow([34, 'Tritanium', '三钛合金', 18, 1857], 'en')).toBeUndefined();
    expect(infoFromSearchRow([34, 'Tritanium', '三钛合金', 18, 1857, {}], 'en')).toBeUndefined();
  });
});

describe('loadTypeInfos', () => {
  it('5000 种已发布物品（含 100 个蓝图）一条记录请求都不发', async () => {
    const rows = new Map<number, SdeSearchRow>();
    for (let id = 1; id <= 5000; id++) {
      rows.set(id, row(id, { meta: id <= 100 ? 2 : 0 }));
    }
    const fetchType = vi.fn(async (): Promise<SdeType | undefined> => undefined);
    const infos = await loadTypeInfos(rows.keys(), rows, 'en', fetchType);
    expect(infos.size).toBe(5000);
    expect(fetchType).not.toHaveBeenCalled();
    expect(infos.get(50)?.metaGroupID).toBe(2);
  });

  it('索引里没有的 id（未发布、新物品）仍然用记录，按记录的字段给出资料', async () => {
    const rows = new Map<number, SdeSearchRow>([[34, row(34)]]);
    const fetchType = vi.fn(
      async (id: number) =>
        ({
          typeID: id,
          name: { en: 'Old Thing' },
          published: false,
          volume: 3,
          metaGroupID: 4,
        }) as unknown as SdeType,
    );
    const infos = await loadTypeInfos([34, 9999, 9999], rows, 'en', fetchType);
    expect(fetchType).toHaveBeenCalledTimes(1);
    expect(fetchType).toHaveBeenCalledWith(9999);
    expect(infos.get(9999)).toEqual({
      typeID: 9999,
      name: 'Old Thing',
      published: false,
      metaGroupID: 4,
      volume: 3,
    });
  });

  it('旧索引的行回退到记录', async () => {
    const rows = new Map<number, SdeSearchRow>([[34, [34, 'Tritanium', '三钛合金', 18, 1857]]]);
    const fetchType = vi.fn(
      async (id: number) =>
        ({
          typeID: id,
          name: { en: 'Tritanium' },
          published: true,
          volume: 0.01,
        }) as unknown as SdeType,
    );
    const infos = await loadTypeInfos([34], rows, 'en', fetchType);
    expect(fetchType).toHaveBeenCalledTimes(1);
    expect(infos.get(34)?.volume).toBe(0.01);
  });
});
