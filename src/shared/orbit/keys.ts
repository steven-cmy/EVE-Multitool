/** 图获得焦点后的按键：方向键旋转（二维是平移），加减号缩放。星图、星系内地图和模型预览共用 */
export type MapKey = { move: readonly [dx: number, dy: number] } | { zoom: number };

const ARROWS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** `zoom` 小于 1 是靠近。和浏览器快捷键（Ctrl 加减号等）重叠的不处理 */
export function mapKey(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>,
): MapKey | undefined {
  if (event.ctrlKey || event.metaKey || event.altKey) return undefined;
  const move = ARROWS[event.key];
  if (move) return { move };
  if (event.key === '+' || event.key === '=') return { zoom: 0.75 };
  if (event.key === '-') return { zoom: 1 / 0.75 };
  return undefined;
}
/** 按一次方向键：旋转相当于拖动多少像素，平移移动多少像素 */
export const KEY_TURN = 20;
export const KEY_PAN = 60;
