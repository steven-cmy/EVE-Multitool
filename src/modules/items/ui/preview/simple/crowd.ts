/** 一个场景里摆很多个模型，一次画完：前后遮挡按深度算，同一种的一起画 */
import {
  type BufferGeometry,
  DetachedBindMode,
  InstancedMesh,
  type Material,
  Matrix4,
  type Mesh,
  type PerspectiveCamera,
  Quaternion,
  SkinnedMesh,
  Sphere,
  Vector3,
} from 'three';
import type { SimplePose } from './view';

type Vec3 = readonly [number, number, number];

export interface CrowdItem {
  id: number;
  graphicID: number;
  /** 在哪里：相对镜头看着的那一点，米 */
  at: Vec3;
  rotation: readonly [number, number, number, number];
  /** 半径：画面上多少像素，模型里多少米 */
  radius: number;
  extent: number;
}

/** 整张画面的镜头 */
export interface CrowdView {
  width: number;
  height: number;
  /** 见 camera.ts 的 lensOf 和 narrowOf */
  focal: number;
  lens: number;
  /** 镜头离看着的那一点多远（米）：按平时的视角算 */
  distance: number;
}

/** 看着的那一点在原点。近处离镜头不到这么几成的不画，和画布上的图标一样 */
const NEAR = 0.02;

/** @param reach 最远的东西离原点多远 */
export function placeWide(
  camera: PerspectiveCamera,
  { width, height, focal, lens, distance }: CrowdView,
  { right, up, toward }: SimplePose,
  reach: number,
): void {
  // 视角收窄了多少，镜头就退远多少
  const depth = distance / lens;
  camera.clearViewOffset();
  camera.fov = (Math.atan(height / 2 / focal) * 360) / Math.PI;
  camera.aspect = width / height;
  camera.position.set(...toward).multiplyScalar(depth);
  camera.quaternion.setFromRotationMatrix(
    new Matrix4().makeBasis(new Vector3(...right), new Vector3(...up), new Vector3(...toward)),
  );
  camera.near = Math.max(depth * NEAR, depth - reach);
  camera.far = Math.max(camera.near * 2, depth + reach);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

const ONE = new Vector3(1, 1, 1);
const [spot, turn, place] = [new Vector3(), new Quaternion(), new Matrix4()];
const placeOf = ({ at, rotation }: CrowdItem): Matrix4 =>
  place.compose(spot.set(...at), turn.set(...rotation), ONE);

/** 特效的着色器只认没转过的模型：不摆模型，把镜头换到模型自己的坐标里，深度不变 */
export function seenFrom(camera: PerspectiveCamera, item: CrowdItem): PerspectiveCamera {
  const seen = camera.clone();
  const back = placeOf(item).clone().invert();
  seen.position.applyMatrix4(back);
  seen.quaternion.premultiply(new Quaternion().setFromRotationMatrix(back));
  seen.updateMatrixWorld(true);
  return seen;
}

/** 没有骨骼的一种模型：一次画出全部 */
export class Copies {
  private mesh?: InstancedMesh;

  show(geometry: BufferGeometry, materials: Material[], items: readonly CrowdItem[]): Mesh {
    let { mesh } = this;
    const room = mesh?.instanceMatrix.count ?? 0;
    if (mesh?.geometry !== geometry || mesh.material !== materials || room < items.length) {
      this.dispose();
      mesh = new InstancedMesh(geometry, materials, Math.max(8, items.length * 2));
      // 有没有在画面里由地图判断；边界要跟着位置变，不让它算
      mesh.frustumCulled = false;
      mesh.boundingSphere = new Sphere();
      this.mesh = mesh;
    }
    items.forEach((item, i) => mesh!.setMatrixAt(i, placeOf(item)));
    mesh!.count = items.length;
    mesh!.instanceMatrix.needsUpdate = true;
    return mesh!;
  }

  dispose(): void {
    this.mesh?.dispose();
    this.mesh = undefined;
  }
}

/** 带骨骼的一种模型：共用一副骨架，姿势都一样 */
export function posed(mesh: Mesh, items: readonly CrowdItem[]): Mesh[] {
  return items.map((item) => {
    let copy = mesh;
    if (mesh instanceof SkinnedMesh) {
      copy = new SkinnedMesh(mesh.geometry, mesh.material);
      (copy as SkinnedMesh).bindMode = DetachedBindMode;
      (copy as SkinnedMesh).bind(mesh.skeleton, new Matrix4());
      (copy as SkinnedMesh).boundingSphere = new Sphere();
    } else copy = mesh.clone();
    copy.frustumCulled = false;
    copy.position.set(...item.at);
    copy.quaternion.set(...item.rotation);
    return copy;
  });
}
