/**
 * 货船在路上要多久、跳货要多少同位素（纯函数）。
 *
 * 跃迁分加速、巡航、减速三段，对齐时间 = −ln(0.25) × 惯性系数 × 质量 ÷ 10^6（EVE University：Warp time calculation、Acceleration）。
 * 跳跃燃料 = 光年 × 每光年用量 × 技能减免，冷却和疲劳按 EVE University：Jump drives；货船类的疲劳距离按 10% 算。
 * 官方没写燃料怎么取整，这里每跳向上取整。
 */
import { jumpRange } from '@/modules/map/domain/jump';

const AU = 149_597_870_700;
/** 两座星门之间平均跃迁多远：SDE 里同星系星门两两距离的中位数约 24 AU */
export const GATE_WARP_AU = 24;
/** 过一次星门的加载和脱离隐形，估计值 */
export const GATE_SECONDS = 10;

export interface ShipSpec {
  typeID: number;
  mass: number;
  /** 惯性系数（SDE 属性 70） */
  agility: number;
  /** 跃迁速度 AU/s */
  warp: number;
  /** 最大速度 m/s */
  speed: number;
  capacity: number;
  jump?: { rangeLy: number; fuelTypeID: number; fuelPerLy: number };
}

/** 技能 typeID */
export const TRAVEL_SKILLS = {
  spaceshipCommand: 3327,
  evasiveManeuvering: 3453,
  advancedSpaceshipCommand: 20342,
  jumpDriveCalibration: 21611,
  jumpFuelConservation: 21610,
  jumpFreighters: 29029,
} as const;

/** 可选的货船；racial 是加货舱的那个技能，align 表示它还减惯性 */
export const HAULERS: readonly { typeID: number; racial: number; jump: boolean }[] = [
  { typeID: 648, racial: 3342, jump: false },
  { typeID: 20185, racial: 20526, jump: false },
  { typeID: 20183, racial: 20524, jump: false },
  { typeID: 20187, racial: 20527, jump: false },
  { typeID: 20189, racial: 20528, jump: false },
  { typeID: 28844, racial: 20526, jump: true },
  { typeID: 28850, racial: 20524, jump: true },
  { typeID: 28848, racial: 20527, jump: true },
  { typeID: 28846, racial: 20528, jump: true },
];
export const DEFAULT_HAULER = 20185;
export const DEFAULT_JUMP_HAULER = 28844;

export type LevelOf = (skillID: number) => number;

/** 把技能加成算进船的数值；不在上面列表里的船没有货舱加成 */
export function skilledShip(base: ShipSpec, level: LevelOf): ShipSpec {
  const hauler = HAULERS.find((entry) => entry.typeID === base.typeID);
  const racial = hauler ? level(hauler.racial) : 0;
  const large = base.typeID !== 648;
  const agility =
    base.agility *
    (1 - 0.02 * level(TRAVEL_SKILLS.spaceshipCommand)) *
    (1 - 0.05 * level(TRAVEL_SKILLS.evasiveManeuvering)) *
    (large ? 1 - 0.05 * level(TRAVEL_SKILLS.advancedSpaceshipCommand) : 1) *
    (hauler?.jump ? 1 - 0.05 * racial : 1);
  return {
    ...base,
    agility,
    capacity: base.capacity * (1 + 0.05 * racial),
    jump: base.jump && {
      ...base.jump,
      rangeLy: jumpRange(base.jump.rangeLy, level(TRAVEL_SKILLS.jumpDriveCalibration), 20),
      fuelPerLy:
        base.jump.fuelPerLy *
        (1 - 0.1 * level(TRAVEL_SKILLS.jumpFuelConservation)) *
        (hauler?.jump ? 1 - 0.1 * level(TRAVEL_SKILLS.jumpFreighters) : 1),
    },
  };
}

export const alignSeconds = (ship: Pick<ShipSpec, 'mass' | 'agility'>): number => -Math.log(0.25) * ship.agility * ship.mass * 1e-6;

export function warpSeconds(distanceAu: number, warp: number, speed: number): number {
  const accel = warp;
  const decel = Math.min(warp / 3, 2);
  const exit = Math.min(100, speed / 2);
  const distance = distanceAu * AU;
  const top = warp * AU;
  const slowing = top / decel;
  if (distance < AU + slowing) {
    // 短途到不了最高速度
    const peak = (distance * accel * decel) / (accel + decel);
    return Math.log(peak / accel) / accel + Math.log(peak / exit) / decel;
  }
  return Math.log(AU) / accel + Math.log(top / exit) / decel + (distance - AU - slowing) / top;
}

/** 走 jumps 道星门的单程时间：每个星系跃迁一次，包括起点和终点 */
export function gateSeconds(ship: ShipSpec, jumps: number): number {
  if (jumps <= 0) return 0;
  return (jumps + 1) * (alignSeconds(ship) + warpSeconds(GATE_WARP_AU, ship.warp, ship.speed)) + jumps * GATE_SECONDS;
}

export const jumpFuel = (ship: ShipSpec, lightYears: readonly number[]): number =>
  lightYears.reduce((sum, ly) => sum + Math.ceil(ly * (ship.jump?.fuelPerLy ?? 0) - 1e-9), 0);

/** 连续跳跃要等的冷却，最后一跳之后不用等；疲劳在等待时按 1:1 消退。货船只按一成距离算疲劳 */
export function jumpWaitSeconds(lightYears: readonly number[], hauler = true): number {
  let fatigue = 0;
  let minutes = 0;
  lightYears.forEach((ly, index) => {
    const effective = hauler ? ly * 0.1 : ly;
    const cooldown = Math.min(30, Math.max(fatigue / 10, 1 + effective));
    fatigue = Math.min(300, Math.max(fatigue, 10) * (1 + effective));
    if (index === lightYears.length - 1) return;
    minutes += cooldown;
    fatigue = Math.max(0, fatigue - cooldown);
  });
  return minutes * 60;
}
