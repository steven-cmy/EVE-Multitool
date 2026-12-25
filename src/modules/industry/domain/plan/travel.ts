/**
 * 货船和技能（纯函数）。路上的时间见 shared/route/gateTime，跳跃的燃料、冷却和疲劳见 shared/route/jumpCost。
 */
import { alignSeconds, skilledAgility, type Flight } from '@/shared/route/gateTime';
import type { GateLimits } from '@/shared/route/gateLimits';
import { jumpRange } from '@/shared/route/jump';
import { hopFuel, skilledFuelPerLy } from '@/shared/route/jumpCost';

export interface ShipSpec {
  typeID: number;
  mass: number;
  /** 惯性系数 */
  agility: number;
  warp: number;
  speed: number;
  /** 跳跃疲劳的距离倍率 */
  fatigue?: number;
  /** 过星门的限制 */
  limits?: GateLimits;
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
  const agility = skilledAgility(base.agility, {
    command: level(TRAVEL_SKILLS.spaceshipCommand),
    evasive: level(TRAVEL_SKILLS.evasiveManeuvering),
    advanced: large ? level(TRAVEL_SKILLS.advancedSpaceshipCommand) : 0,
    freighter: hauler?.jump ? racial : 0,
  });
  return {
    ...base,
    agility,
    capacity: base.capacity * (1 + 0.05 * racial),
    jump: base.jump && {
      ...base.jump,
      rangeLy: jumpRange(base.jump.rangeLy, level(TRAVEL_SKILLS.jumpDriveCalibration), 20),
      fuelPerLy: skilledFuelPerLy(
        base.jump.fuelPerLy,
        level(TRAVEL_SKILLS.jumpFuelConservation),
        hauler?.jump ? level(TRAVEL_SKILLS.jumpFreighters) : 0,
      ),
    },
  };
}

export const jumpFuel = (ship: ShipSpec, lightYears: readonly number[]): number =>
  lightYears.reduce((sum, ly) => sum + hopFuel(ly, ship.jump?.fuelPerLy ?? 0), 0);

export const flightOf = (ship: ShipSpec): Flight => ({
  align: alignSeconds(ship),
  warp: ship.warp,
  speed: ship.speed,
});
