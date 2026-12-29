import { Texture, Vector3 } from 'three';
import { expect, it } from 'vitest';
import type { Ball } from '../../../../../../scripts/model-preview/balls.mjs';
import { ballColor, ballGeometry } from '../simple/simpleMaterials';

it('只有固体的天体按高度图有起伏，气态行星和恒星没有', () => {
  const sun = { uSun: { value: new Vector3() }, uShade: { value: 1 } };
  const bumpy = (kind: Ball['kind']) =>
    ballColor({ kind, tints: [] } as unknown as Ball, new Texture(), undefined, sun)
      .fragmentShader.split('void main')[1]!
      .includes('slope');
  expect((['height', 'lava', 'bands', 'star'] as const).map(bumpy)).toEqual([
    true,
    true,
    false,
    false,
  ]);
});

it('球只有一个分区，画得出来', () => {
  const ball = ballGeometry();
  expect(ball.groups).toEqual([{ start: 0, count: ball.index!.count, materialIndex: 0 }]);
});
