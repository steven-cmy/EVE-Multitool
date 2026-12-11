import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchEntityNames } from '../names';

const backendKillNames = vi.fn();
const backendNames = vi.fn();
vi.mock('@/core/backend/esiProvider', () => ({
  backendKillNames: (...args: unknown[]) => backendKillNames(...args),
  backendNames: (...args: unknown[]) => backendNames(...args),
}));

beforeEach(() => {
  backendKillNames.mockReset();
  backendNames.mockReset();
});

describe('fetchEntityNames', () => {
  it('后端都有就只问后端', async () => {
    backendKillNames.mockResolvedValue({ known: [{ id: 1, name: 'A', category: 'character' }], unknown: [] });
    expect(await fetchEntityNames([1])).toEqual([{ id: 1, name: 'A', category: 'character' }]);
    expect(backendNames).not.toHaveBeenCalled();
  });

  it('后端没有的 id 再走原有路径，结果合并', async () => {
    backendKillNames.mockResolvedValue({ known: [{ id: 1, name: 'A', category: 'character' }], unknown: [2] });
    backendNames.mockResolvedValue([{ id: 2, name: 'B', category: 'corporation' }]);
    const rows = await fetchEntityNames([1, 2]);
    expect(rows.map((row) => row.name)).toEqual(['A', 'B']);
    expect(backendNames).toHaveBeenCalledWith([2]);
  });

  it('后端不可用时全部走原有路径', async () => {
    backendKillNames.mockResolvedValue(undefined);
    backendNames.mockResolvedValue([{ id: 3, name: 'C', category: 'alliance' }]);
    expect(await fetchEntityNames([3])).toEqual([{ id: 3, name: 'C', category: 'alliance' }]);
    expect(backendNames).toHaveBeenCalledWith([3]);
  });
});
