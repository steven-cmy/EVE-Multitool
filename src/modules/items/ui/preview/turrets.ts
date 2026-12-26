/** 装在船身上的炮台、发射器 */
import {
  DetachedBindMode,
  Group,
  Matrix4,
  type Mesh,
  Quaternion,
  SkinnedMesh,
  type Texture,
  Vector3,
} from 'three';
import type { LampUniforms } from './effects';
import { addAreas, readShape } from './geometry';
import { hullMaterial } from './materials';
import type { TurretData, TurretMount } from './modelApi';
import { placeTurrets } from './mounts';
import type { Rig } from './rig';
import { textureLookup } from './textures';

/** 第几个高槽（从 1 数）装了哪种 */
export interface MountedTurret {
  slot: number;
  data: TurretData;
}

const ONE = new Vector3(1, 1, 1);

/** 安装位置带着缩放，炮台不跟着缩放 */
const unscaled = (matrix: Matrix4): Matrix4 => {
  const at = new Vector3();
  const turn = new Quaternion();
  matrix.decompose(at, turn, new Vector3());
  return matrix.compose(at, turn, ONE);
};

export class Turrets {
  readonly group = new Group();
  private readonly rigs: Rig[] = [];
  private readonly textures: Texture[] = [];
  private readonly placed: { mesh: Mesh; mount: TurretMount }[] = [];

  constructor(turrets: MountedTurret[], mounts: TurretMount[], lamps: LampUniforms) {
    const places = placeTurrets(
      mounts,
      turrets.map(({ slot, data }) => ({ slot, locator: data.recipe.locator })),
    );
    // 同一种炮台共用一份模型和材质
    const shapes = new Map<TurretData, () => Mesh>();
    const make = (data: TurretData) => {
      const { recipe, textures } = data;
      const shape = readShape(data.geometry, recipe);
      const lookup = textureLookup(textures, (texture) => this.textures.push(texture));
      const materials = recipe.areas.map((area, i) => {
        addAreas(shape.whole, recipe.geometry, area, i);
        return hullMaterial(area, [], lookup, lamps);
      });
      if (shape.rig) {
        this.rigs.push(shape.rig);
        this.group.add(shape.rig.root);
      }
      return () => shape.solid(shape.whole, materials);
    };
    turrets.forEach(({ data }, i) => {
      for (const mount of places[i]!) {
        const next = shapes.get(data) ?? make(data);
        shapes.set(data, next);
        const mesh = next();
        if (mesh instanceof SkinnedMesh) mesh.bindMode = DetachedBindMode;
        mesh.matrixAutoUpdate = false;
        mesh.castShadow = mesh.receiveShadow = true;
        this.placed.push({ mesh, mount });
        this.group.add(mesh);
      }
    });
  }

  /** 平时的姿势会不会动 */
  get animated(): boolean {
    return this.rigs.some((rig) => rig.moves);
  }

  update(at: number, hull?: Rig): void {
    for (const rig of this.rigs) rig.update(at);
    for (const { mesh, mount } of this.placed) {
      // 船体的骨骼里有这个位置时以骨骼为准，跟着船体变形
      unscaled(
        mesh.matrix.copy(hull?.joint(mount.name) ?? new Matrix4().fromArray(mount.transform)),
      );
      mesh.matrixWorldNeedsUpdate = true;
    }
  }

  dispose(): void {
    for (const texture of this.textures) texture.dispose();
    for (const { mesh } of this.placed) {
      mesh.geometry.dispose();
      for (const material of [mesh.material].flat()) material.dispose();
    }
  }
}
