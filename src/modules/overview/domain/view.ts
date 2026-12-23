import { screenY, type SampleObject, type Vec3 } from './samples';

/**
 * 太空画面的视角：镜头绕着自己的舰船转，舰船在画面正中。
 * 示例对象给的是起始画面里的位置和距离，这里先反推出它们在太空里的位置，再按转过的角度投影。
 * 方向、速度和俯仰范围跟星图一致（近处的对象跟着鼠标走，俯仰最多到正上方和正下方）。
 */

export interface ViewAngle {
  /** 弧度 */
  yaw: number;
  pitch: number;
}
export interface ViewSize {
  width: number;
  height: number;
}
/** 画面里的位置（百分比） */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** 稍微俯视，和游戏里跟在舰船后上方的习惯视角差不多 */
export const START_ANGLE: ViewAngle = { yaw: 0, pitch: 0.35 };
/** 镜头到自己舰船的距离（米） */
const CAMERA_DISTANCE = 60_000;
/** 这个距离以内的对象围在自己舰船四周；更远的（行星、远处的星门）按真实距离，转到背后就看不到 */
const AROUND = 150_000;
/**
 * 画出来的远近：把 0～150 公里压到 0～23 公里，越远仍然越远。
 * 按真实距离画的话，会战一转就散到画面外了；列表和文字里的距离不受影响。
 */
const drawnDistance = (meters: number) =>
  meters > AROUND ? meters : (25_000 * meters) / (meters + 15_000);
const NEAR = CAMERA_DISTANCE * 0.1;
const HALF_FOV = (35 / 2) * (Math.PI / 180);
const RADIANS_PER_PIXEL = 0.006;

const focal = (size: ViewSize) => size.height / 2 / Math.tan(HALF_FOV);

const axes = ({ yaw, pitch }: ViewAngle): { right: Vec3; up: Vec3; forward: Vec3 } => {
  const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  return {
    right: [-cy, 0, sy],
    up: [sy * sp, cp, cy * sp],
    forward: [sy * cp, -sp, cy * cp],
  };
};
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const turn = (angle: ViewAngle, dx: number, dy: number): ViewAngle => ({
  yaw: (angle.yaw - dx * RADIANS_PER_PIXEL) % (Math.PI * 2),
  pitch: Math.min(Math.PI / 2, Math.max(-Math.PI / 2, angle.pitch + dy * RADIANS_PER_PIXEL)),
});

/** 同一个画面位置和距离有两种可能：自己舰船的前面或后面。同军团的放在同一边，舰队才不会被拆开 */
const inFront = (object: SampleObject) => {
  let sum = 0;
  for (const letter of object.corporation ?? object.id) sum += letter.charCodeAt(0);
  return sum % 2 === 0;
};

const fromStartView = ([x, y, z]: Vec3): Vec3 => {
  const { right, up, forward } = axes(START_ANGLE);
  return [0, 1, 2].map((i) => right[i]! * x + up[i]! * y + forward[i]! * z) as unknown as Vec3;
};

/** 对象相对自己舰船的位置（米）：起始视角下正好落在给定的画面位置，远近按 drawnDistance */
export function placeInSpace(object: SampleObject, size: ViewSize): Vec3 {
  if (object.place) {
    // 窄屏上整体缩小，形状不变
    const scale = Math.min(1, size.width / size.height);
    const [x, y, z] = object.place;
    return fromStartView([x * scale, y * scale, z * scale]);
  }
  const f = focal(size);
  const dx = ((object.x / 100 - 0.5) * size.width) / f;
  const dy = ((0.5 - screenY(object.y) / 100) * size.height) / f;
  const a = dx * dx + dy * dy + 1;
  const radius = drawnDistance(object.distance);
  // 视线上离舰船 radius 米的点；离得太近、视线够不着时取视线上最近的点
  const room = CAMERA_DISTANCE ** 2 - a * (CAMERA_DISTANCE ** 2 - radius ** 2);
  const half = Math.sqrt(Math.max(0, room));
  const near = (CAMERA_DISTANCE - half) / a;
  const depth = inFront(object) && near > NEAR * 2 ? near : (CAMERA_DISTANCE + half) / a;
  return fromStartView([dx * depth, dy * depth, depth - CAMERA_DISTANCE]);
}

/** 返回投影函数；转到镜头后面的没有画面位置 */
export function projector(
  angle: ViewAngle,
  size: ViewSize,
): (point: Vec3) => ScreenPoint | undefined {
  const { right, up, forward } = axes(angle);
  const f = focal(size);
  return (point) => {
    const depth = dot(point, forward) + CAMERA_DISTANCE;
    if (depth < NEAR) return undefined;
    return {
      x: 50 + ((dot(point, right) * f) / depth / size.width) * 100,
      y: 50 - ((dot(point, up) * f) / depth / size.height) * 100,
    };
  };
}
