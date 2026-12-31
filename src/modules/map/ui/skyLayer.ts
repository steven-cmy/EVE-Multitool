/** 把背景里的星系画在单独一块画布上：镜头没转就直接贴，模型在动时不用每帧重画几千个点 */
import { nearestStar, placeSky, type SkyStar, type SkyView } from '../domain/sky';
import type { Viewport } from '@/shared/orbit/camera';

/** 圆点的半径（像素），中间实、边上虚，和游戏里一样 */
const DOT = 3.6;
/** 最亮的有多亮：约是游戏里的三分之二，不抢实体和名称 */
const BRIGHT = 0.3;
/** 离圆点多近算指着它（像素） */
const REACH = { mouse: 7, touch: 16 };

export class SkyLayer {
  private stars: readonly SkyStar[] = [];
  private places = new Float32Array();
  private canvas = document.createElement('canvas');
  private context = this.canvas.getContext('2d')!;
  private dots = new Map<string, HTMLCanvasElement>();
  /** 画布上现在是从哪里看的样子 */
  private drawn = '';

  /** 画过几次，测试和量耗时用 */
  painted = 0;

  setStars(stars: readonly SkyStar[]) {
    if (stars === this.stars) return;
    this.stars = stars;
    this.places = new Float32Array(stars.length * 3);
    this.drawn = '';
  }

  /** 不看的时候放掉画布占的内存 */
  release() {
    this.canvas.width = this.canvas.height = 1;
    this.drawn = '';
  }

  /** `here`：现在在里面的星系，不画它自己 */
  draw(
    target: CanvasRenderingContext2D,
    view: Viewport,
    ratio: number,
    sky: SkyView,
    here: number | undefined,
    alpha = 1,
  ) {
    if (!this.stars.length || alpha <= 0) return;
    this.paint(view, ratio, sky, here);
    target.save();
    target.globalAlpha = alpha;
    target.drawImage(this.canvas, 0, 0, view.width, view.height);
    target.restore();
  }

  private paint(view: Viewport, ratio: number, sky: SkyView, here: number | undefined) {
    // 系内的远近和光年比太小，取到千分之一光年就看不出差别
    const away = Math.round(sky.away * 1000);
    const key = [
      ...[view.width, view.height, ratio, here, away],
      ...[sky.at, sky.yaw, sky.pitch],
    ].join();
    if (key === this.drawn) return;
    this.drawn = key;
    this.painted++;
    const { canvas, context: c, stars, places } = this;
    const [width, height] = [Math.round(view.width * ratio), Math.round(view.height * ratio)];
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, view.width, view.height);
    placeSky(stars, view, sky, places);
    for (let i = 0; i < stars.length; i++) {
      const star = stars[i]!;
      if (star.id === here) places[i * 3 + 2] = 0;
      const shine = places[i * 3 + 2]!;
      if (!shine) continue;
      c.globalAlpha = BRIGHT * shine;
      const [x, y] = [places[i * 3]!, places[i * 3 + 1]!];
      c.drawImage(this.dotOf(star.color), x - DOT, y - DOT, DOT * 2, DOT * 2);
    }
    c.globalAlpha = 1;
  }

  /** 每种颜色一张小图，比每次画渐变快得多 */
  private dotOf(color: string): HTMLCanvasElement {
    let dot = this.dots.get(color);
    if (dot) return dot;
    dot = document.createElement('canvas');
    const size = DOT * 4;
    dot.width = dot.height = Math.ceil(size);
    const c = dot.getContext('2d')!;
    const half = dot.width / 2;
    const fill = c.createRadialGradient(half, half, 0, half, half, half);
    fill.addColorStop(0, color);
    fill.addColorStop(0.35, color);
    fill.addColorStop(1, `${color}00`);
    c.fillStyle = fill;
    c.fillRect(0, 0, dot.width, dot.height);
    this.dots.set(color, dot);
    return dot;
  }

  /** 指着哪一颗 */
  pick(x: number, y: number, touch: boolean): SkyStar | undefined {
    return this.stars[nearestStar(this.places, x, y, touch ? REACH.touch : REACH.mouse)];
  }

  /** 一颗现在在画面上的位置；看不见时没有 */
  spot(id: number): readonly [number, number] | undefined {
    const i = this.stars.findIndex((star) => star.id === id);
    if (i < 0 || !this.places[i * 3 + 2]) return undefined;
    return [this.places[i * 3]!, this.places[i * 3 + 1]!];
  }

  star(id: number | undefined): SkyStar | undefined {
    return id ? this.stars.find((star) => star.id === id) : undefined;
  }
}
