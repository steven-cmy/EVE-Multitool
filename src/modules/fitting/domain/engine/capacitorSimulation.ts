import type { Calculation, Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { shotsPerClip } from './dpsCorrections';

/**
 * 电容逐次激活模拟（口径和 PyFa 一致）。
 *
 * 引擎按连续平均值算电容平衡点，注电器也当成连续供电。这里按每个模块的实际激活时刻逐次扣电，
 * 电容按游戏的充能曲线恢复，注电器按弹夹和换弹时间注电，并且只在需要时注电（不会注到溢出）。
 *
 * - 稳定：模拟 6 小时电容没有耗尽，或者出现了完全重复的循环且电容没有变少。
 *   稳定百分比取每次激活后最低点和激活前最低点的平均值。
 * - 不稳定：电容耗尽的时刻（秒）。
 *
 * 不计算换弹的模块（武器等）不考虑弹夹；同类、非炮台的模块错开激活，炮台同时激活。
 */

const ATTRIBUTE = {
  capacitorNeed: 6,
  capacitorBonus: 67,
  reactivationDelay: 669,
  powerTransferAmount: 90,
  shieldBonus: 68,
  reloadTime: 1795,
  trackingSpeed: 160,
  capacitorCapacity: 482,
  rechargeRate: 55,
} as const;

/** 模块的循环时间取这些属性里最大的一个 */
const CYCLE_ATTRIBUTES = [51, 73, 3115, 2397, 2398, 2399, 2400];

const MODULE_RACKS = new Set(['high', 'medium', 'low']);
const SIMULATION_MS = 6 * 60 * 60 * 1000;

export interface CapacitorDrain {
  /** 循环时间加重新激活延迟，毫秒（取整） */
  cycle: number;
  /** 每次激活消耗的电量；注电器为负数 */
  need: number;
  /** 注电器每个弹夹的发数（其他模块为 0，表示不换弹） */
  clip: number;
  reload: number;
  /** 炮台：同类模块同时激活，不错开 */
  turret: boolean;
  injector: boolean;
}

export interface CapacitorResult {
  stable: boolean;
  /** 稳定时的电容百分比 */
  percent: number;
  /** 不稳定时多少秒后耗尽 */
  depletesIn: number;
}

/** 从引擎结果里取出所有耗电 / 注电的激活模块 */
export function capacitorDrains(
  fit: EsfFit,
  calculation: Calculation,
  turrets?: ReadonlySet<number>,
): CapacitorDrain[] {
  const drains: CapacitorDrain[] = [];
  fit.items.forEach((item, index) => {
    const result = calculation.items[index];
    if (
      !result ||
      !MODULE_RACKS.has(item.slot.type) ||
      (result.state !== 'active' && result.state !== 'overload')
    ) {
      return;
    }
    const attributes = result.attributes;
    const value = (id: number) => attributes.get(id)?.value ?? 0;
    const bonus = result.charge?.attributes.get(ATTRIBUTE.capacitorBonus)?.value ?? 0;
    // 注电器：装了带注电量的电池（辅助护盾回充器也用这种电池，但只是代替耗电，不注电）
    const injector = bonus > 0 && !attributes.has(ATTRIBUTE.shieldBonus);
    // 能量吸取器按每次都吸到电计算（和 PyFa 一致）
    const nosferatu =
      value(ATTRIBUTE.capacitorNeed) === 0 ? value(ATTRIBUTE.powerTransferAmount) : 0;
    const need = injector ? -bonus : nosferatu > 0 ? -nosferatu : value(ATTRIBUTE.capacitorNeed);
    const cycle = Math.trunc(
      Math.max(...CYCLE_ATTRIBUTES.map(value)) + value(ATTRIBUTE.reactivationDelay),
    );
    if (need === 0 || cycle <= 0) {
      return;
    }
    drains.push({
      cycle,
      need,
      clip: injector ? (shotsPerClip(attributes, result.charge?.attributes) ?? 0) : 0,
      reload: injector ? value(ATTRIBUTE.reloadTime) : 0,
      turret: turrets ? turrets.has(item.type_id) : attributes.has(ATTRIBUTE.trackingSpeed),
      injector,
    });
  });
  return drains;
}

/** 一个排队中的激活：time 时刻消耗 need，之后每 cycle 毫秒一次 */
interface Activation {
  time: number;
  cycle: number;
  need: number;
  shot: number;
  clip: number;
  reload: number;
  injector: boolean;
}

/** 同一时刻的激活按循环时间、耗电量依次处理，保证结果确定 */
const before = (a: Activation, b: Activation): boolean => {
  const keys: [number, number][] = [
    [a.time, b.time],
    [a.cycle, b.cycle],
    [a.need, b.need],
    [a.shot, b.shot],
    [a.clip, b.clip],
    [a.reload, b.reload],
    [Number(a.injector), Number(b.injector)],
  ];
  for (const [x, y] of keys) {
    if (x !== y) {
      return x < y;
    }
  }
  return false;
};

/** 最小堆 */
class Queue {
  private readonly items: Activation[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: Activation): void {
    const items = this.items;
    items.push(item);
    let index = items.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (!before(items[index]!, items[parent]!)) {
        break;
      }
      [items[index], items[parent]] = [items[parent]!, items[index]!];
      index = parent;
    }
  }

  pop(): Activation | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length > 0 && last) {
      items[0] = last;
      let index = 0;
      for (;;) {
        const left = index * 2 + 1;
        const right = left + 1;
        let smallest = index;
        if (left < items.length && before(items[left]!, items[smallest]!)) {
          smallest = left;
        }
        if (right < items.length && before(items[right]!, items[smallest]!)) {
          smallest = right;
        }
        if (smallest === index) {
          break;
        }
        [items[index], items[smallest]] = [items[smallest]!, items[index]!];
        index = smallest;
      }
    }
    return top;
  }
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const lcm = (a: number, b: number): number => (a / gcd(a, b)) * b;

/** 下一次激活的时刻：弹夹打空时加上换弹时间 */
const advance = (activation: Activation): void => {
  activation.time += activation.cycle;
  activation.shot += 1;
  if (activation.clip && activation.shot % activation.clip === 0) {
    activation.shot = 0;
    activation.time += activation.reload;
  }
};

/** 等待中的注电器组合，用来判断循环是否完全重复 */
const signature = (waiting: Activation[]): string =>
  waiting
    .map((item) => `${item.cycle}:${item.need}:${item.shot}:${item.clip}:${item.reload}`)
    .sort()
    .join('|');

export function simulateCapacitor(
  drains: CapacitorDrain[],
  capacity: number,
  /** 充满时间（毫秒） */
  rechargeTime: number,
): CapacitorResult {
  if (drains.length === 0 || capacity <= 0) {
    return { stable: true, percent: 100, depletesIn: -1 };
  }

  // 相同的模块合并：注电器各自排队；炮台同时激活（耗电相加）；其他模块错开激活
  const queue = new Queue();
  const groups = new Map<string, { drain: CapacitorDrain; count: number }>();
  for (const drain of drains) {
    const key = `${drain.cycle}:${drain.need}:${drain.clip}:${drain.turret}:${drain.reload}:${drain.injector}`;
    const group = groups.get(key);
    if (group) {
      group.count += 1;
    } else {
      groups.set(key, { drain, count: 1 });
    }
  }
  let period = 1;
  let reloads = false;
  for (const { drain, count } of groups.values()) {
    const base = { shot: 0, clip: drain.clip, reload: drain.reload, injector: drain.injector };
    if (drain.clip) {
      reloads = true;
    }
    if (drain.injector) {
      for (let i = 0; i < count; i += 1) {
        queue.push({ ...base, time: 0, cycle: drain.cycle, need: drain.need });
      }
      continue;
    }
    let cycle = drain.cycle;
    let need = drain.need;
    if (drain.turret) {
      need *= count;
    } else if (drain.clip === 0) {
      cycle = Math.trunc(cycle / count);
    } else {
      const offset = (cycle * drain.clip + drain.reload) / (count * drain.clip);
      for (let i = 1; i < count; i += 1) {
        queue.push({ ...base, time: i * offset, cycle, need });
      }
    }
    period = lcm(period, cycle);
    queue.push({ ...base, time: 0, cycle, need });
  }
  if (reloads) {
    period = SIMULATION_MS;
  }

  const tau = rechargeTime / 5;
  let cap = capacity;
  let lowest = capacity;
  let lowestBefore = capacity;
  let wrapCap = capacity;
  let wrapTime = period;
  let wrapWaiting = '';
  let last = 0;
  const waiting: Activation[] = [];

  /** 用等待中的注电器注电：pick 选出要用的那一个 */
  const inject = (time: number, pick: () => Activation | undefined): boolean => {
    const chosen = pick();
    if (!chosen) {
      return false;
    }
    waiting.splice(waiting.indexOf(chosen), 1);
    cap = Math.min(capacity, cap - chosen.need);
    chosen.time = time;
    advance(chosen);
    queue.push(chosen);
    return true;
  };
  const most = (list: Activation[]) =>
    list.reduce<Activation | undefined>(
      (best, item) => (!best || item.need < best.need ? item : best),
      undefined,
    );

  for (;;) {
    const activation = queue.pop();
    if (!activation || activation.time >= SIMULATION_MS) {
      break;
    }
    const now = activation.time;
    if (now > last) {
      cap = (1 + (Math.sqrt(cap / capacity) - 1) * Math.exp((last - now) / tau)) ** 2 * capacity;
    }
    if (now !== last) {
      lowestBefore = Math.min(lowestBefore, cap);
      if (now === wrapTime) {
        // 一个完整的循环回到同样的状态，且电容不比上次少：之后只会重复，判定稳定
        const current = signature(waiting);
        if (cap >= wrapCap && current === wrapWaiting) {
          break;
        }
        wrapCap = Math.round(cap * 10) / 10;
        wrapWaiting = current;
        wrapTime += period;
      }
    }
    last = now;

    if (activation.injector && cap - activation.need > capacity) {
      // 注电会溢出，先留着，需要时再用
      waiting.push(activation);
      continue;
    }

    // 电不够这次激活时，先用等待中的注电器补：优先选刚好够用且溢出最少的，否则选注电最多的
    while (waiting.length > 0 && activation.need > cap && cap < capacity) {
      const needed = Math.min(activation.need - cap, capacity - cap);
      const enough = waiting.filter((item) => -item.need >= needed);
      inject(now, () =>
        enough.length > 0
          ? enough.reduce((best, item) => (item.need > best.need ? item : best))
          : most(waiting),
      );
    }

    cap = Math.min(capacity, cap - activation.need);
    if (cap < lowest) {
      if (cap < 0) {
        return { stable: false, percent: 0, depletesIn: now / 1000 };
      }
      lowest = cap;
    }

    // 扣电后用不会溢出的注电器补满，每次选注电最多的
    while (waiting.length > 0 && cap < capacity) {
      const room = capacity - cap;
      if (!inject(now, () => most(waiting.filter((item) => -item.need <= room)))) {
        break;
      }
    }

    advance(activation);
    queue.push(activation);
  }

  const percent = ((lowest + lowestBefore) / (2 * capacity)) * 100;
  return percent > 0
    ? { stable: true, percent: Math.min(100, percent), depletesIn: -1 }
    : { stable: false, percent: 0, depletesIn: last / 1000 };
}

/** 按装配算电容 */
export function capacitorOf(
  fit: EsfFit,
  calculation: Calculation,
  turrets?: ReadonlySet<number>,
  /** 装配以外的耗电，例如怪的毁电 */
  extra: readonly CapacitorDrain[] = [],
): CapacitorResult {
  const ship = calculation.ship.attributes;
  const drains = [...capacitorDrains(fit, calculation, turrets), ...extra];
  return simulateCapacitor(
    drains,
    ship.get(ATTRIBUTE.capacitorCapacity)?.value ?? 0,
    ship.get(ATTRIBUTE.rechargeRate)?.value ?? 0,
  );
}
