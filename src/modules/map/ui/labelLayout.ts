/** 星图文字的排布（纯函数）：按优先顺序逐个放，和已经放下的重叠就换位置，都放不下就不显示 */
export type LabelPlacement = 'center' | 'below' | 'above' | 'right';

export interface LabelBox {
  x: number;
  y: number;
  width: number;
  height: number;
  /** 依次尝试的位置 */
  places: readonly LabelPlacement[];
  /** 离点的中心多远；点画得比平常大时给 */
  gap?: number;
  /** 一定要显示：没有空位时放在第一个位置 */
  forced?: boolean;
  /** 不能压在圆上 */
  clear?: boolean;
}

export type LabelArea = [left: number, top: number, right: number, bottom: number];

export interface PlacedLabel {
  index: number;
  left: number;
  top: number;
}

/** 文字和星系圆点之间的距离、文字之间至少留的空隙 */
const DOT_GAP = 7;
const GAP = 3;

const corner = (box: LabelBox, place: LabelPlacement): [left: number, top: number] => {
  const gap = box.gap ?? DOT_GAP;
  if (place === 'right') return [box.x + gap + 1, box.y - box.height / 2];
  const left = box.x - box.width / 2;
  if (place === 'center') return [left, box.y - box.height / 2];
  return [left, place === 'below' ? box.y + gap : box.y - gap - box.height];
};

/** 3D 里文字离镜头多远就多暗；和焦点一样近的不变暗，最远的也还看得见 */
export const distanceFade = (distance: number, focus: number): number =>
  Math.max(0.18, Math.min(1, (1.1 * focus) / distance) ** 1.5);

/** 地标名称随缩放淡出：`zoom` 是一光年多少像素 */
export const landmarkFade = (zoom: number): number => Math.min(1, Math.max(0, (zoom - 3) / 4));

/** `discs`：画面里的圆，标了 clear 的文字要避开 */
export function layoutLabels(
  boxes: Iterable<LabelBox>,
  limit: number,
  discs: readonly LabelArea[] = [],
): PlacedLabel[] {
  const placed: PlacedLabel[] = [];
  const taken: LabelArea[] = [];
  let index = -1;
  for (const box of boxes) {
    index++;
    if (placed.length >= limit) break;
    let spot: [number, number] | undefined;
    for (const place of box.places) {
      const [left, top] = corner(box, place);
      const free = (t: LabelArea) =>
        left >= t[2] + GAP ||
        left + box.width + GAP <= t[0] ||
        top >= t[3] ||
        top + box.height <= t[1];
      if (taken.every(free) && (!box.clear || discs.every(free))) {
        spot = [left, top];
        break;
      }
    }
    if (!spot && box.forced) spot = corner(box, box.places[0]!);
    if (!spot) continue;
    placed.push({ index, left: spot[0], top: spot[1] });
    taken.push([spot[0], spot[1], spot[0] + box.width, spot[1] + box.height]);
  }
  return placed;
}
