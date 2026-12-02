import { describe, expect, it } from 'vitest';
import { levelResolver } from '../skills';

describe('levelResolver', () => {
  it('预设 all5 / all0', () => {
    expect(levelResolver({ preset: 'all5', skills: {} }, {})(60377)).toBe(5);
    expect(levelResolver({ preset: 'all0', skills: {} }, {})(60377)).toBe(0);
  });
  it('custom 档案：有记录取记录，没记录算 0，并夹到 0~5', () => {
    const level = levelResolver({ preset: 'custom', skills: { 3385: 4, 3389: 9 } }, {});
    expect(level(3385)).toBe(4);
    expect(level(3389)).toBe(5);
    expect(level(60377)).toBe(0);
  });
  it('手动输入：没填的按默认 5，填了的取填的值', () => {
    const level = levelResolver(undefined, { 3385: 3 });
    expect(level(3385)).toBe(3);
    expect(level(3389)).toBe(5);
  });
  it('没有对应技能返回 0', () => {
    expect(levelResolver(undefined, {})(undefined)).toBe(0);
  });
});
