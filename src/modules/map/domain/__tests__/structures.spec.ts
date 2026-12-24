import { beforeEach, describe, expect, it, vi } from 'vitest';
import { esiAuthedGet } from '@/core/esi/authed';
import { getStructureInfo } from '@/core/esi/industryFacilities';
import { findOwnStructures, parsePublicStructures } from '../structures';

vi.mock('@/core/esi/authed', () => ({ esiAuthedGet: vi.fn() }));
vi.mock('@/core/esi/industryFacilities', () => ({ getStructureInfo: vi.fn() }));
vi.mock('@/core/sde/industry', () => ({
  getSystemRow: async (id: number) => (id === 1 ? [1] : undefined),
  systemRowName: () => 'Amamake',
}));

beforeEach(() => vi.clearAllMocks());

describe('公开建筑', () => {
  it('只要公开的，缺星系或类型的不要', () => {
    const row = {
      structure_id: 1,
      name: 'A',
      solar_system_id: 2,
      type_id: 3,
      is_public_structure: true,
    };
    expect(
      parsePublicStructures({
        1: row,
        2: { ...row, structure_id: 2, is_public_structure: false },
        3: { ...row, structure_id: 3, type_id: undefined },
      }),
    ).toEqual([{ id: 1, name: 'A', systemID: 2, typeID: 3 }]);
  });
});

describe('有权限的建筑', () => {
  it('按“星系名 - ”搜索；读不到的和其他星系的不算', async () => {
    vi.mocked(esiAuthedGet).mockResolvedValue({ data: { structure: [10, 11, 12] } } as never);
    vi.mocked(getStructureInfo).mockImplementation(async (_, id) =>
      id === 10
        ? ({ id, name: 'Amamake - A', systemId: 1, typeId: 35832 } as never)
        : id === 11
          ? undefined
          : ({ id, name: 'Amamake - B', systemId: 9, typeId: 35832 } as never),
    );
    expect(await findOwnStructures(7, 1)).toEqual([
      { id: 10, name: 'Amamake - A', systemID: 1, typeID: 35832 },
    ]);
    expect(vi.mocked(esiAuthedGet).mock.calls[0]![1]).toMatchObject({
      params: { categories: 'structure', search: 'Amamake - ' },
    });
  });
  it('没有这个星系的数据时不请求', async () => {
    expect(await findOwnStructures(7, 2)).toEqual([]);
    expect(esiAuthedGet).not.toHaveBeenCalled();
  });
});
