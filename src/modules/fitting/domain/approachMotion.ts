/**
 * 接近过程的运动：两船按圆盘的速度和角度移动，导弹追着目标飞。
 *
 * - 角度始终相对两船连线，所以 90° 是绕着飞，0° / 180° 是沿连线冲；距离到 0 后保持贴着；
 * - 导弹从舰船中心静止出发，按和射程公式相同的加速时间匀加速到最大速度，每一刻都朝目标飞，
 *   碰到目标表面算命中；本舰速度会不会带给导弹没有可靠资料，按不带算；
 * - 目标不动时，能不能打到和按射程公式算的完全一致。
 */

export interface MissileFlight {
  /** 最大速度（米/秒）和加速到最大速度要几秒 */
  velocity: number;
  ramp: number;
  /** 飞行时间（秒）；不足一秒的部分是多飞一秒的概率 */
  seconds: number;
  /** 自动索敌导弹最远飞多少米 */
  limit?: number;
}

export interface Impact {
  /** 命中的时刻（秒） */
  time: number;
  /** 飞得到的概率 */
  chance: number;
}

export interface ApproachInput {
  /** 开始时表面到表面的距离（米） */
  distance: number;
  attacker: { speed: number; angle: number; radius: number };
  target: { angle: number; radius: number };
  /** 目标在某个距离上的实际速度（停滞网够得着时会变慢） */
  targetSpeed: (distance: number) => number;
  /** 算到第几秒 */
  until: number;
}

export interface Approach {
  distanceAt: (time: number) => number;
  /** 某一刻发射的导弹什么时候命中；追不上时返回 undefined */
  impact: (flight: MissileFlight, launch: number) => Impact | undefined;
}

const RADIANS = Math.PI / 180;
/** 每一步多少秒；时间很长时放宽，步数不超过 MAX_STEPS */
const STEP = 0.1;
const MAX_STEPS = 6000;

export function simulateApproach(input: ApproachInput): Approach {
  const { attacker, target, until } = input;
  const radii = attacker.radius + target.radius;
  const step = Math.max(STEP, until / MAX_STEPS);
  const steps = Math.ceil(until / step) + 1;
  const own = {
    radial: attacker.speed * Math.cos(attacker.angle * RADIANS),
    side: attacker.speed * Math.sin(attacker.angle * RADIANS),
  };
  const radial = Math.cos(target.angle * RADIANS);
  const side = Math.sin(target.angle * RADIANS);

  const distances = new Float64Array(steps + 1);
  // 两船中心的位置，x、y 交替存放
  const attackers = new Float64Array(2 * steps + 2);
  const targets = new Float64Array(2 * steps + 2);
  let distance = input.distance;
  let bearing = 0;
  let x = 0;
  let y = 0;
  for (let index = 0; index <= steps; index++) {
    const [cos, sin] = [Math.cos(bearing), Math.sin(bearing)];
    const centers = distance + radii;
    distances[index] = distance;
    attackers[2 * index] = x;
    attackers[2 * index + 1] = y;
    targets[2 * index] = x + centers * cos;
    targets[2 * index + 1] = y + centers * sin;

    const speed = input.targetSpeed(distance);
    const opening = speed * radial - own.radial;
    if (distance <= 0 && opening <= 0) {
      // 贴上了：一起沿连线方向走，不再绕
      const pace = Math.max(0, speed * radial) * step;
      x += pace * cos;
      y += pace * sin;
      continue;
    }
    x += (own.radial * cos - own.side * sin) * step;
    y += (own.radial * sin + own.side * cos) * step;
    if (centers > 0) {
      bearing += ((speed * side - own.side) / centers) * step;
    }
    distance = Math.max(0, distance + opening * step);
  }

  /** 两个取样点之间按比例取 */
  const sample = (values: Float64Array, time: number, stride: number, offset: number): number => {
    const at = Math.min(Math.max(time / step, 0), steps);
    const index = Math.min(Math.floor(at), steps - 1);
    const left = values[stride * index + offset]!;
    return left + (values[stride * (index + 1) + offset]! - left) * (at - index);
  };

  const impact = (flight: MissileFlight, launch: number): Impact | undefined => {
    const { velocity, ramp } = flight;
    const travelled = (time: number): number =>
      time < ramp ? (velocity * time ** 2) / (2 * ramp) : velocity * (time - ramp / 2);
    const sure = Math.floor(flight.seconds);
    const most = Math.ceil(flight.seconds);
    let missileX = sample(attackers, launch, 2, 0);
    let missileY = sample(attackers, launch, 2, 1);
    for (let index = 0; index * STEP < most; index++) {
      const from = index * STEP;
      const to = Math.min(from + STEP, most);
      const gapX = sample(targets, launch + from, 2, 0) - missileX;
      const gapY = sample(targets, launch + from, 2, 1) - missileY;
      const gap = Math.hypot(gapX, gapY);
      const [cos, sin] = gap > 0 ? [gapX / gap, gapY / gap] : [1, 0];
      const travel = travelled(to) - travelled(from);
      const after =
        (sample(targets, launch + to, 2, 0) - missileX) * cos +
        (sample(targets, launch + to, 2, 1) - missileY) * sin -
        travel;
      if (gap <= target.radius || after <= target.radius) {
        const part = gap <= target.radius ? 0 : (gap - target.radius) / (gap - after);
        const flown = from + part * (to - from);
        if (flight.limit !== undefined && travelled(flown) > flight.limit * (1 + 1e-9)) {
          return undefined;
        }
        const chance = flown <= sure + 1e-6 ? 1 : flight.seconds - sure;
        return { time: launch + flown, chance };
      }
      missileX += travel * cos;
      missileY += travel * sin;
    }
    return undefined;
  };

  return { distanceAt: (time) => sample(distances, time, 1, 0), impact };
}
