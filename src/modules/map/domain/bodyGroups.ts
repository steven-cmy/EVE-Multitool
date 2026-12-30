import { distance } from '@/shared/orbit/camera';
import type { BodyKind, SystemBody } from './systemBodies';

/** 叠在一起时谁在最上面，名称放不下时谁先写 */
export const BODY_ORDER: readonly BodyKind[] = [
  'star',
  'effect',
  'planet',
  'station',
  'gate',
  'belt',
  'moon',
];
/** 图标中心离得比这近（像素）就合成一处 */
export const STACK_RADIUS = 13;

/** 图标的大小（像素）；离得比这近就互相盖住 */
export const ICON_SIZE = 16;

/**
 * 每颗行星的卫星图标之间一般隔多远（米）：各颗卫星到最近的卫星或行星的距离，取中间的一个。
 * 用真实距离，不用画面上的，旋转时才不会忽隐忽现
 */
export function moonGaps(bodies: readonly SystemBody[]): Map<number, number> {
  const gaps = new Map<number, number>();
  for (const planet of bodies) {
    if (planet.kind !== 'planet') continue;
    const moons = bodies.filter(({ kind, parentID }) => kind === 'moon' && parentID === planet.id);
    if (!moons.length) continue;
    const near = moons.map((moon) =>
      Math.min(
        ...[planet, ...moons]
          .filter((other) => other !== moon)
          .map((other) => distance(other.position, moon.position)),
      ),
    );
    gaps.set(planet.id, near.sort((a, b) => a - b)[Math.floor(near.length / 2)]!);
  }
  return gaps;
}

export interface PlacedBody {
  body: SystemBody;
  x: number;
  y: number;
  /** 球体在画面上的半径（像素） */
  size: number;
}

/**
 * 把画面上叠在一起的实体合成一处，和游戏里一样；放大后离得远了就自己分开。
 * 每组第一个是画出来的：`first`（选中的）优先，其次按种类。已经放大成球的不收别的图标。
 * 结果只和画面位置有关，不随深度变，旋转时不会来回跳。
 * `folded`：不单独画的卫星，排在所属行星那一处的最后；行星不在画面上的不出现。
 */
export function stackBodies<T extends PlacedBody>(
  items: readonly T[],
  first?: number,
  folded?: (item: T) => boolean,
): T[][] {
  const rank = ({ body }: T) => (body.id === first ? -1 : BODY_ORDER.indexOf(body.kind));
  const groups: T[][] = [];
  const sorted = [...items].sort((a, b) => rank(a) - rank(b) || a.body.id - b.body.id);
  const hidden = folded ? sorted.filter(folded) : [];
  for (const item of sorted) {
    if (hidden.includes(item)) continue;
    let nearest: T[] | undefined;
    let least = STACK_RADIUS;
    if (item.size <= STACK_RADIUS) {
      for (const group of groups) {
        const lead = group[0]!;
        const gap = Math.hypot(lead.x - item.x, lead.y - item.y);
        if (lead.size <= STACK_RADIUS && gap < least) {
          least = gap;
          nearest = group;
        }
      }
    }
    if (nearest) nearest.push(item);
    else groups.push([item]);
  }
  const home = new Map(groups.flatMap((group) => group.map(({ body }) => [body.id, group])));
  for (const item of hidden) home.get(item.body.parentID ?? 0)?.push(item);
  return groups;
}
