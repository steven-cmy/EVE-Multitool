/** 镜头惯性和转船计数的算法 */

/** 松手后速度每过这么多秒降到三分之一左右；对照游戏录屏，大约半秒停住 */
const SPIN_FADE = 0.2;
/** 滚轮缩放收得更快一点 */
const ZOOM_FADE = 0.09;
/** 按最近这么久（毫秒）的拖动算松手时的速度；松手前停住了就不再转 */
const RECENT_MS = 90;
const PAUSE_MS = 50;
/** 慢到每秒这么多弧度就停 */
const SLOWEST = 0.02;
/** 一次隔太久（例如切走了标签页）按这么久算，不会跳一大步 */
const LONGEST = 0.05;

export type Angles = [theta: number, phi: number];

const since = (from: number, now: number) => Math.min(LONGEST, Math.max(0, now - from) / 1000);

/** 从 a 转到 b 走近的一边，转了多少；负数是反方向 */
export const angleBetween = (a: number, b: number): number => {
  const away = (b - a) % (2 * Math.PI);
  if (away > Math.PI) return away - 2 * Math.PI;
  return away < -Math.PI ? away + 2 * Math.PI : away;
};

/** 拖动旋转松手后，接着转并渐渐慢下来 */
export class Spin {
  private samples?: { at: Angles; time: number }[];
  private speed?: Angles;
  private time = 0;

  get moving(): boolean {
    return this.speed !== undefined;
  }

  /** 按下：停住，开始记录 */
  hold(at: Angles, now: number): void {
    this.speed = undefined;
    this.samples = [{ at, time: now }];
  }

  drag(at: Angles, now: number): void {
    if (!this.samples) return;
    this.samples = this.samples.filter(({ time }) => now - time <= RECENT_MS);
    this.samples.push({ at, time: now });
  }

  release(now: number): void {
    const { samples } = this;
    this.samples = undefined;
    const first = samples?.[0];
    const last = samples?.[samples.length - 1];
    if (!first || !last || first === last || now - last.time > PAUSE_MS) return;
    const seconds = Math.max(0.008, (last.time - first.time) / 1000);
    this.speed = [
      angleBetween(first.at[0], last.at[0]) / seconds,
      (last.at[1] - first.at[1]) / seconds,
    ];
    this.time = now;
  }

  stop(): void {
    this.speed = this.samples = undefined;
  }

  /** 这一刻又转了多少 */
  step(now: number): Angles {
    if (!this.speed) return [0, 0];
    const seconds = since(this.time, now);
    this.time = now;
    const left = Math.exp(-seconds / SPIN_FADE);
    const [theta, phi] = this.speed;
    this.speed = Math.hypot(theta, phi) * left < SLOWEST ? undefined : [theta * left, phi * left];
    return [theta * SPIN_FADE * (1 - left), phi * SPIN_FADE * (1 - left)];
  }
}

/** 滚轮的一格分几帧走完 */
export class Glide {
  private left = 0;
  private time = 0;

  get moving(): boolean {
    return this.left !== 0;
  }

  push(delta: number, now: number): void {
    // 往回滚时马上掉头
    if (this.left * delta < 0) this.left = 0;
    if (this.left === 0) this.time = now;
    this.left += delta;
  }

  stop(): void {
    this.left = 0;
  }

  step(now: number): number {
    const part = this.left * (1 - Math.exp(-since(this.time, now) / ZOOM_FADE));
    this.time = now;
    const all = Math.abs(this.left - part) < 0.5;
    const moved = all ? this.left : part;
    this.left -= moved;
    return moved;
  }
}

/** 转船计数：不分方向，转过的角度都往上加 */
export class TurnCounter {
  private angle = 0;

  add(radians: number): number {
    this.angle += Math.abs(radians);
    return this.turns;
  }

  get turns(): number {
    // 加了很多次小角度，差一点点到整圈的算到了
    return Math.floor(this.angle / (2 * Math.PI) + 1e-9);
  }
}
