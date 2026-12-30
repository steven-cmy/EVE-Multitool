import {
  add,
  type Camera,
  cameraAxes,
  distance,
  dot,
  focalLength,
  scale,
  subtract,
  type Vec3,
  type Viewport,
} from '@/shared/orbit/camera';
import { type Kind, type Room, thingsIn } from './data';

/** 总览里两间隔多远、一间画多大（和单间一样用米，随便取的） */
export const CELL = 100_000;
export const RING = 34_000;
/** 落点的圈：EVE 大学 wiki 写跃迁和过门会落在 2.5 公里内 */
export const LANDING_RADIUS = 2500;
/** 刷新区也统一画这么大，只是示意 */
export const SPAWN_RADIUS = 2500;

/** 取景时算数的；普通建筑和云常常摆得很远 */
const FRAMED: ReadonlySet<Kind> = new Set(['gate', 'spawn', 'sentry', 'box', 'boss', 'ore']);
/** 再小的房间也按这么大取景 */
export const LEAST = 8000;
/** 个别摆得很远的不管 */
const KEEP = 0.96;

export interface Frame {
  center: Vec3;
  radius: number;
}

const middle = (points: readonly Vec3[]): Vec3 =>
  [0, 1, 2].map((axis) => {
    const values = points.map((point) => point[axis]!);
    return (Math.min(...values) + Math.max(...values)) / 2;
  }) as unknown as Vec3;

/** 把这些点都放进画面 */
export function frameOf(points: readonly Vec3[], least: number): Frame {
  if (!points.length) return { center: [0, 0, 0], radius: least };
  const center = middle(points);
  return { center, radius: Math.max(least, ...points.map((point) => distance(point, center))) };
}

/** 打开一间时要放进画面的：落点和要紧的东西；这些都没有时才看建筑 */
export function framed(room: Room): Vec3[] {
  const things = thingsIn(room);
  const near = things.filter(({ kind }) => FRAMED.has(kind));
  const from = room.landing?.at ?? [0, 0, 0];
  const points = (near.length ? near : things)
    .map(({ at }) => at)
    .sort((a, b) => distance(a, from) - distance(b, from));
  const kept = points.slice(0, Math.max(8, Math.ceil(points.length * KEEP)));
  return room.landing ? [from, ...kept] : kept;
}
export const roomFrame = (room: Room): Frame => frameOf(framed(room), LEAST);

/** 总览里每一间的中心。上下的层次每高一层往旁边错开一点，俯视时不会正好叠在一起 */
const LAYER = 0.6;
const SKEW = [0.37, 0.21] as const;
export const roomPlaces = (rooms: readonly Room[]): Vec3[] =>
  rooms.map(({ spot: [x, y, z] }) => [
    (x + y * SKEW[0]) * CELL,
    y * LAYER * CELL,
    (z + y * SKEW[1]) * CELL,
  ]);

const TURNS = 24;
/** 从哪个方向看，各间的圈最不会挡在一起；都一样时离 `yaw` 最近的 */
export function clearYaw(places: readonly Vec3[], { yaw, pitch }: Pick<Camera, 'yaw' | 'pitch'>) {
  let best = { yaw, gap: -1 };
  for (let i = 0; i < TURNS; i++) {
    // 0、+1、-1、+2、-2……
    const turned = yaw + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI * 2) / TURNS;
    const { right, up } = cameraAxes({ target: [0, 0, 0], yaw: turned, pitch, distance: 1 });
    let gap = 1.2;
    places.forEach((a, k) => {
      for (const b of places.slice(k + 1)) {
        const way = subtract(b, a);
        // 平放的圈看起来是扁的
        const flat = Math.hypot(dot(way, right), dot(way, up) / Math.sin(pitch));
        gap = Math.min(gap, flat / (2 * RING));
      }
    });
    if (gap > best.gap + 1e-6) best = { yaw: turned, gap };
  }
  return best.yaw;
}

/** 从这个角度看，正好放下这些点的镜头；`margin` 是每个点四周留多少（米） */
export function fitCamera(
  points: readonly Vec3[],
  angle: Pick<Camera, 'yaw' | 'pitch' | 'flat'>,
  view: Viewport,
  { margin, least }: { margin: number; least: number },
): Camera {
  const { right, up, forward } = cameraAxes({ target: [0, 0, 0], ...angle, distance: 1 });
  const spans = [right, up, forward].map((axis) => {
    const values = points.map((point) => dot(point, axis));
    return [Math.min(...values), Math.max(...values)] as const;
  });
  const [x, y, z] = spans.map(([low, high]) => (low + high) / 2) as [number, number, number];
  const target = add(add(scale(right, x), scale(up, y)), scale(forward, z));
  const focal = focalLength(view);
  // 上下各留出标题和按钮的一排
  const half = [view.width / 2 - 40, view.height / 2 - 56].map((size) => Math.max(40, size));
  const deep = 1 - (angle.flat ?? 0);
  let far = (least * focal) / Math.min(...half);
  for (const point of points) {
    const way = subtract(point, target);
    const reach = Math.max(
      (Math.abs(dot(way, right)) + margin) / half[0]!,
      (Math.abs(dot(way, up)) + margin) / half[1]!,
    );
    far = Math.max(far, reach * focal - deep * dot(way, forward));
  }
  return { target, ...angle, distance: far };
}

/** 单间里的一点缩小后放进总览里的那个圈 */
export const intoRing = (place: Vec3, { center, radius }: Frame, at: Vec3): Vec3 =>
  add(
    place,
    scale([at[0] - center[0], at[1] - center[1], at[2] - center[2]], (RING * 0.8) / radius),
  );

const STEPS = [5, 10, 20, 25, 50, 100, 200, 250, 500].map((km) => km * 1000);
/** 距离圈的半径（米）：最多五圈，间隔取整 */
export function rangeRings({ center, radius }: Frame, landing: Vec3): number[] {
  const reach = radius + distance(center, landing);
  const step = STEPS.find((value) => reach / value <= 5) ?? STEPS[STEPS.length - 1]!;
  return Array.from({ length: Math.min(5, Math.floor(reach / step)) }, (_, i) => step * (i + 1));
}
