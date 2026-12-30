/** 解码后的模型 → three.js 的几何和骨骼动画的采样；顺序见 scripts/model-preview/decode.mjs */
import { BufferAttribute, BufferGeometry, type Material, Matrix4, Mesh, SkinnedMesh } from 'three';
import type { ModelRecipe } from './modelApi';
import { Rig } from './rig';

export interface Shape {
  attributes: Record<string, BufferAttribute> & { normal: BufferAttribute };
  whole: BufferGeometry;
  /** 只有一部分三角形的，顶点共用 */
  part: (index: BufferAttribute) => BufferGeometry;
  rig?: Rig;
  /** 有骨骼的跟着骨骼动 */
  solid: (geometry: BufferGeometry, material: Material | Material[]) => Mesh;
}

export function readShape(
  data: ArrayBuffer,
  { geometry: { vertices, indices, burnt }, rig: bones }: Pick<ModelRecipe, 'geometry' | 'rig'>,
): Shape {
  let offset = 0;
  const floats = (size: number) => {
    const read = new BufferAttribute(new Float32Array(data, offset, vertices * size), size);
    offset += read.array.byteLength;
    return read;
  };
  const attributes: Shape['attributes'] = {
    position: floats(3),
    normal: floats(3),
    tangentDir: floats(4),
    uv: floats(2),
  };
  const bone = floats(1).array;
  if (burnt) attributes.burnt = floats(1);
  // 有的船没有骨骼，只有跃迁的三段
  const skinned = Boolean(bones?.bones.length);
  if (skinned) {
    // 一个顶点只跟一根骨骼
    const index = new Uint8Array(vertices * 4);
    const weight = new Uint8Array(vertices * 4);
    for (let i = 0; i < vertices; i++) {
      index[i * 4] = bone[i]!;
      weight[i * 4] = 255;
    }
    attributes.skinIndex = new BufferAttribute(index, 4);
    attributes.skinWeight = new BufferAttribute(weight, 4, true);
  }
  const part = (index: BufferAttribute) => {
    const geometry = new BufferGeometry();
    for (const [name, value] of Object.entries(attributes)) geometry.setAttribute(name, value);
    return geometry.setIndex(index);
  };
  const whole = part(new BufferAttribute(new Uint32Array(data, offset, indices), 1));
  const rig = bones && new Rig(bones, new Float32Array(data, offset + indices * 4));
  const solid = (geometry: BufferGeometry, material: Material | Material[]) => {
    if (!rig || !skinned) return new Mesh(geometry, material);
    const mesh = new SkinnedMesh(geometry, material);
    mesh.bind(rig.skeleton, new Matrix4());
    mesh.frustumCulled = false;
    return mesh;
  };
  return { attributes, whole, part, rig, solid };
}

/** 把模型的分区编进几何的第 `slot` 种材质 */
export function addAreas(
  shape: BufferGeometry,
  { areas }: ModelRecipe['geometry'],
  { index, count }: { index: number; count: number },
  slot: number,
): void {
  for (const { start, count: triangles } of areas.slice(index, index + count)) {
    shape.addGroup(start * 3, triangles * 3, slot);
  }
}
