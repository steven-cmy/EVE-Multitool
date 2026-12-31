/** 3D 里点罗盘以后镜头绕着焦点转到哪里（纯函数）。`offset`：镜头在焦点的哪边，+Y 向上 */
import { length, type Vec3 } from '@/shared/orbit/camera';

/** 离正上方差这么一点（弧度），才分得出哪边朝上，画面不会翻过去 */
const TILT = 1e-3;

/** 转回北朝上，俯仰和远近不变 */
export const northUp = ([x, y, z]: Vec3): Vec3 => [0, y, Math.hypot(x, z)];

/** 转到正上方，北朝上，远近不变 */
export const fromAbove = (offset: Vec3): Vec3 => {
  const long = length(offset);
  return [0, long * Math.cos(TILT), long * Math.sin(TILT)];
};
