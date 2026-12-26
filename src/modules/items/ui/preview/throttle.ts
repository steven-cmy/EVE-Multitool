/**
 * 引擎火焰的强度。算法照开源的 Carbon 引擎：八成看航速，两成看加速度，变化有缓冲。
 * 预览里的船不会真的移动，航速是朝目标慢慢变过去的。
 */

/** 航速变到目标的六成多要几秒；船越大越久，这里按护卫舰取 */
const SPEED_TAU = 1.2;
/** 引擎每帧保留八成旧值，按每秒 60 帧换算成秒 */
const GAIN_TAU = 0.075;
/** 停着时留的一点火焰，淡入淡出要几秒 */
const IDLE_TAU = 0.4;

export interface Thrust {
  /** 航速占最大航速的比例，开加力、跃迁时可以超过 1 */
  speed: number;
  /** 停着时火焰的强度 */
  idle: number;
}

const toward = (from: number, to: number, seconds: number, tau: number): number => {
  const next = to + (from - to) * Math.exp(-seconds / tau);
  return Math.abs(next - to) < 1e-3 ? to : next;
};

export class Throttle {
  speed = 0;
  gain = 0;
  private idle = 0;
  private time?: number;

  /** `now` 是现在的时刻（秒）；`jump` 是不播过程，直接到位；返回是不是还在变 */
  update(now: number, goal: Thrust, jump = false): boolean {
    const passed = Math.max(0, now - (this.time ?? now));
    const start = this.time === undefined || jump;
    this.time = now;
    if (start) {
      this.speed = goal.speed;
      this.idle = goal.idle;
      this.gain = Math.max(goal.idle, 0.8 * goal.speed);
      return false;
    }
    const push = Math.min(1, Math.max(0, goal.speed - this.speed)) * Math.max(0.3, this.speed);
    this.speed = toward(this.speed, goal.speed, passed, SPEED_TAU);
    this.idle = toward(this.idle, goal.idle, passed, IDLE_TAU);
    const wanted = Math.max(this.idle, 0.8 * this.speed + 0.2 * push);
    this.gain = toward(this.gain, wanted, passed, GAIN_TAU);
    return this.speed !== goal.speed || this.idle !== goal.idle || this.gain !== wanted;
  }
}
