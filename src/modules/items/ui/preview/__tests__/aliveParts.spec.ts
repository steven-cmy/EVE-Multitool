/** 地图上的灯光和光束 */
import {
  type BufferGeometry,
  Matrix4,
  Mesh,
  OneFactor,
  type Points,
  ShaderMaterial,
  Texture,
} from 'three';
import { expect, it } from 'vitest';
import type { LightsHead, ParticlesHead } from '../../../../../../scripts/map-models/alive.mjs';
import { packMesh } from '../../../../../../scripts/map-models/packed.mjs';
import { lightsPart, particlesPart, partTextures } from '../simple/AliveParts';

const time = { value: 0 };
const frame = { seconds: 1, still: false, focal: 900, lens: 1, extent: 1000, ratio: 2 };
const light = (more: object) => ({
  position: [1, 2, 3],
  color: [1, 0, 0],
  blinkRate: 0.5,
  blinkPhase: 0,
  minScale: 1,
  maxScale: 10,
  ...more,
});
const { head, body } = packMesh({
  position: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
  normal: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
  tangent: Float32Array.of(1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1),
  uv: new Float32Array(6),
  indices: Uint32Array.of(0, 1, 2),
});
const panel = {
  geometry: '0',
  mesh: 0,
  area: 0,
  count: 1,
  matrix: new Matrix4().toArray(),
  blend: 'add',
  kind: 'layers',
  color: [1, 1, 1],
  fresnel: [0, -1],
  maps: ['a.dds', null, null, null],
  transforms: Array(4).fill([1, 1, 0, 0]),
  scrolls: Array(4).fill([0, 0, 0, 0]),
};
const source = (more: Partial<LightsHead>) =>
  ({ lights: [], flares: [], meshes: [], shapes: [], ...more }) as unknown as LightsHead;

it('航行灯跟着骨骼走；关掉动画时常亮', () => {
  const part = lightsPart(
    source({ lights: [light({ bone: 4 }), light({})] as never }),
    [],
    () => undefined,
    time,
  );
  const lamps = part.object.children[1] as Points<BufferGeometry, ShaderMaterial>;
  const { position, blink } = lamps.geometry.attributes as unknown as Record<
    string,
    { array: Float32Array }
  >;
  part.update({ ...frame, follow: () => new Matrix4().makeTranslation(10, 0, 0) });
  expect([...position!.array]).toEqual([11, 2, 3, 1, 2, 3]);
  expect(part.moving).toBe(true);
  expect(blink!.array[0]).toBe(0.5);
  const { uPixels, uReach, uDots } = lamps.material.uniforms;
  expect([uPixels!.value, uReach!.value, uDots!.value]).toEqual([1800, 10, 1]);
  part.update({ ...frame, still: true });
  expect(blink!.array[0]).toBe(0);
  part.update(frame);
  expect(blink!.array[0]).toBe(0.5);
  part.dispose();
});

it('面片写透明度，叠到地图上不会丢', () => {
  const part = lightsPart(
    source({ meshes: [panel] as never, shapes: [{ ...head, areas: [{ start: 0, count: 1 }] }] }),
    [body],
    () => new Texture(),
    time,
  );
  const materials: ShaderMaterial[] = [];
  part.object.traverse((item) => {
    if (item instanceof Mesh) materials.push(item.material as ShaderMaterial);
  });
  expect(materials).toHaveLength(1);
  expect(materials[0]!.defines).toHaveProperty('ON_CANVAS');
  expect(materials[0]!.blendSrcAlpha).toBe(OneFactor);
  part.dispose();
});

it('要用的贴图：没有的不算', () => {
  expect(partTextures({ meshes: [panel] as never })).toEqual(['a.dds']);
  const nothing: ParticlesHead = { beams: [], traffic: [] };
  expect(partTextures(nothing)).toEqual([]);
  expect(particlesPart(nothing, [], () => undefined, time).moving).toBe(false);
});

/** 只有一条路线的贴图 */
const routesFile = () => {
  const file = new Uint8Array(128 + 256 * 3 * 4);
  const view = new DataView(file.buffer);
  view.setUint32(0, 0x44445320, false);
  view.setUint32(12, 3, true);
  view.setUint32(16, 256, true);
  view.setUint32(84, 114, true);
  return file;
};

it('2D 的镜头退得很远时，灯流的光点不跟着变大', () => {
  const lane = {
    ...{ matrix: new Matrix4().toArray(), routes: '0', spots: '1', mesh: 0 },
    ...{
      tints: [
        [1, 1, 1],
        [1, 1, 1],
      ],
      size: 1,
      speed: 1,
      spread: 1,
      least: 0.001,
    },
  };
  const part = particlesPart(
    { beams: [], traffic: [lane] as never },
    [routesFile(), new Uint8Array(32)],
    () => undefined,
    time,
  );
  const { uLens, uLeast } = (
    (part.object.getObjectByProperty('isMesh', true) as Mesh).material as ShaderMaterial
  ).uniforms;
  part.update({ ...frame, lens: 0.002 });
  expect([uLens!.value, uLeast!.value]).toEqual([0.002, 0.001]);
  part.update(frame);
  expect(uLens!.value).toBe(1);
  part.dispose();
});
