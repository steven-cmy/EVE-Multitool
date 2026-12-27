import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSizes, sortMembers } from '../members';

const names = new Map([
  [1, 'beta'],
  [2, 'Alpha'],
  [3, 'Corp 10'],
  [4, 'Corp 9'],
]);
const nameOf = (id: number) => names.get(id) ?? String(id);

describe('sortMembers', () => {
  it('按人数从多到少，同人数按名称，没读到的排最后', () => {
    const sizes = new Map<number, number | undefined>([
      [1, 5],
      [2, 5],
      [3, undefined],
      [4, 80],
    ]);
    expect(sortMembers([1, 2, 3, 4], 'size', sizes, nameOf, 'en-US')).toEqual([4, 2, 1, 3]);
  });

  it('按名称时不分大小写，数字按大小', () => {
    expect(sortMembers([1, 2, 3, 4], 'name', new Map(), nameOf, 'en-US')).toEqual([2, 1, 4, 3]);
  });
});

describe('loadSizes', () => {
  afterEach(() => vi.useRealTimers());

  it('被限流时等待后重试，其他错误记为没读到', async () => {
    vi.useFakeTimers();
    let limited = true;
    const load = vi.fn(async (id: number) => {
      if (id === 2) throw new Error('broken');
      if (id === 1 && limited) {
        limited = false;
        throw Object.assign(new Error('limited'), { __rateLimited: true, retryAfterSeconds: 5 });
      }
      return id * 10;
    });
    const sizes = new Map<number, number | undefined>();
    const finished = loadSizes(
      [1, 2, 3],
      load,
      (id, size) => sizes.set(id, size),
      () => true,
    );
    await vi.advanceTimersByTimeAsync(4_000);
    expect(sizes.has(1)).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    await finished;
    expect([...sizes].sort((a, b) => a[0] - b[0])).toEqual([
      [1, 10],
      [2, undefined],
      [3, 30],
    ]);
    expect(load).toHaveBeenCalledTimes(4);
  });

  it('离开页面后不再发新请求', async () => {
    let active = true;
    const load = vi.fn(async (id: number) => {
      active = false;
      return id;
    });
    const onEach = vi.fn();
    await loadSizes([1, 2, 3], load, onEach, () => active, 1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(onEach).not.toHaveBeenCalled();
  });
});
