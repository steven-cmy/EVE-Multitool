import { describe, expect, it } from 'vitest';
import { stackBodies, type PlacedBody } from '../bodyGroups';
import type { BodyKind, SystemBody } from '../systemBodies';

const at = (id: number, kind: BodyKind, x: number, size = 1): PlacedBody => ({
  body: { id, kind } as SystemBody,
  x,
  y: 0,
  size,
});
const ids = (items: PlacedBody[], first?: number) =>
  stackBodies(items, first).map((group) => group.map(({ body }) => body.id));

describe('stackBodies', () => {
  it('叠在一起的合成一处，重要的在前，一个都不丢', () => {
    expect(
      ids([at(1, 'moon', 0), at(2, 'station', 3), at(3, 'planet', 5), at(4, 'gate', 4)]),
    ).toEqual([[3, 2, 4, 1]]);
  });
  it('只有空间站时也照样在图上', () => {
    expect(ids([at(1, 'star', 0), at(2, 'station', 80)])).toEqual([[1], [2]]);
  });
  it('离得远了就分开，并进最近的那一处', () => {
    expect(
      ids([at(1, 'planet', 0), at(2, 'planet', 20), at(3, 'moon', 12), at(4, 'moon', 40)]),
    ).toEqual([[1], [2, 3], [4]]);
  });
  it('选中的画在最上面', () => {
    expect(ids([at(1, 'planet', 0), at(2, 'moon', 2)], 2)).toEqual([[2, 1]]);
  });
  it('放大成球的天体不收旁边的图标', () => {
    expect(ids([at(1, 'planet', 0, 60), at(2, 'station', 10)])).toEqual([[1], [2]]);
  });
});
