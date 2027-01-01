import { expect, it } from 'vitest';
import type { Camera } from '@/shared/orbit/camera';
import type { Thing } from '../../domain/data';
import { crowdOf, MODEL_FROM } from '../sceneModels';

const camera: Camera = { target: [0, 0, 0], yaw: 0, pitch: 0, distance: 10000 };
const view = { width: 800, height: 600 };
const thing = (id: number, at: [number, number, number], radius: number, graphicID = 7) =>
  ({
    id,
    kind: 'structure',
    at,
    model: { graphicID, radius, rotation: [0, 0, 0, 1] },
  }) as unknown as Thing;
const shown = (things: Thing[], reach?: number) => crowdOf(things, camera, view, () => reach);

it('够大、在画面里的才画；没有模型的、太小的不画', () => {
  const plain = { id: 4, kind: 'ore', at: [0, 0, 0] } as unknown as Thing;
  const found = shown([
    thing(1, [0, 0, 0], 2000),
    thing(2, [0, 0, 0], 20),
    thing(3, [0, 90000, 0], 2000),
    plain,
  ]);
  expect(found.map(({ id }) => id)).toEqual([1]);
  expect(found[0]).toMatchObject({ graphicID: 7, at: [0, 0, 0], extent: 2000 });
  expect(found[0]!.radius).toBeGreaterThan(MODEL_FROM);
});

it('有打包数据时按模型最远的一点算大小', () => {
  const [small] = shown([thing(1, [0, 0, 0], 2000)]);
  const [large] = shown([thing(1, [0, 0, 0], 2000)], 4000);
  expect(large!.radius / small!.radius).toBeCloseTo(2);
});

it('位置相对镜头看着的那一点；中心到了镜头后面、还露出一截的照画，整个在后面的不画', () => {
  const near = { ...camera, target: [100, 0, 0] as const };
  expect(crowdOf([thing(1, [0, 0, 0], 2000)], near, view, () => undefined)[0]!.at).toEqual([
    -100, 0, 0,
  ]);
  const ids = (z: number) =>
    [z, -z].flatMap((at) => shown([thing(1, [0, 0, at], 5000)]).map(() => at));
  expect(ids(12000)).toHaveLength(2);
  expect(ids(20000)).toHaveLength(1);
});
