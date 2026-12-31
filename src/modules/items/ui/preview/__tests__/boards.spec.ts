import { type Mesh, type ShaderMaterial, Texture } from 'three';
import { expect, it, vi } from 'vitest';
import { Boards, posterAt } from '../simple/Boards';

const place = {
  position: [0, 0, 5] as [number, number, number],
  rotation: [0, 0, 0, 1] as [number, number, number, number],
  scaling: [2, 1, 1] as [number, number, number],
};
const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 7, 0, 0, 1];
const make = () =>
  new Boards({
    boards: [
      { usage: 5, ...place },
      { usage: 8, ...place },
    ],
    posters: [{ matrix, images: ['p0', 'p1', 'p2'] }],
  });
const shown = ({ object }: Boards) =>
  object.children.map((mesh) =>
    mesh.visible ? ((mesh as Mesh).material as ShaderMaterial).uniforms.tSign!.value.name : '',
  );
const picture = (name: string) => Object.assign(new Texture(), { name });

it('海报从实体决定的那一张开始，每 12 秒换，提前 2 秒要下一张', () => {
  expect(posterAt(8, undefined, 6)).toEqual({ now: 2, next: 2, last: 2 });
  expect(posterAt(8, 9.9, 6)).toMatchObject({ now: 2, next: 2 });
  expect(posterAt(8, 10, 6)).toMatchObject({ now: 2, next: 3 });
  expect(posterAt(8, 12, 6)).toMatchObject({ now: 3, last: 2 });
});

it('没有图的牌子不显示；下一张没到时接着放上一张', () => {
  const boards = make();
  expect(boards.show({ id: 0, signs: { 5: 'a' }, posters: true, seconds: 0 }, picture)).toBe(true);
  expect(shown(boards)).toEqual(['a', '', 'p0']);
  expect(boards.object.children[2]!.matrix.elements[12]).toBe(7);
  const late = (name: string) => (name === 'p1' ? undefined : picture(name));
  boards.show({ id: 0, posters: true, seconds: 12 }, late);
  expect(shown(boards)).toEqual(['', '', 'p0']);
  boards.dispose();
});

it('不放海报、关了动画时不用接着画，也不要图', () => {
  const boards = make();
  const ask = vi.fn(picture);
  expect(boards.show({ id: 0, posters: false, seconds: 0 }, ask)).toBe(false);
  expect(ask).not.toHaveBeenCalled();
  expect(boards.show({ id: 0, posters: true }, ask)).toBe(false);
  expect(new Set(ask.mock.calls.map(([name]) => name))).toEqual(new Set(['p0']));
  boards.dispose();
});
