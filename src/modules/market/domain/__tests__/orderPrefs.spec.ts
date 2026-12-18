import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ROWS,
  MAX_ROWS,
  MIN_ROWS,
  ORDER_PREFS_KEY,
  clampRows,
  defaultOrderPrefs,
  readOrderPrefs,
  sanitizeOrderPrefs,
  sanitizeSort,
  writeOrderPrefs,
} from '../orderPrefs';

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};

afterEach(() => vi.unstubAllGlobals());

describe('orderPrefs', () => {
  it('默认：卖单价低优先、买单价高优先、15 行、不标记', () => {
    expect(defaultOrderPrefs()).toEqual({
      sell: [{ column: 'price', direction: 'asc' }],
      buy: [{ column: 'price', direction: 'desc' }],
      rows: 15,
      mark: false,
      showContracts: true,
      contractsInStats: false,
    });
  });

  it('丢弃非法与重复的排序键，非数组回到默认，空数组保留', () => {
    const fallback = [{ column: 'price' as const, direction: 'asc' as const }];
    expect(
      sanitizeSort(
        [
          { column: 'quantity', direction: 'desc' },
          { column: 'quantity', direction: 'asc' },
          { column: 'bogus', direction: 'asc' },
          { column: 'price', direction: 'up' },
          null,
        ],
        fallback,
      ),
    ).toEqual([{ column: 'quantity', direction: 'desc' }]);
    expect(sanitizeSort('x', fallback)).toBe(fallback);
    expect(sanitizeSort([], fallback)).toEqual([]);
  });

  it('行数夹到范围内，非数字用默认', () => {
    expect(clampRows(1)).toBe(MIN_ROWS);
    expect(clampRows(5000)).toBe(MAX_ROWS);
    expect(clampRows(20.4)).toBe(20);
    expect(clampRows('20')).toBe(DEFAULT_ROWS);
    expect(clampRows(NaN)).toBe(DEFAULT_ROWS);
  });

  it('两个合同开关：显示默认开、计入统计默认关，写入后读回保持', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    expect(defaultOrderPrefs()).toMatchObject({ showContracts: true, contractsInStats: false });
    expect(sanitizeOrderPrefs({ showContracts: 'x', contractsInStats: 'x' })).toMatchObject({
      showContracts: true,
      contractsInStats: false,
    });
    writeOrderPrefs({ ...defaultOrderPrefs(), showContracts: false, contractsInStats: true });
    expect(readOrderPrefs()).toMatchObject({ showContracts: false, contractsInStats: true });
  });

  it('只有 mark === true 才开启', () => {
    expect(sanitizeOrderPrefs({ mark: 'yes' }).mark).toBe(false);
    expect(sanitizeOrderPrefs({ mark: true }).mark).toBe(true);
    expect(sanitizeOrderPrefs(null)).toEqual(defaultOrderPrefs());
  });

  it('读写 localStorage，往返一致', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    const prefs = { ...defaultOrderPrefs(), rows: 30, mark: true };
    writeOrderPrefs(prefs);
    expect(readOrderPrefs()).toEqual(prefs);
  });

  it('localStorage 损坏、抛错或不存在时容错', () => {
    const storage = memoryStorage();
    storage.setItem(ORDER_PREFS_KEY, '{oops');
    vi.stubGlobal('localStorage', storage);
    expect(readOrderPrefs()).toEqual(defaultOrderPrefs());

    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    });
    expect(readOrderPrefs()).toEqual(defaultOrderPrefs());
    expect(() => writeOrderPrefs(defaultOrderPrefs())).not.toThrow();

    vi.stubGlobal('localStorage', undefined);
    expect(readOrderPrefs()).toEqual(defaultOrderPrefs());
  });
});
