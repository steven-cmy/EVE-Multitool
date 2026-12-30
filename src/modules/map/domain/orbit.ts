/**
 * 星系内地图的几何（纯函数）。坐标用 SDE 的星系坐标：原点是恒星，单位米，+X 向西、+Y 向上、+Z 向北。
 * 全程双精度：从几千公里的卫星轨道到几十亿公里的星系，单精度不够用。
 * 坐标方向和轨道算法见 https://developers.eveonline.com/docs/guides/map-data/#solarsystem
 */
export type Vec3 = readonly [number, number, number];

export const METERS_PER_AU = 149_597_870_700;

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const distance = (a: Vec3, b: Vec3): number => length(subtract(a, b));

export interface Camera {
  target: Vec3;
  /** 绕 Y 轴的方位角，0 时北朝上 */
  yaw: number;
  /** 仰角：π/2 是从正上方俯视 */
  pitch: number;
  /** 到目标点的距离（米） */
  distance: number;
  /** 0 是普通的透视，1 是正交：高低不影响画面上的位置和大小；中间是过渡。不给时是 0 */
  flat?: number;
}

export interface Viewport {
  width: number;
  height: number;
}

const HALF_FOV = (35 / 2) * (Math.PI / 180);

/** 焦距：深度为 d 的物体，1 米对应 focal / d 个像素 */
export const focalLength = (view: Viewport): number => view.height / 2 / Math.tan(HALF_FOV);

/** 相机的右、上、前三个方向（星系坐标） */
export const cameraAxes = ({ yaw, pitch }: Camera): { right: Vec3; up: Vec3; forward: Vec3 } => {
  const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  return {
    right: [-cy, 0, sy],
    up: [sy * sp, cp, cy * sp],
    forward: [sy * cp, -sp, cy * cp],
  };
};

/** 罗盘：北方在画面上偏离正上方多少度，顺时针，-180 到 180 */
export const compassTurn = ({ yaw }: Camera): number =>
  (Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 180) / Math.PI;

/**
 * 相机坐标：x 向右、y 向上、z 是投影用的深度。`flat` 越大，离焦点的远近影响越小，等于镜头退远、
 * 视角收窄；焦点处的比例始终不变。前后次序要用 depthIn
 */
export const toCamera = (camera: Camera): ((point: Vec3) => Vec3) => {
  const { right, up, forward } = cameraAxes(camera);
  const deep = 1 - (camera.flat ?? 0);
  return (point) => {
    const p = subtract(point, camera.target);
    return [dot(p, right), dot(p, up), deep * dot(p, forward) + camera.distance];
  };
};

/** 一点真正离镜头多深，正交时也分得出谁在上面 */
export const depthIn = (camera: Camera): ((point: Vec3) => number) => {
  const { forward } = cameraAxes(camera);
  return (point) => dot(subtract(point, camera.target), forward) + camera.distance;
};

/** 正交时三维镜头的视角收到多窄：再窄显卡的单精度就不够用，这时和真正的正交差不到 0.1 像素 */
const NARROWEST = 2e-3;
/** 画模型的视角是平时的几成 */
export const narrowOf = ({ flat = 0 }: Camera): number => Math.max(1 - flat, NARROWEST);
/** 画模型用的焦距：同一个镜头，退远了多少焦距就长多少 */
export const lensOf = (camera: Camera, view: Viewport): number =>
  focalLength(view) / narrowOf(camera);

/** 相机坐标 → 画布像素；调用前要保证深度大于 0 */
export const toScreen = (p: Vec3, view: Viewport): [number, number] => {
  const k = focalLength(view) / p[2];
  return [view.width / 2 + p[0] * k, view.height / 2 - p[1] * k];
};

/** 把线段裁到近裁剪面之前；全在后面返回 undefined */
export const clipNear = (a: Vec3, b: Vec3, near: number): [Vec3, Vec3] | undefined => {
  if (a[2] < near && b[2] < near) return undefined;
  if (a[2] >= near && b[2] >= near) return [a, b];
  const cut = add(a, scale(subtract(b, a), (near - a[2]) / (b[2] - a[2])));
  return a[2] < near ? [cut, b] : [a, cut];
};

/** 线段和画面（四周放宽 margin 像素）有没有可能相交：放大后轨道的大部分都在很远的画面外 */
export const mayCross = (
  a: readonly [number, number],
  b: readonly [number, number],
  view: Viewport,
  margin = 50,
): boolean =>
  Math.max(a[0], b[0]) >= -margin &&
  Math.min(a[0], b[0]) <= view.width + margin &&
  Math.max(a[1], b[1]) >= -margin &&
  Math.min(a[1], b[1]) <= view.height + margin;

const ORBIT_STEPS = 160;
/** 采样角度的幂次：越靠近天体越密，放大到天体旁边时轨道仍然穿过它 */
const ORBIT_POWER = 5;

/**
 * 轨道圆（EVE 的轨道都是正圆）。圆先平放在 X-Z 平面，再用最短弧旋转把 (-1, 0, 0) 转到天体方向，
 * 倾角和游戏内地图一致。返回的折线首尾相接，正中间的点就是天体的位置。
 */
export function orbitPath(center: Vec3, body: Vec3): Vec3[] {
  const offset = subtract(body, center);
  const radius = length(offset);
  if (!radius) return [];
  const u = scale(offset, 1 / radius);
  // (0, 0, 1) 按同一个旋转转过去；天体正好在 +X 方向时旋转轴不唯一，圆仍取水平的
  const k = 1 - u[0];
  const v: Vec3 = k > 1e-9 ? subtract([0, 0, 1], scale(add([-1, 0, 0], u), u[2] / k)) : [0, 0, 1];
  const points: Vec3[] = [];
  for (let i = -ORBIT_STEPS; i <= ORBIT_STEPS; i++) {
    const angle = Math.sign(i) * Math.PI * Math.abs(i / ORBIT_STEPS) ** ORBIT_POWER;
    points.push(
      i === 0
        ? body
        : add(center, add(scale(u, radius * Math.cos(angle)), scale(v, radius * Math.sin(angle)))),
    );
  }
  return points;
}

/** 距离文字：0.1 AU 以上用 AU，近的用公里，和游戏一样 */
export const formatDistance = (meters: number, locale?: string): string => {
  const number = (value: number, digits: number) =>
    value.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (meters >= 0.1 * METERS_PER_AU) return `${number(meters / METERS_PER_AU, 2)} AU`;
  return `${number(meters / 1000, meters < 10_000 ? 1 : 0)} km`;
};
