/** 把地图的镜头搬到模型旁边：模型里一个像素多长，镜头离它多远 */
import { Matrix4, type PerspectiveCamera, Quaternion, Vector3 } from 'three';

type Vec3 = readonly [number, number, number];

export interface SimplePose {
  right: Vec3;
  up: Vec3;
  /** 朝向观察者 */
  toward: Vec3;
}

export interface Framed {
  /** 中心在画面里的位置和半径，像素 */
  x: number;
  y: number;
  radius: number;
  /** 半径在模型里是多长 */
  extent: number;
}

/** 画的范围比半径大多少：有的模型伸出去一截 */
const MARGIN = 1.8;
/** 光束和光晕伸得比模型远 */
const LIT_MARGIN = 2.5;

export interface Region {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 只画看得见的那一块；不在画面里时是 undefined */
export function regionOf(
  view: { width: number; height: number },
  { x, y, radius, extent }: Framed,
  focal: number,
  lit: boolean,
  /** 放着的特效伸到半径的几倍 */
  wide = 0,
): Region | undefined {
  // 离得很近时，透视会让近的一端超出去很多
  const near = (extent / radius) * focal < extent * Math.max(3, wide * 1.5);
  const reach = near ? Infinity : radius * Math.max(lit ? LIT_MARGIN : MARGIN, wide);
  const [left, top] = [Math.max(0, Math.floor(x - reach)), Math.max(0, Math.floor(y - reach))];
  const width = Math.min(view.width, Math.ceil(x + reach)) - left;
  const height = Math.min(view.height, Math.ceil(y + reach)) - top;
  return width > 0 && height > 0 ? { left, top, width, height } : undefined;
}

/** @param focal 焦距：深度为 d 的物体，一米对应 focal / d 个像素 */
export function placeCamera(
  camera: PerspectiveCamera,
  view: { width: number; height: number },
  { left, top, width, height }: Region,
  pose: SimplePose,
  { x, y, radius, extent }: Framed,
  focal: number,
  wide = 0,
): void {
  const [right, up, toward] = [pose.right, pose.up, pose.toward].map((v) => new Vector3(...v)) as [
    Vector3,
    Vector3,
    Vector3,
  ];
  const unit = extent / radius;
  const depth = unit * focal;
  camera.fov = (Math.atan(view.height / 2 / focal) * 360) / Math.PI;
  camera.aspect = view.width / view.height;
  camera.position
    .copy(toward)
    .multiplyScalar(depth)
    .addScaledVector(right, -(x - view.width / 2) * unit)
    .addScaledVector(up, (y - view.height / 2) * unit);
  camera.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(right, up, toward));
  const thick = extent * Math.max(8, wide * 1.5);
  camera.near = Math.max(depth - thick, depth * 0.02);
  camera.far = depth + thick;
  // 会顺带更新投影矩阵
  camera.setViewOffset(view.width, view.height, left, top, width, height);
  camera.updateMatrixWorld(true);
}

/** 模型转了这么多，等于镜头反着转：特效的着色器只认没转过的模型 */
export function turned(
  pose: SimplePose,
  light: Vec3,
  rotation: readonly [number, number, number, number],
): { pose: SimplePose; light: Vec3 } {
  const back = new Quaternion(...rotation).invert();
  const turn = (v: Vec3) => new Vector3(...v).applyQuaternion(back).toArray();
  return {
    pose: { right: turn(pose.right), up: turn(pose.up), toward: turn(pose.toward) },
    light: turn(light),
  };
}
