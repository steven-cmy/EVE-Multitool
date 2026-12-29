/** 两张地图共用的滚轮和加减号缩放：都朝画面中心，一格分几帧走完，到头就停 */
import { EdgePush } from '../domain/edgePush';
import { Glide, isNotch, wheelPixels, ZOOM_PER_PIXEL } from '@/shared/orbit/zoom';

export interface ZoomTarget {
  /** 从现在的远近到两头各还有多少（对数） */
  room: () => { nearer: number; farther: number };
  /** 靠近多少（对数）；负数是远离 */
  apply: (amount: number) => void;
  /** 申请下一帧，那一帧里要调用 step */
  wake: () => void;
  /** 系统设置了减少动态效果：不分帧，直接到位 */
  still: () => boolean;
  /** 哪一头到头后能过去：星图是最近，星系里面是最远 */
  edge?: {
    side: 'nearer' | 'farther';
    /** 到头时报 0 到 1，1 是该过去了；离开这一头时报 undefined */
    on: (share: number | undefined) => void;
  };
}

/** 离头多近算到头（对数） */
const AT_EDGE = 0.001;

export class MapZoom {
  private readonly glide = new Glide();
  private readonly push = new EdgePush();
  private reported = false;
  private ctrlHeld = false;

  constructor(private readonly target: ZoomTarget) {
    window.addEventListener('keydown', this.watchCtrl);
    window.addEventListener('keyup', this.watchCtrl);
    window.addEventListener('blur', this.dropCtrl);
  }

  private readonly watchCtrl = (event: KeyboardEvent): void => {
    if (event.key === 'Control') this.ctrlHeld = event.type === 'keydown';
  };
  private readonly dropCtrl = (): void => {
    this.ctrlHeld = false;
  };

  get moving(): boolean {
    return this.glide.moving;
  }

  wheel(event: WheelEvent): void {
    this.add(wheelPixels(event, this.ctrlHeld), isNotch(event));
  }

  /** `zoom` 小于 1 是靠近，见 mapKey */
  key(zoom: number, repeat = false): void {
    this.add(-Math.log(zoom) / ZOOM_PER_PIXEL, true, !repeat);
  }

  /** 双指张开了多少（对数），画面由各自去缩放。`begins`：第二根手指刚按下 */
  pinch(amount: number, begins: boolean): void {
    const { edge } = this.target;
    if (!edge) return;
    const was = this.atEdge;
    const share = this.push.add(amount * this.sign, was, performance.now(), begins);
    if (was && amount * this.sign >= 0) this.report(share);
  }

  /** 拖动、旋转、点按之后重新数 */
  release(): void {
    this.push.reset();
    if (this.reported) this.report(0);
  }

  /** 每次画之前调用：视角离开这一头了就报一声 */
  check(): void {
    if (this.reported && !this.atEdge) this.report(undefined);
  }

  /** 走完剩下的以后，离这一头还有多远（对数） */
  get gap(): number {
    const { edge } = this.target;
    if (!edge) return Infinity;
    return this.target.room()[edge.side] - this.sign * this.glide.rest * ZOOM_PER_PIXEL;
  }

  private get sign(): number {
    return this.target.edge?.side === 'farther' ? -1 : 1;
  }

  private get atEdge(): boolean {
    return this.gap <= AT_EDGE;
  }

  private report(share: number | undefined): void {
    this.reported = share !== undefined;
    this.target.edge?.on(share);
  }

  private add(pixels: number, smooth: boolean, begins?: boolean): void {
    const was = this.atEdge;
    const { nearer, farther } = this.target.room();
    const most = Math.max(0, nearer) / ZOOM_PER_PIXEL;
    const least = -Math.max(0, farther) / ZOOM_PER_PIXEL;
    if (!this.target.still() && (smooth || this.glide.moving)) {
      this.glide.push(pixels, performance.now());
      this.glide.limit(least, most);
    } else {
      this.glide.stop();
      this.target.apply(Math.min(most, Math.max(least, pixels)) * ZOOM_PER_PIXEL);
    }
    this.target.wake();
    const amount = pixels * ZOOM_PER_PIXEL * this.sign;
    const share = this.push.add(amount, was, performance.now(), begins);
    if (this.atEdge) this.report(share);
    else this.check();
  }

  /** 每帧调用一次 */
  step(): void {
    if (this.glide.moving) this.target.apply(this.glide.step(performance.now()) * ZOOM_PER_PIXEL);
  }

  stop(): void {
    this.glide.stop();
  }

  dispose(): void {
    this.stop();
    window.removeEventListener('keydown', this.watchCtrl);
    window.removeEventListener('keyup', this.watchCtrl);
    window.removeEventListener('blur', this.dropCtrl);
  }
}
