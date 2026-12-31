/** 打包好的网格 → three.js 的几何；带骨骼的能动 */
import {
  BufferAttribute,
  BufferGeometry,
  DetachedBindMode,
  type Material,
  Matrix4,
  Mesh,
  SkinnedMesh,
  Sphere,
} from 'three';
import type { MeshHead, MotionHead } from '../../../../../../scripts/map-models/build.mjs';
import { unpackMesh } from '../../../../../../scripts/map-models/packed.mjs';
import type { Follow } from '../effects';
import { Rig } from '../rig';

export interface HullShape {
  geometry: BufferGeometry;
  /** 各分区的起点和三角形数 */
  areas: MeshHead['areas'];
  rig?: MeshHead['rig'];
}

export function hullShape({ areas, rig, ...head }: MeshHead, body: Uint8Array): HullShape {
  const { position, normal, tangent, uv, bone, indices } = unpackMesh(head, body);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('tangentDir', new BufferAttribute(tangent, 4));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  if (bone && rig) geometry.setAttribute('bone', new BufferAttribute(bone, 1));
  geometry.setIndex(new BufferAttribute(indices, 1));
  return { geometry, areas, rig };
}

/** 几种外观共用顶点，各画各的分区 */
export function areaGeometry(
  { geometry, areas }: Pick<HullShape, 'geometry' | 'areas'>,
  used: readonly { index: number; count: number }[],
): BufferGeometry {
  const own = new BufferGeometry();
  for (const [name, value] of Object.entries(geometry.attributes)) own.setAttribute(name, value);
  own.setIndex(geometry.index);
  used.forEach(({ index, count }, material) => {
    for (const { start, count: triangles } of areas.slice(index, index + count)) {
      own.addGroup(start * 3, triangles * 3, material);
    }
  });
  return own;
}

export interface Motion {
  clips: MotionHead['clips'];
  samples: Float32Array;
}

/** 摆在原点的船体；`rig` 不进场景，模型怎么摆都不影响它 */
export function hullMesh(
  geometry: BufferGeometry,
  materials: Material[],
  rest: MeshHead['rig'],
  motion?: Motion,
): { mesh: Mesh; rig?: Rig; follow?: Follow } {
  if (!rest) return { mesh: new Mesh(geometry, materials) };
  const { bones, bindings } = rest;
  // 网格用自己的编号；后面再接上全部骨骼，灯和特效直接用骨架里的编号
  const rig = new Rig(
    { bones, bindings: [...bindings, ...bones.keys()], clips: motion?.clips ?? {} },
    motion?.samples ?? new Float32Array(),
  );
  const mesh = new SkinnedMesh(geometry, materials);
  mesh.bindMode = DetachedBindMode;
  mesh.bind(rig.skeleton, new Matrix4());
  mesh.frustumCulled = false;
  // 排序时会用到，不给的话要逐个顶点算
  mesh.boundingSphere = new Sphere();
  const own = bindings.length;
  return {
    mesh,
    rig,
    follow: (bone) => rig.matrix(bone === undefined ? undefined : own + bone),
  };
}
