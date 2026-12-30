/** 滚轮和加减号缩放：换算成同一个量，一格分几帧走完。星图、星系内地图和模型预览共用 */

/** 走完一格的快慢（秒） */
const ZOOM_FADE = 0.09;
/** 一次隔太久（例如切走了标签页）按这么久算，不会跳一大步 */
const LONGEST = 0.05;

/** 滚轮的一格分几帧走完 */
export class Glide {
  private left = 0;
  private time = 0;

  get moving(): boolean {
    return this.left !== 0;
  }

  /** 还没走完的量 */
  get rest(): number {
    return this.left;
  }

  push(delta: number, now: number): void {
    // 往回滚时马上掉头
    if (this.left * delta < 0) this.left = 0;
    if (this.left === 0) this.time = now;
    this.left += delta;
  }

  /** 剩下的量不超出这个范围，到头以后不会越积越多 */
  limit(least: number, most: number): void {
    this.left = Math.min(most, Math.max(least, this.left));
  }

  stop(): void {
    this.left = 0;
  }

  step(now: number): number {
    const seconds = Math.min(LONGEST, Math.max(0, now - this.time) / 1000);
    const part = this.left * (1 - Math.exp(-seconds / ZOOM_FADE));
    this.time = now;
    const all = Math.abs(this.left - part) < 0.5;
    const moved = all ? this.left : part;
    this.left -= moved;
    return moved;
  }
}

/** 滚一个像素，远近的对数变多少；一格 100 像素约 20% */
export const ZOOM_PER_PIXEL = 0.0018;
const DIRECT = 40;

/** 滚动量换成像素，正数是靠近。和游戏里一样，向下滚是放大；触控板双指缩放带 ctrlKey，方向相反 */
export function wheelPixels(
  event: Pick<WheelEvent, 'deltaMode' | 'deltaY' | 'ctrlKey'>,
  ctrlHeld: boolean,
): number {
  const { deltaMode, deltaY } = event;
  const pixels = deltaMode === 1 ? deltaY * 33 : deltaMode === 2 ? deltaY * 100 : deltaY;
  // 真按着 Ctrl 滚轮的不放大，只放大触控板的双指缩放
  const amount = event.ctrlKey ? -pixels * (ctrlHeld ? 1 : 10) : pixels;
  return Math.max(-300, Math.min(300, amount));
}

/** 触控板本来就是连续的小步，直接跟手；鼠标滚轮的一格才分几帧走完 */
export const isNotch = (event: Pick<WheelEvent, 'deltaMode' | 'deltaY' | 'ctrlKey'>): boolean =>
  !event.ctrlKey && (event.deltaMode !== 0 || Math.abs(event.deltaY) >= DIRECT);
