/** 恒星的光被行星、卫星挡掉多少（纯函数）。恒星在原点，单位都是米 */
import type { Vec3 } from '@/shared/orbit/camera';

export interface Blocker {
  position: Vec3;
  radius: number;
}

/** 从 `at` 看，恒星圆盘露出的面积比例：0 全挡住，1 全露出 */
export function sunShare(
  at: Vec3,
  starRadius: number | undefined,
  blockers: readonly Blocker[],
): number {
  const far = Math.hypot(...at);
  if (!far || !starRadius) return 1;
  const sun = Math.asin(Math.min(1, starRadius / far));
  let share = 1;
  for (const { position, radius } of blockers) {
    const to = [position[0] - at[0], position[1] - at[1], position[2] - at[2]] as const;
    const gap = Math.hypot(...to);
    // 不在 at 和恒星之间的、贴在里面的，不算
    if (gap <= radius || gap >= far) continue;
    const cos = -(to[0] * at[0] + to[1] * at[1] + to[2] * at[2]) / gap / far;
    if (cos <= 0) continue;
    const ball = Math.asin(radius / gap);
    const apart = Math.acos(Math.min(1, cos));
    share = Math.min(share, 1 - covered(sun, ball, apart));
  }
  return share;
}

/** 半径 a 的圆被半径 b、圆心隔 d 的圆盖住多少，0 到 1 */
export function covered(a: number, b: number, d: number): number {
  if (d >= a + b) return 0;
  if (d <= Math.abs(a - b)) return b >= a ? 1 : (b / a) ** 2;
  const part = (r: number, s: number) => {
    const cos = Math.max(-1, Math.min(1, (d * d + r * r - s * s) / (2 * d * r)));
    const angle = Math.acos(cos);
    return r * r * (angle - Math.sin(angle) * cos);
  };
  return (part(a, b) + part(b, a)) / (Math.PI * a * a);
}
