/**
 * 恒星的光晕和镜头光条，直接画在地图的画布上，不下载东西。
 * 光条的方向照客户端 res:/fisfx/lensflare/ 里每种恒星的文件；宽窄和深浅对照游戏截图调过。
 */
import type { Spot } from '../domain/gateLines';

/** 光条是竖的：白太阳 */
const UPRIGHT: ReadonlySet<number> = new Set([10, 45035]);
/** 横竖都有 */
const CROSSED: ReadonlySet<number> = new Set([78350]);

/** 圆盘的半径到了 `from` 像素开始变淡，`to` 时没有了：游戏里看得出圆盘时光晕就退掉 */
const FADE = { from: 8, to: 30 };
/** 光晕的半径、光条的半长（像素）；画布小的时候光条最多占宽的这一份 */
const HALO = 90;
const STREAK = { long: 420, share: 0.4, thin: 5, faint: 14 };

/** 恒星出了画布这么远（像素），光晕才完全没有 */
export const FLARE_EDGE = 150;

/** 光晕画多亮，0 到 1 */
export const flareLevel = (radius: number): number =>
  Math.max(0, Math.min(1, (FADE.to - radius) / (FADE.to - FADE.from)));

export const streaksOf = (typeID: number): readonly ('across' | 'upright')[] =>
  CROSSED.has(typeID) ? ['across', 'upright'] : UPRIGHT.has(typeID) ? ['upright'] : ['across'];

/** 被前面的球挡住了多少：恒星的中心在球里面就全挡住，球边上 `soft` 像素内渐变 */
export function openShare(
  at: Spot,
  balls: readonly { x: number; y: number; size: number }[],
  soft = 6,
): number {
  return balls.reduce((share, { x, y, size }) => {
    const outside = Math.hypot(at[0] - x, at[1] - y) - size;
    return share * Math.max(0, Math.min(1, outside / soft + 0.5));
  }, 1);
}

const alpha = (value: number) =>
  Math.round(Math.max(0, Math.min(1, value)) * 255)
    .toString(16)
    .padStart(2, '0');

/** 中间亮、往外很快变暗的一团，按横竖两个半径压扁 */
function spot(
  c: CanvasRenderingContext2D,
  [x, y]: Spot,
  wide: number,
  high: number,
  color: string,
  level: number,
): void {
  c.save();
  c.translate(x, y);
  c.scale(wide, high);
  const light = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  for (const at of [0, 0.08, 0.2, 0.4, 0.65, 1]) {
    light.addColorStop(at, color + alpha(level * (1 - at) ** 3));
  }
  c.fillStyle = light;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}

/**
 * @param color 恒星的颜色，#rrggbb
 * @param level 整体多亮，0 到 1
 * @param width 画布的宽
 */
export function drawFlare(
  c: CanvasRenderingContext2D,
  at: Spot,
  color: string,
  typeID: number,
  level: number,
  width: number,
): void {
  if (level <= 0) return;
  const long = Math.min(STREAK.long, width * STREAK.share);
  c.save();
  c.globalCompositeOperation = 'lighter';
  spot(c, at, HALO, HALO, color, 0.55 * level);
  spot(c, at, HALO * 0.3, HALO * 0.3, '#ffffff', 0.9 * level);
  for (const way of streaksOf(typeID)) {
    const put = (length: number, thick: number, tint: string, strength: number) =>
      way === 'across'
        ? spot(c, at, length, thick, tint, strength)
        : spot(c, at, thick, length, tint, strength);
    put(long, STREAK.faint, color, 0.35 * level);
    put(long, STREAK.thin, color, 0.7 * level);
    put(long * 0.3, STREAK.thin * 0.8, '#ffffff', 0.7 * level);
  }
  c.restore();
}
