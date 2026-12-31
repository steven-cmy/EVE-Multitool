import { canvasFont } from '@/shared/orbit/canvasFont';
/**
 * 2D 星图放大后的显示方式，和游戏里一样：星系从小点变成同样大小的圆，圆里写数值，
 * 选中的变成菱形，跨星域的连线在星系旁边加箭头。圆由 WebGL 画，数字、菱形和箭头画在这一层。
 */

/** 一光年多少像素时开始变、完全变好；相邻的星系相隔约 0.65 光年 */
const START_ZOOM = 34;
const END_ZOOM = 62;
/** 圆的直径，和外圈比圆大多少（像素） */
export const DISC_SIZE = 24;
export const RIM = 6;
const DISC_COLOR = '#0b0f16';

/** 从小点变成圆变了多少，0 到 1 */
export const discStage = (zoom: number): number => {
  const t = Math.min(1, Math.max(0, (zoom - START_ZOOM) / (END_ZOOM - START_ZOOM)));
  return t * t * (3 - 2 * t);
};

/** 合并后的点比平常大几倍；变成圆以后不再差那么多 */
export const settledGrow = (grow: number, stage: number): number =>
  1 + (grow - 1) * (1 - 0.65 * stage);

export interface Disc {
  x: number;
  y: number;
  /** 圆的半径 */
  radius: number;
  text: string;
  /** 圆的颜色深，数字用白的 */
  dark: boolean;
}
/** 选中的星系 */
export interface Chosen extends Disc {
  color: string;
  outline: string;
}
/** 跨星域的连线从 x、y 往 angle 方向出去 */
export interface Arrow {
  x: number;
  y: number;
  angle: number;
  radius: number;
}

const FONT_SIZE = [11, 11, 11, 10, 8.5];

export class DiscLayer {
  readonly canvas = document.createElement('canvas');
  private context = this.canvas.getContext('2d')!;
  private ratio = 1;
  private blank = true;

  constructor() {
    Object.assign(this.canvas.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
    });
  }

  resize(width: number, height: number, ratio: number) {
    this.ratio = ratio;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.blank = true;
  }

  clear() {
    if (this.blank) return;
    this.context.setTransform(1, 0, 0, 1, 0, 0);
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.blank = true;
  }

  draw(stage: number, discs: readonly Disc[], arrows: readonly Arrow[], chosen?: Chosen) {
    this.clear();
    if (stage <= 0) return;
    this.blank = false;
    const { context } = this;
    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    context.globalAlpha = stage;
    context.fillStyle = '#9a9a9a';
    for (const arrow of arrows) this.arrow(arrow);
    if (chosen) this.diamond(chosen);
    // 圆还小的时候放不下数字
    context.globalAlpha = Math.max(0, stage * 2 - 1);
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    for (const disc of chosen ? [...discs, chosen] : discs) {
      if (!disc.text) continue;
      const size = FONT_SIZE[disc.text.length] ?? 8;
      context.font = canvasFont(`600 ${size}px`);
      context.fillStyle = disc.dark ? '#fff' : '#111';
      context.fillText(disc.text, disc.x, disc.y + 0.5);
    }
  }

  private arrow({ x, y, angle, radius }: Arrow) {
    const { context } = this;
    context.save();
    context.translate(x, y);
    context.rotate(angle);
    context.translate(radius + RIM / 2 + 2, 0);
    context.beginPath();
    context.moveTo(11, 0);
    context.lineTo(0, -5);
    context.lineTo(3, 0);
    context.lineTo(0, 5);
    context.closePath();
    context.fill();
    context.restore();
  }

  /** 盖住原来的圆和外圈 */
  private diamond({ x, y, radius, color, outline }: Chosen) {
    const { context } = this;
    const path = (half: number) => {
      context.beginPath();
      context.moveTo(x, y - half);
      context.lineTo(x + half, y);
      context.lineTo(x, y + half);
      context.lineTo(x - half, y);
      context.closePath();
    };
    const outer = (radius + RIM / 2) * Math.SQRT2 + 1;
    path(outer);
    context.fillStyle = DISC_COLOR;
    context.fill();
    context.lineWidth = 1.5;
    context.strokeStyle = outline;
    context.stroke();
    path(outer - 4);
    context.fillStyle = color;
    context.fill();
  }
}
