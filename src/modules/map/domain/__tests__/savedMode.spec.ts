import { describe, expect, it } from 'vitest';
import { loadMode, saveMode } from '../savedMode';

const box = (text?: string) => {
  let value = text ?? null;
  return { getItem: () => value, setItem: (_: string, next: string) => void (value = next) };
};
const yes = () => true;

describe('记住的星图功能', () => {
  it('存了再读，得到同一个', () => {
    const storage = box();
    expect(loadMode(yes, storage)).toEqual({});
    saveMode({ color: 'activity', variant: 'pods' }, storage);
    expect(loadMode(yes, storage)).toEqual({ color: 'activity', variant: 'pods' });
  });
  it('没有授权时不用，存的内容还在', () => {
    const storage = box();
    saveMode({ color: 'mine', variant: 'assets' }, storage);
    expect(loadMode(() => false, storage)).toEqual({});
    expect(loadMode(yes, storage).color).toBe('mine');
  });
  it('已经没有的功能、选项和坏数据都当作没存过', () => {
    for (const text of [
      '{"color":"gone"}',
      '{"color":"activity","variant":"gone"}',
      '{"color":"entity"}',
      'null',
      '{',
    ]) {
      expect(loadMode(yes, box(text))).toEqual({});
    }
  });
});
