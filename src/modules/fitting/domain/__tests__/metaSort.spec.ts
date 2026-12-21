import { describe, expect, it } from 'vitest';
import { compareMeta } from '../metaSort';

const entry = (name: string, meta: number, metaLevel?: number) => ({ name, meta, metaLevel });
const order = (entries: ReturnType<typeof entry>[]) =>
  [...entries].sort(compareMeta('en')).map((item) => item.name);

describe('compareMeta', () => {
  it('按 meta 等级升序，再按 metaGroup 和名字', () => {
    expect(
      order([entry('dead', 6, 12), entry('t2', 2, 5), entry('b', 1, 0), entry('a', 1, 0)]),
    ).toEqual(['a', 'b', 't2', 'dead']);
  });

  it('旧索引没有 meta 等级时按 metaGroup 固定顺序兜底', () => {
    expect(
      order([entry('officer', 5), entry('faction', 4), entry('t2', 2), entry('t1', 1)]),
    ).toEqual(['t1', 't2', 'faction', 'officer']);
  });

  it('深渊装备排在最后', () => {
    expect(order([entry('abyssal', 15, 0), entry('t2', 2, 5)])).toEqual(['t2', 'abyssal']);
  });
});
