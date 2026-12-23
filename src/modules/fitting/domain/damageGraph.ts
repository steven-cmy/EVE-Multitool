import type {
  CombatChain,
  CombatProfile,
  CombatProjector,
  CombatWeapon,
  DamageVector,
} from './engine/combat';
import { simulateApproach, type Impact } from './approachMotion';
import { evaluate } from './engine/attributeCorrections';

/**
 * 伤害图：一套装配在给定的距离、速度、角度下对目标的实际 DPS、齐射和累计伤害。
 *
 * 公式和取舍参考 PyFa 的 Damage Stats 图（graphs/data/fitDamageStats，GPL-3.0-or-later），
 * 逐点对照见 damageGraph.spec.ts。
 */

export type ResistMode = 'auto' | 'shield' | 'armor' | 'hull' | 'weighted';

/** 目标：信号半径和总血量可以是无穷大（理想目标） */
export interface GraphTarget {
  radius: number;
  speed: CombatChain;
  signature: CombatChain;
  resists: DamageVector;
  hp: number;
  webResistance: number;
  paintResistance: number;
  immune: boolean;
  /** 不是舰船（预设目标）时，泰坦的单体末日也能打 */
  capital: boolean;
  damageResistance: Record<number, number>;
}

export interface GraphParams {
  /** 表面到表面的距离（米）；不设时武器总在最佳射程内 */
  distance?: number;
  /** 占最大速度的比例（0–1）和与连线的夹角（度，90 为横向） */
  attackerSpeed: number;
  attackerAngle: number;
  targetSpeed: number;
  targetAngle: number;
}

/** 无人机、舰载机怎么跟目标：速度够才跟得上 / 总能跟上 / 停在本舰旁边 */
export type DroneMode = 'auto' | 'follow' | 'stay';

export interface GraphOptions {
  /** 计入目标抗性 */
  resists: boolean;
  /** 计入停滞网、目标标记和扰频 */
  projected: boolean;
  /** 超出锁定距离、无人机控制距离后不输出 */
  lockRange: boolean;
  droneRange: boolean;
  drones: DroneMode;
  /** 横轴为时间时按接近过程算：两船移动，导弹按实际命中的时刻计入。PyFa 没有这种算法 */
  approach?: boolean;
}

const PENALTY_FREE: Pick<CombatChain, 'modifiers' | 'scrambled'> = { modifiers: [], scrambled: [] };
export const plainChain = (value: number): CombatChain => ({ value, base: value, ...PENALTY_FREE });

const LAYERS = ['shield', 'armor', 'hull'] as const;

/** 目标按哪一层的抗性算：自动时按血量、抗性、维修量给各层打分（和 PyFa 一致） */
export function targetResists(profile: CombatProfile, mode: ResistMode): DamageVector {
  if (mode !== 'auto' && mode !== 'weighted') {
    return profile.resists[mode];
  }
  const { hp, resists, repairs } = profile;
  const totalHp = LAYERS.reduce((sum, layer) => sum + hp[layer], 0);
  if (mode === 'weighted') {
    return [0, 1, 2, 3].map((type) => {
      const ehp = LAYERS.reduce((sum, layer) => sum + hp[layer] / (1 - resists[layer][type]!), 0);
      return 1 - totalHp / ehp;
    }) as DamageVector;
  }
  // 均匀伤害下每层血量放大多少倍
  const factor = Object.fromEntries(
    LAYERS.map((layer) => [
      layer,
      hp[layer] > 0 ? 4 / resists[layer].reduce((sum, value) => sum + 1 - value, 0) : 1,
    ]),
  ) as Record<(typeof LAYERS)[number], number>;
  const totalEhp = LAYERS.reduce((sum, layer) => sum + hp[layer] * factor[layer], 0);
  const best = Math.max(...LAYERS.map((layer) => factor[layer]));
  let chosen: (typeof LAYERS)[number] = 'shield';
  let top = -Infinity;
  for (const layer of LAYERS) {
    const score =
      100 * ((hp[layer] * factor[layer]) / totalEhp) ** 1.5 +
      25 * (factor[layer] / best) ** 1.5 +
      (10_000 * repairs[layer] * factor[layer]) / totalEhp +
      (layer === 'shield' ? (5_000 * repairs.passive * factor.shield) / totalEhp : 0);
    if (score > top) {
      top = score;
      chosen = layer;
    }
  }
  return resists[chosen];
}

export const fitTarget = (profile: CombatProfile, mode: ResistMode): GraphTarget => ({
  radius: profile.radius,
  speed: profile.speed,
  signature: profile.signature,
  resists: targetResists(profile, mode),
  hp: LAYERS.reduce((sum, layer) => sum + profile.hp[layer], 0),
  webResistance: profile.webResistance,
  paintResistance: profile.paintResistance,
  immune: profile.immune,
  capital: profile.capital,
  damageResistance: profile.damageResistance,
});

/** 距离对命中或效果强度的影响；`limited` 的模块在三倍失准范围外完全无效 */
export function rangeFactor(
  optimal: number,
  falloff: number,
  distance: number | undefined,
  limited = true,
): number {
  if (distance === undefined) {
    return 1;
  }
  if (falloff > 0) {
    return limited && distance > optimal + 3 * falloff
      ? 0
      : 0.5 ** ((Math.max(0, distance - optimal) / falloff) ** 2);
  }
  return distance <= optimal ? 1 : 0;
}

/** 命中率 → 平均伤害倍率：1% 的重击打三倍，其余按命中点均匀分布在 0.5–1.49 倍 */
export function turretMultiplier(chance: number): number {
  const wrecking = Math.min(chance, 0.01);
  const normal = chance - wrecking;
  return wrecking * 3 + (normal > 0 ? normal * ((0.01 + chance) / 2 + 0.49) : 0);
}

const RADIANS = Math.PI / 180;

/** 移动对命中率的影响 */
function trackingFactor(
  weapon: { tracking: number; signature: number },
  attacker: { speed: number; angle: number; radius: number },
  target: { speed: number; angle: number; radius: number; signature: number },
  distance: number | undefined,
): number {
  if (distance === undefined) {
    return 1;
  }
  const transversal = Math.abs(
    attacker.speed * Math.sin(attacker.angle * RADIANS) -
      target.speed * Math.sin(target.angle * RADIANS),
  );
  if (transversal === 0) {
    return 1;
  }
  const centers = attacker.radius + distance + target.radius;
  const angular = centers === 0 ? Infinity : transversal / centers;
  return 0.5 ** (((angular * weapon.signature) / (weapon.tracking * target.signature)) ** 2) || 0;
}

/** 爆炸半径、爆炸速度对导弹伤害的影响 */
export function missileFactor(
  weapon: Pick<CombatWeapon, 'explosionRadius' | 'explosionVelocity' | 'reductionFactor'>,
  speed: number,
  signature: number,
): number {
  const { explosionRadius, explosionVelocity, reductionFactor } = weapon;
  if (explosionRadius <= 0) {
    return 1;
  }
  const size = signature / explosionRadius;
  return Math.min(
    1,
    size,
    speed > 0 ? ((size * explosionVelocity) / speed) ** reductionFactor : Infinity,
  );
}

const flightFactor = (flight: CombatWeapon['flight'], distance: number | undefined): number => {
  if (!flight) {
    return 0;
  }
  if (distance === undefined || distance <= flight.near) {
    return 1;
  }
  return distance <= flight.far ? flight.chance : 0;
};

const blastFactor = (radius: number, signature: number): number =>
  radius > 0 ? Math.min(1, signature / radius) : 1;

interface Scene {
  attacker: CombatProfile;
  target: GraphTarget;
  params: GraphParams;
  options: GraphOptions;
  /** 受停滞、标记影响之后的目标速度（米/秒）和信号半径 */
  speed: number;
  signature: number;
}

const inLockRange = ({ attacker, params, options }: Scene): boolean =>
  !options.lockRange || params.distance === undefined || params.distance <= attacker.lockRange;
const inDroneRange = ({ attacker, params, options }: Scene): boolean =>
  !options.droneRange || params.distance === undefined || params.distance <= attacker.droneRange;

/** 无人机、舰载机是不是贴着目标打 */
const catchesUp = (speed: number, scene: Scene): boolean =>
  scene.options.drones === 'follow' || (scene.options.drones === 'auto' && speed >= scene.speed);

/** 导弹、突破舱命中之后有多少伤害落到目标身上 */
const impactFactor = (weapon: CombatWeapon, { target, speed, signature }: Scene): number =>
  weapon.kind === 'breacher'
    ? (target.damageResistance[6255] ?? 1)
    : missileFactor(weapon, speed, signature);

/** 一件武器打出的伤害有多少落到目标身上（不含抗性） */
export function applicationOf(weapon: CombatWeapon, scene: Scene): number {
  const { attacker, target, params, speed, signature } = scene;
  const { distance } = params;
  if (!weapon.lockless && !inLockRange(scene)) {
    return 0;
  }
  const mover = { speed, angle: params.targetAngle, radius: target.radius, signature };
  const ownSpeed = attacker.speed.value * params.attackerSpeed;
  // 跟不上目标的无人机按停在本舰中心算，距离换成它的表面到目标表面
  const fromCenter =
    distance === undefined ? undefined : distance + attacker.radius - weapon.radius;
  switch (weapon.kind) {
    case 'turret':
      return turretMultiplier(
        rangeFactor(weapon.optimal, weapon.falloff, distance, false) *
          trackingFactor(
            weapon,
            { speed: ownSpeed, angle: params.attackerAngle, radius: attacker.radius },
            mover,
            distance,
          ),
      );
    case 'drone': {
      if (!inDroneRange(scene)) {
        return 0;
      }
      if (weapon.speed > 1 && catchesUp(weapon.speed, scene)) {
        return turretMultiplier(1);
      }
      return turretMultiplier(
        rangeFactor(weapon.optimal, weapon.falloff, fromCenter, false) *
          trackingFactor(
            weapon,
            {
              speed: Math.min(ownSpeed, weapon.speed),
              angle: params.attackerAngle,
              radius: weapon.radius,
            },
            mover,
            fromCenter,
          ),
      );
    }
    case 'fighter':
      return (
        (catchesUp(weapon.speed, scene)
          ? 1
          : rangeFactor(weapon.optimal, weapon.falloff, fromCenter)) *
        missileFactor(weapon, speed, signature) *
        (weapon.resistAttribute ? (target.damageResistance[weapon.resistAttribute] ?? 1) : 1)
      );
    case 'vorton':
      return rangeFactor(weapon.optimal, 0, distance) * missileFactor(weapon, speed, signature);
    case 'missile':
    case 'breacher':
      return flightFactor(weapon.flight, distance) * impactFactor(weapon, scene);
    case 'smartbomb':
      return distance === undefined || distance <= weapon.optimal ? 1 : 0;
    case 'guidedBomb':
      return distance === undefined || distance <= weapon.optimal - attacker.radius
        ? blastFactor(weapon.explosionRadius, signature)
        : 0;
    case 'bomb': {
      // 炸弹从舰船中心飞出固定距离后爆炸，爆炸范围碰到目标表面就算命中
      const center = weapon.optimal - attacker.radius;
      const reach = target.radius + weapon.blastRadius;
      return distance !== undefined &&
        (distance < Math.max(0, center - reach) || distance > Math.max(0, center + reach))
        ? 0
        : blastFactor(weapon.explosionRadius, signature);
    }
    case 'doomsday':
      if (distance !== undefined && weapon.optimal > 0 && distance > weapon.optimal) {
        return 0;
      }
      return weapon.capitalOnly && !target.capital ? 0 : blastFactor(weapon.signature, signature);
  }
}

/** 加上停滞、标记之后属性变成原来的几倍；`resistance` 是目标对这类效果的抗性倍率 */
function projectedRatio(
  chain: CombatChain,
  boosts: number[],
  resistance: number,
  scrambled: boolean,
): number {
  // 原地不动或信号无穷大的目标没有可用的基础值，只算新加上的效果
  const usable = chain.value > 0 && Number.isFinite(chain.value) && chain.base > 0;
  const base = usable ? chain.base : 1;
  const own = usable ? chain.modifiers : [];
  const kept = usable && scrambled ? chain.scrambled : own;
  const before = evaluate(base, own);
  const after = evaluate(base, [
    ...kept,
    ...boosts.map((boost) => ({
      operator: 'post_percent' as const,
      value: boost * resistance,
      penalized: true,
    })),
  ]);
  return before > 0 ? after / before : 1;
}

/** 目标在停滞网、标记、扰频影响下的速度和信号半径 */
function affectTarget(scene: Scene): { speed: number; signature: number } {
  const { attacker, target, params, options } = scene;
  if (!options.projected || target.immune || !inLockRange(scene)) {
    return { speed: scene.speed, signature: scene.signature };
  }
  const { distance } = params;
  const scrambled =
    attacker.scramRange !== undefined &&
    (distance === undefined || distance <= attacker.scramRange);
  const near = (item: CombatProjector) =>
    item.boost * rangeFactor(item.optimal, item.falloff, distance);
  const usable = (item: CombatProjector) => !item.mobile?.drone || inDroneRange(scene);
  const fromShip = (item: CombatProjector) =>
    item.boost *
    rangeFactor(
      item.optimal,
      item.falloff,
      distance === undefined ? undefined : distance + attacker.radius - item.mobile!.radius,
    );
  const reaches = (item: CombatProjector) =>
    distance === undefined || distance <= item.optimal - attacker.radius + item.mobile!.radius;

  // 速度：先算舰船上的停滞网，再从快到慢逐个看无人机能不能追上已经变慢的目标
  const webs = attacker.webs.filter((item) => !item.mobile).map(near);
  const mobile = attacker.webs.filter((item) => item.mobile && usable(item));
  webs.push(...mobile.filter(reaches).map((item) => item.boost));
  const slowed = () =>
    scene.speed * projectedRatio(target.speed, webs, target.webResistance, scrambled);
  let speed = slowed();
  const remaining = mobile
    .filter((item) => !reaches(item))
    .sort((a, b) => b.mobile!.speed - a.mobile!.speed);
  while (remaining.length > 0) {
    const fastest = remaining[0]!.mobile!.speed;
    const batch = remaining.splice(
      0,
      remaining.filter((item) => item.mobile!.speed === fastest).length,
    );
    const current = { ...scene, speed };
    webs.push(...batch.map((item) => (catchesUp(fastest, current) ? item.boost : fromShip(item))));
    speed = slowed();
  }

  const paints = attacker.painters
    .filter(usable)
    .map((item) =>
      !item.mobile
        ? near(item)
        : catchesUp(item.mobile.speed, { ...scene, speed })
          ? item.boost
          : fromShip(item),
    );
  return {
    speed,
    signature:
      scene.signature * projectedRatio(target.signature, paints, target.paintResistance, scrambled),
  };
}

const sceneOf = (
  attacker: CombatProfile,
  target: GraphTarget,
  params: GraphParams,
  options: GraphOptions,
  /** 横轴是速度或信号半径时直接给出（停滞、标记之前） */
  {
    speed = target.speed.value * params.targetSpeed,
    signature = target.signature.value,
  }: { speed?: number; signature?: number } = {},
): Scene => {
  const scene: Scene = {
    attacker,
    target,
    params,
    options,
    speed,
    signature,
  };
  return { ...scene, ...affectTarget(scene) };
};

const cycleTime = (weapon: CombatWeapon): number => weapon.cycle + weapon.delay;

/** 一件武器一次齐射落到目标身上的伤害（含抗性） */
function landed(
  weapon: CombatWeapon,
  scene: Scene,
  application = applicationOf(weapon, scene),
): number {
  if (application === 0) {
    return 0;
  }
  if (weapon.breach) {
    return Math.min(weapon.breach.absolute, weapon.breach.relative * scene.target.hp) * application;
  }
  const { resists } = scene.target;
  return (
    application *
    weapon.volley.reduce(
      (sum, value, type) => sum + value * (scene.options.resists ? 1 - resists[type]! : 1),
      0,
    )
  );
}

export type GraphMetric = 'dps' | 'volley';

/** 面板口径（不计换弹、满充能）的 DPS 或齐射落到目标身上多少 */
function outcome(scene: Scene, metric: GraphMetric): number {
  let sum = 0;
  // 突破舱不叠加，只算最强的一个
  let breach = 0;
  for (const weapon of scene.attacker.weapons) {
    const damage = landed(weapon, scene);
    if (weapon.breach) {
      breach = Math.max(breach, damage);
    } else {
      sum +=
        metric === 'volley' ? damage : (damage * weapon.ticks.count * 1000) / cycleTime(weapon);
    }
  }
  return sum + breach;
}

export type GraphAxis = 'distance' | 'targetSpeed' | 'targetSignature';

/** 横轴取某个值时的结果：距离（米）、目标速度（米/秒）、目标信号半径（米） */
export function damageAt(
  axis: GraphAxis,
  x: number,
  metric: GraphMetric,
  attacker: CombatProfile,
  target: GraphTarget,
  params: GraphParams,
  options: GraphOptions,
): number {
  if (axis === 'distance') {
    return outcome(sceneOf(attacker, target, { ...params, distance: x }, options), metric);
  }
  if (axis === 'targetSpeed') {
    return outcome(sceneOf(attacker, target, params, options, { speed: x }), metric);
  }
  return outcome(sceneOf(attacker, target, params, options, { signature: x }), metric);
}

interface Shot {
  /** 周期开始、结束（秒） */
  start: number;
  end: number;
  /** 充能到第几级的伤害倍率 */
  power: number;
}

/** 从开火起逐个周期列出来，换弹和强制等待时停火；`until` 秒之后不再继续 */
function shotsOf(weapon: CombatWeapon, until: number, shots: number | undefined): Shot[] {
  const result: Shot[] = [];
  const reloads = shots !== undefined && shots > 0 && weapon.reload > weapon.delay;
  const steps = weapon.spool ? Math.ceil(weapon.spool.max / weapon.spool.step - 1e-9) : 0;
  let time = 0;
  let charged = 0;
  let fired = 0;
  while (time <= until && result.length < 20_000) {
    const power = weapon.spool
      ? (1 + Math.min(weapon.spool.max, Math.min(charged, steps) * weapon.spool.step)) /
        (1 + weapon.spool.max)
      : 1;
    const end = time + weapon.cycle / 1000;
    result.push({ start: time, end, power });
    fired += 1;
    const wait = reloads && fired % shots === 0 ? weapon.reload : weapon.delay;
    charged = wait > 0 ? 0 : charged + 1;
    time = end + wait / 1000;
  }
  return result;
}

/**
 * 舰载机：导弹打完一轮后整队回舰补给，主攻击也跟着停。取“只用主攻击一直打”和“导弹打完回舰”
 * 两种打法里平均伤害较高的一种。
 */
function fighterShots(squadron: CombatWeapon[], until: number): Map<CombatWeapon, Shot[]> {
  const limited = squadron.find((weapon) => weapon.shots !== undefined);
  const steady = squadron.filter((weapon) => weapon.shots === undefined);
  const free = new Map(steady.map((weapon) => [weapon, shotsOf(weapon, until, undefined)]));
  if (!limited) {
    return free;
  }
  const firing = limited.shots! * limited.cycle;
  const round = firing + limited.reload;
  const damage = (weapon: CombatWeapon) => weapon.volley.reduce((sum, value) => sum + value, 0);
  const cyclesIn = (weapon: CombatWeapon) => Math.ceil(firing / weapon.cycle - 1e-9);
  const sustained = steady.reduce((sum, weapon) => sum + damage(weapon) / weapon.cycle, 0);
  const alternating = squadron.reduce(
    (sum, weapon) => sum + (damage(weapon) * cyclesIn(weapon)) / round,
    0,
  );
  if (sustained >= alternating) {
    return free;
  }
  return new Map(
    squadron.map((weapon) => {
      const shots: Shot[] = [];
      for (let begin = 0; begin <= until; begin += round / 1000) {
        for (let index = 0; index < cyclesIn(weapon); index++) {
          const start = begin + (index * weapon.cycle) / 1000;
          if (start > until) {
            break;
          }
          // 最后一发打不满整个周期就回舰
          const end = Math.min(start + weapon.cycle / 1000, begin + firing / 1000);
          shots.push({ start, end, power: 1 });
        }
      }
      return [weapon, shots] as const;
    }),
  );
}

export interface GraphPoint {
  x: number;
  y: number;
}

/** 每件武器在 `seconds` 秒内的开火周期 */
function scheduleOf(attacker: CombatProfile, seconds: number): Map<CombatWeapon, Shot[]> {
  const squadrons = new Map<number, CombatWeapon[]>();
  const schedule = new Map<CombatWeapon, Shot[]>();
  for (const weapon of attacker.weapons) {
    if (weapon.squadron !== undefined) {
      squadrons.set(weapon.squadron, [...(squadrons.get(weapon.squadron) ?? []), weapon]);
    } else {
      schedule.set(weapon, shotsOf(weapon, seconds, weapon.shots));
    }
  }
  for (const squadron of squadrons.values()) {
    for (const [weapon, shots] of fighterShots(squadron, seconds)) {
      schedule.set(weapon, shots);
    }
  }
  return schedule;
}

/** 一次开火打出的伤害算在哪段时间里 */
interface Strike {
  start: number;
  end: number;
  damage: number;
}

/** 没设起始距离时从哪里开始接近：武器够得着、也锁得住的最远处，取整到公里 */
export function approachStart(attacker: CombatProfile): number {
  const reach = Math.max(
    0,
    ...attacker.weapons.map((weapon) =>
      weapon.flight
        ? weapon.flight.near
        : weapon.kind === 'drone'
          ? attacker.droneRange
          : weapon.optimal + weapon.falloff,
    ),
  );
  return Math.max(1000, Math.floor(Math.min(reach, attacker.lockRange) / 1000) * 1000);
}

/** 按接近过程算每次开火：导弹看命中那一刻，其他武器看开火那一刻的距离 */
function approachStrikes(
  seconds: number,
  attacker: CombatProfile,
  target: GraphTarget,
  params: GraphParams,
  options: GraphOptions,
): (weapon: CombatWeapon, shot: Shot) => Strike | undefined {
  // 距离不变时反复用到同一个场景
  const scenes = new Map<number, Scene>();
  const sceneAt = (distance: number): Scene => {
    let scene = scenes.get(distance);
    if (!scene) {
      scene = sceneOf(attacker, target, { ...params, distance }, options);
      scenes.set(distance, scene);
    }
    return scene;
  };
  const longest = Math.max(0, ...attacker.weapons.map((weapon) => weapon.flight?.seconds ?? 0));
  const cycles = Math.max(0, ...attacker.weapons.map(cycleTime)) / 1000;
  const motion = simulateApproach({
    distance: params.distance ?? approachStart(attacker),
    attacker: {
      speed: attacker.speed.value * params.attackerSpeed,
      angle: params.attackerAngle,
      radius: attacker.radius,
    },
    target: { angle: params.targetAngle, radius: target.radius },
    targetSpeed: (distance) => sceneAt(distance).speed,
    until: seconds + cycles + Math.ceil(longest),
  });
  // 同型号的发射器一起开火，只追一次
  const impacts = new Map<string, Impact | undefined>();
  const impactOf = (flight: NonNullable<CombatWeapon['flight']>, launch: number) => {
    const key = [flight.velocity, flight.ramp, flight.seconds, flight.limit, launch].join();
    if (!impacts.has(key)) {
      impacts.set(key, motion.impact(flight, launch));
    }
    return impacts.get(key);
  };
  return (weapon, { start, end }) => {
    const fired = sceneAt(motion.distanceAt(start));
    if (weapon.kind !== 'missile' && weapon.kind !== 'breacher') {
      return { start, end, damage: landed(weapon, fired) };
    }
    const hit = weapon.flight && impactOf(weapon.flight, start);
    if (!hit || (!weapon.lockless && !inLockRange(fired))) {
      return undefined;
    }
    const scene = sceneAt(motion.distanceAt(hit.time));
    const damage = landed(weapon, scene, hit.chance * impactFactor(weapon, scene));
    // 摊到下一轮命中为止；冲得比导弹还快时最短按一秒算
    const next = impactOf(weapon.flight!, end);
    const cycle = end - start;
    const gap = next ? Math.max(next.time - hit.time, Math.min(cycle, 1)) : cycle;
    return { start: hit.time, end: hit.time + gap, damage };
  };
}

/** 突破舱不叠加：每一刻只算还在起作用的里面最强的一个，返回每次变化后的每秒伤害 */
function strongestBreach(strikes: Strike[]): GraphPoint[] {
  const times = [...new Set(strikes.flatMap(({ start, end }) => [start, end]))];
  return times
    .sort((a, b) => a - b)
    .map((x) => ({
      x,
      y: Math.max(
        0,
        ...strikes.filter(({ start, end }) => start <= x && x < end).map(({ damage }) => damage),
      ),
    }));
}

/** 从开火起随时间变化的 DPS、齐射或累计伤害（含换弹、充能），返回阶梯线的拐点 */
export function damageOverTime(
  metric: GraphMetric | 'damage',
  seconds: number,
  attacker: CombatProfile,
  target: GraphTarget,
  params: GraphParams,
  options: GraphOptions,
): GraphPoint[] {
  const scene = sceneOf(attacker, target, params, options);
  const strikeOf = options.approach
    ? approachStrikes(seconds, attacker, target, params, options)
    : (weapon: CombatWeapon, { start, end }: Shot): Strike => ({
        start,
        end,
        damage: landed(weapon, scene),
      });
  /** 时刻 → 数值变化多少 */
  const changes = new Map<number, number>();
  const change = (time: number, amount: number) => {
    const key = Math.round(time * 1e6) / 1e6;
    changes.set(key, (changes.get(key) ?? 0) + amount);
  };

  const breaches: Strike[] = [];
  for (const [weapon, shots] of scheduleOf(attacker, seconds)) {
    for (const shot of shots) {
      const strike = strikeOf(weapon, shot);
      if (!strike || strike.damage === 0) {
        continue;
      }
      const { start, end } = strike;
      const damage = strike.damage * shot.power;
      if (weapon.breach) {
        // 命中一秒后开始每秒造成伤害
        const lasts = options.approach ? weapon.breach.seconds : Infinity;
        breaches.push({ start: start + 1, end: start + 1 + lasts, damage });
        if (!options.approach) {
          break;
        }
      } else if (metric === 'damage') {
        for (let tick = 0; tick < weapon.ticks.count; tick++) {
          change(start + (weapon.ticks.delay + tick * weapon.ticks.interval) / 1000, damage);
        }
      } else {
        const amount = metric === 'volley' ? damage : (damage * weapon.ticks.count) / (end - start);
        change(start, amount);
        change(end, -amount);
      }
    }
  }
  let breach = 0;
  const steps = strongestBreach(breaches);
  steps.forEach(({ x, y }, index) => {
    if (metric !== 'damage') {
      change(x, y - breach);
      breach = y;
      return;
    }
    const until = Math.min(steps[index + 1]?.x ?? x, seconds + 1);
    for (let time = x; y > 0 && time < until - 1e-6; time++) {
      change(time, y);
    }
  });

  const points: GraphPoint[] = [];
  let value = 0;
  for (const time of [...changes.keys()].sort((a, b) => a - b)) {
    if (time > seconds) {
      break;
    }
    const next = value + changes.get(time)!;
    if (Math.abs(next - value) > 1e-9 * Math.max(1, Math.abs(value))) {
      points.push({ x: time, y: Math.max(0, value) }, { x: time, y: Math.max(0, next) });
    }
    value = next;
  }
  const first = points[0];
  return [
    ...(first && first.x <= 0 ? [] : [{ x: 0, y: 0 }]),
    ...(first && first.x <= 0 ? points.slice(1) : points),
    { x: seconds, y: Math.max(0, value) },
  ];
}

/** 横轴自动画到哪里：武器基本打不到的地方、目标速度和信号半径的两倍左右 */
export function autoRange(
  axis: GraphAxis | 'time',
  attacker: CombatProfile,
  targets: GraphTarget[],
): number {
  const nice = (value: number): number => {
    const step = 10 ** Math.floor(Math.log10(value)) / 2;
    return Math.ceil(value / step - 1e-9) * step;
  };
  const finite = (values: number[], fallback: number): number => {
    const usable = values.filter((value) => Number.isFinite(value) && value > 0);
    return usable.length > 0 ? Math.max(...usable) : fallback;
  };
  switch (axis) {
    case 'time':
      return 120;
    case 'targetSpeed':
      return nice(
        finite(
          targets.map((target) => target.speed.value),
          1500,
        ) * 1.2,
      );
    case 'targetSignature':
      return nice(
        finite(
          targets.map((target) => target.signature.value),
          250,
        ) * 2,
      );
    case 'distance': {
      const reaches = attacker.weapons.map((weapon) => {
        if (weapon.flight) {
          return weapon.flight.far * 1.1;
        }
        // 跟得上目标的无人机、舰载机能打到控制距离
        return weapon.kind === 'drone' && weapon.speed > 1
          ? attacker.droneRange * 1.1
          : weapon.optimal + 2.5 * weapon.falloff;
      });
      return nice(Math.min(finite(reaches, 50_000), 300_000));
    }
  }
}

const SAMPLES = 160;
/** 相邻两点差得多时继续对半细分，让射程边缘的陡降画得竖直 */
const REFINE_DEPTH = 7;

/** 一条曲线的取点；目标、装配在 0 到 `range` 之间的表现 */
export function damageCurve(
  axis: GraphAxis | 'time',
  metric: GraphMetric | 'damage',
  range: number,
  attacker: CombatProfile,
  target: GraphTarget,
  params: GraphParams,
  options: GraphOptions,
): GraphPoint[] {
  if (axis === 'time') {
    return damageOverTime(metric, range, attacker, target, params, options);
  }
  const at = (x: number): GraphPoint => ({
    x,
    y: damageAt(axis, x, metric === 'volley' ? 'volley' : 'dps', attacker, target, params, options),
  });
  const points = Array.from({ length: SAMPLES + 1 }, (_, index) => at((range * index) / SAMPLES));
  const jump = Math.max(...points.map((point) => point.y)) * 0.04;
  const between = (left: GraphPoint, right: GraphPoint, depth: number): GraphPoint[] => {
    if (depth === 0 || Math.abs(left.y - right.y) <= jump) {
      return [];
    }
    const middle = at((left.x + right.x) / 2);
    return [...between(left, middle, depth - 1), middle, ...between(middle, right, depth - 1)];
  };
  return points.flatMap((point, index) =>
    index === 0 ? [point] : [...between(points[index - 1]!, point, REFINE_DEPTH), point],
  );
}

/** 曲线在横轴某处的值：阶梯线取左边的点，平滑线取两点之间的比例 */
export function curveValue(points: GraphPoint[], x: number, stepped: boolean): number {
  let low = 0;
  let high = points.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (points[middle]!.x <= x) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  const left = points[low];
  const right = points[low + 1];
  if (!left) {
    return 0;
  }
  return stepped || !right || right.x === left.x
    ? left.y
    : left.y + ((right.y - left.y) * (x - left.x)) / (right.x - left.x);
}

/** 预设或自定义的目标：没有自己的叠加惩罚，信号半径可以是无穷大 */
export const profileTarget = (profile: {
  resists: DamageVector;
  speed: number;
  signature: number | null;
  radius: number;
  hp?: number | null;
}): GraphTarget => ({
  radius: profile.radius,
  speed: plainChain(profile.speed),
  signature: plainChain(profile.signature ?? Infinity),
  resists: profile.resists,
  hp: profile.hp ?? Infinity,
  webResistance: 1,
  paintResistance: 1,
  immune: false,
  capital: true,
  damageResistance: {},
});
