import { beforeEach, describe, expect, it } from 'vitest';
import { CATEGORIES, FILTER_KEY, readFilter, writeFilter } from '../filter';

beforeEach(() => localStorage.clear());

describe('采矿类别过滤器', () => {
  it('默认全选', () => {
    expect(readFilter()).toEqual(CATEGORIES);
  });

  it('?mode= 只勾选对应类别，无效值忽略', () => {
    expect(readFilter('gas')).toEqual(['gas']);
    expect(readFilter(['ice', 'ore'])).toEqual(['ice']);
    expect(readFilter('bogus')).toEqual(CATEGORIES);
  });

  it('读回上次的选择，按固定顺序，丢弃未知项', () => {
    writeFilter(['moon', 'ore']);
    expect(readFilter()).toEqual(['ore', 'moon']);
    localStorage.setItem(FILTER_KEY, '["x","gas"]');
    expect(readFilter()).toEqual(['gas']);
  });

  it('存储损坏或为空选择时回到全选', () => {
    localStorage.setItem(FILTER_KEY, '{oops');
    expect(readFilter()).toEqual(CATEGORIES);
    localStorage.setItem(FILTER_KEY, '[]');
    expect(readFilter()).toEqual(CATEGORIES);
  });
});
