/** 停顿多久（毫秒）算重新开始滚 */
const PAUSE = 200;
const FORGET = 800;
/** 到头以后再推多少才过去：滚轮两格、双指再张开约 1.4 倍、加减号两下 */
const ENOUGH = 0.35;

/**
 * 缩放到头后，停一下再继续同一个方向，才进出星系。量的单位是远近的对数，朝这一头为正。
 * 操作开始时已经在头上的才算：一口气滚到头多出来的、触控板的惯性都不会带过去。
 */
export class EdgePush {
  private last = -Infinity;
  private armed = false;
  private sum = 0;

  /** atEdge：这次操作之前，目标远近已经到头。begins：明确知道是新的一次操作。返回 0 到 1，1 是该过去了 */
  add(amount: number, atEdge: boolean, now: number, begins = now - this.last >= PAUSE): number {
    if (begins) {
      if (!atEdge || now - this.last > FORGET) this.sum = 0;
      this.armed = atEdge;
    }
    this.last = now;
    if (!atEdge || amount <= 0) {
      this.armed = false;
      this.sum = 0;
    } else if (this.armed) this.sum += amount;
    return Math.min(1, this.sum / ENOUGH);
  }

  reset(): void {
    this.armed = false;
    this.sum = 0;
  }
}
