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
 */
export function stackBodies<T extends PlacedBody>(items: readonly T[], first?: number): T[][] {
  const rank = ({ body }: T) => (body.id === first ? -1 : BODY_ORDER.indexOf(body.kind));
  const groups: T[][] = [];
  for (const item of [...items].sort((a, b) => rank(a) - rank(b) || a.body.id - b.body.id)) {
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
  return groups;
}
