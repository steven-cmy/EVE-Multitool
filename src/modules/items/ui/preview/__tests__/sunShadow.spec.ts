import {
  BufferAttribute,
  BufferGeometry,
  type Material,
  Matrix4,
  Mesh,
  type Object3D,
  ShaderMaterial,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { expect, it } from 'vitest';
import type { SunUniform } from '../simple/simpleMaterials';
import { SunShadow } from '../simple/SunShadow';

const uniforms = (light: Vector3): SunUniform => ({
  uSun: { value: light },
  uShade: { value: 1 },
  tSun: { value: null },
  uSunView: { value: new Matrix4() },
  uSunStep: { value: 0 },
});
const setup = () => {
  const geometry = new BufferGeometry();
  const spots = new Float32Array([-10, 0, 0, 10, 0, 0, 0, 10, 0]);
  geometry.setAttribute('position', new BufferAttribute(spots, 3));
  const hull = new ShaderMaterial();
  const lattice = new ShaderMaterial({ defines: { CUTOUT: '' } });
  const mesh = new Mesh<BufferGeometry, Material[]>(geometry, [hull, lattice]);
  const passes: boolean[][] = [];
  const renderer = {
    setRenderTarget() {},
    clear() {},
    render: (scene: Object3D) =>
      passes.push(
        scene.children.flatMap((child) =>
          (child as typeof mesh).material.map(({ visible }) => visible),
        ),
      ),
  } as unknown as WebGLRenderer;
  return { mesh, hull, lattice, passes, renderer, shadow: new SunShadow() };
};

it('镂空的部分不挡光，画完船体还是原来的材质', () => {
  const { mesh, hull, lattice, passes, renderer, shadow } = setup();
  shadow.cast(renderer, mesh, uniforms(new Vector3(0, 1, 0)), false);
  expect(passes).toEqual([[true, false]]);
  expect(mesh.material).toEqual([hull, lattice]);
  expect(mesh.parent).toBeNull();
});

it('太阳没变、没有部件在转时只画一次', () => {
  const { mesh, passes, renderer, shadow } = setup();
  const sun = uniforms(new Vector3(1, 0, 0));
  shadow.cast(renderer, mesh, sun, false);
  shadow.cast(renderer, mesh, sun, false);
  expect(passes).toHaveLength(1);
  sun.uSun.value.set(0, 0, 1);
  shadow.cast(renderer, mesh, sun, false);
  expect(passes).toHaveLength(2);
  shadow.cast(renderer, mesh, sun, true);
  expect(passes).toHaveLength(3);
});

it('朝着太阳的一端深度小，整个模型都在范围里', () => {
  for (const light of [new Vector3(0, 1, 0), new Vector3(0.6, 0, 0.8)]) {
    const { mesh, renderer, shadow } = setup();
    const sun = uniforms(light);
    shadow.cast(renderer, mesh, sun, false);
    const at = (point: Vector3) => point.applyMatrix4(sun.uSunView.value);
    const { center, radius } = mesh.geometry.boundingSphere!;
    const near = at(center.clone().addScaledVector(light, radius));
    const far = at(center.clone().addScaledVector(light, -radius));
    expect(near.z).toBeCloseTo(0);
    expect(far.z).toBeCloseTo(1);
    expect(near.x).toBeCloseTo(0.5);
    expect(sun.uSunStep.value).toBeCloseTo((radius * 2) / 2048);
  }
});
