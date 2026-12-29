/** 两张地图共用的滚轮和加减号缩放：都朝画面中心，一格分几帧走完，到头就停 */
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
}

export class MapZoom {
  private readonly glide = new Glide();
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
  key(zoom: number): void {
    this.add(-Math.log(zoom) / ZOOM_PER_PIXEL, true);
  }

  private add(pixels: number, smooth: boolean): void {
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
