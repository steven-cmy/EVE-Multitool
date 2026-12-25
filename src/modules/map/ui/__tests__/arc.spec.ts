import { describe, expect, it } from 'vitest';
import { arcPoints } from '../arc';

const a = { x: 0, y: 0, z: 0 };
const b = { x: 10, y: 0, z: 0 };

describe('跳桥的弧线', () => {
  it('两头接在星系上，中间拱起；对调两头是同一条', () => {
    const arc = arcPoints(a, b, false);
    expect(arc[0]).toEqual([0, 0, 0]);
    expect(arc[20]).toEqual([10, 0, 0]);
    expect(arc[10]).toEqual([5, 2, 0]);
    expect(arcPoints(b, a, false)).toEqual(arc);
  });
});
