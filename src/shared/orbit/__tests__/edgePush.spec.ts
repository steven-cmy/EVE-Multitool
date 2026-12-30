import { describe, expect, it } from 'vitest';
import { EdgePush } from '@/shared/orbit/edgePush';

const NOTCH = 0.18;
/** 从离头 `left` 远开始，每 `every` 毫秒推一次；返回每次推完的进度 */
const run = (push: EdgePush, amounts: number[], every: number, left = 0, from = 0) => {
  let rest = left;
  return amounts.map((amount, i) => {
    const share = push.add(amount, rest <= 0.001, from + i * every);
    rest = Math.max(0, rest - amount);
    return share;
  });
};
const notches = (count: number) => Array<number>(count).fill(NOTCH);

describe('停住再继续', () => {
  it('一口气连滚 40 格，到头后不过去', () => {
    expect(Math.max(...run(new EdgePush(), notches(40), 50, 2))).toBe(0);
  });

  it('到头后停 300 毫秒，再滚两格才过去', () => {
    const push = new EdgePush();
    run(push, notches(20), 50, 2);
    const [one, two] = run(push, notches(2), 50, 0, 19 * 50 + 300);
    expect(one).toBeGreaterThan(0.4);
    expect(one).toBeLessThan(1);
    expect(two).toBe(1);
  });

  it('每 300 毫秒一格慢慢滚：到头的那一格不算，再滚两格过去', () => {
    // 第三格到头
    const shares = run(new EdgePush(), notches(5), 300, NOTCH * 3);
    expect(shares.slice(0, 3)).toEqual([0, 0, 0]);
    expect(shares[3]).toBeLessThan(1);
    expect(shares[4]).toBe(1);
  });

  it('触控板的惯性不过去', () => {
    const amounts = Array.from({ length: 94 }, (_, i) => 0.05 * Math.exp(-i / 30));
    expect(Math.max(...run(new EdgePush(), amounts, 16, 0.4))).toBe(0);
  });

  it('按住加号不过去，按两下过去', () => {
    const held = new EdgePush();
    // 按下时还没到头，之后都是重复
    expect(held.add(0.29, false, 0, true)).toBe(0);
    for (let i = 1; i < 60; i++) expect(held.add(0.29, true, i * 33, false)).toBe(0);
    const tapped = new EdgePush();
    expect(tapped.add(0.29, true, 0, true)).toBeLessThan(1);
    expect(tapped.add(0.29, true, 120, true)).toBe(1);
  });

  it('往回滚清零，隔太久也清零', () => {
    const push = new EdgePush();
    push.add(NOTCH, true, 0);
    expect(push.add(-NOTCH, true, 50)).toBe(0);
    expect(push.add(NOTCH, true, 100)).toBe(0);
    const slow = new EdgePush();
    slow.add(NOTCH, true, 0);
    expect(slow.add(NOTCH, true, 1000)).toBeLessThan(1);
  });
});
