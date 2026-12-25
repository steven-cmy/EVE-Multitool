interface Spot {
  x: number;
  y: number;
  z: number;
}
const STEPS = 20;
/** 弧顶离直线多远，占两点距离的几成 */
const BULGE = 0.2;

/** 两点之间的一段弧：2D 往旁边弯，3D 往上弯。两头对调时是同一条 */
export function arcPoints(a: Spot, b: Spot, up: boolean): [number, number, number][] {
  const [from, to] = a.x < b.x || (a.x === b.x && a.y <= b.y) ? [a, b] : [b, a];
  const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z];
  const [sx, sy] = up ? [0, Math.hypot(dx, dy, dz) * BULGE] : [-dy * BULGE, dx * BULGE];
  return Array.from({ length: STEPS + 1 }, (_, index) => {
    const t = index / STEPS;
    const lift = 4 * t * (1 - t);
    return [from.x + dx * t + sx * lift, from.y + dy * t + sy * lift, from.z + dz * t];
  });
}
