/** 速度和角度圆盘的换算；取值和 PyFa 一致：0° 朝右，逆时针为正，-180° 到 180° */

export interface DialValue {
  angle: number;
  /** 百分比，0–100 */
  speed: number;
}

/** 任意角度换到 -180（不含）到 180 */
export const normalizeAngle = (angle: number): number => {
  const turned = ((angle % 360) + 360) % 360;
  return turned > 180 ? turned - 360 : turned;
};

/** 指针位置换成角度和速度；坐标以圆心为原点、半径为 1、y 朝上 */
export function dialFromPoint(x: number, y: number, snap: boolean, previous: DialValue): DialValue {
  const length = Math.min(1, Math.hypot(x, y));
  // 正好在圆心上没有方向，保留原来的角度
  const angle = length < 0.01 ? previous.angle : (Math.atan2(y, x) * 180) / Math.PI;
  return snap
    ? {
        angle: normalizeAngle(Math.round(angle / 15) * 15),
        // 向下取整，容易点到 0；点在圆外仍是 100%
        speed: Math.floor((length * 100) / 5 + 1e-9) * 5,
      }
    : { angle: normalizeAngle(Math.round(angle)), speed: Math.round(length * 100) };
}

/** 加减一步，并对齐到步长的整数倍 */
const step = (value: number, by: number): number => {
  const size = Math.abs(by);
  const ratio = value / size;
  return (by > 0 ? Math.floor(ratio + 1e-9) + 1 : Math.ceil(ratio - 1e-9) - 1) * size;
};
export const nudgeAngle = (angle: number, by: number): number => normalizeAngle(step(angle, by));
export const nudgeSpeed = (speed: number, by: number): number =>
  Math.min(100, Math.max(0, step(speed, by)));
