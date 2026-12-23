import type { Ammo, ControlTower, StarbaseData, StarbaseStructure } from './data';
import type { PlanRow } from './plan';

/**
 * 炮台的理论 DPS：弹药伤害 × 炮台伤害倍率 ÷ 射击间隔，再算上控制塔的加成。
 * 命中、目标抗性、装填和切换目标的时间都不算。
 */

/** 炮台能用的弹药：分组要对，炮台规定了尺寸时尺寸也要对 */
export const ammoFor = (structure: StarbaseStructure, data: StarbaseData): Ammo[] => {
  const { weapon } = structure;
  if (!weapon) return [];
  return (data.ammo ?? []).filter(
    (ammo) =>
      weapon.chargeGroups.includes(ammo.groupID) &&
      (weapon.chargeSize === undefined || weapon.chargeSize === ammo.size),
  );
};

export interface WeaponStats {
  dps: number;
  volley: number;
  /** 按 DAMAGE_TYPES 的顺序 */
  dpsByType: number[];
  /** 射击间隔（秒） */
  cycle: number;
  /** 炮是最佳射程，导弹是最大射程（米） */
  range: number;
  /** 失准范围（米）；导弹没有 */
  falloff?: number;
}

const withBonus = (value: number, percent = 0): number => value * (1 + percent / 100);

/** 一座炮台用某种弹药的数值；不是炮台时没有 */
export const weaponStats = (
  tower: ControlTower,
  structure: StarbaseStructure,
  ammo: Ammo,
): WeaponStats | undefined => {
  const { weapon } = structure;
  if (!weapon) return undefined;
  const bonus = tower.bonuses?.[structure.groupID] ?? {};
  const cycle = withBonus(weapon.cycle, bonus.cycle) / 1000;
  const multiplier = withBonus(weapon.damage, bonus.damage);
  const damage = ammo.damage.map((value) => value * multiplier);
  const volley = damage.reduce((sum, value) => sum + value, 0);
  const isMissile = weapon.velocity !== undefined;
  const range = isMissile
    ? withBonus((ammo.velocity ?? 0) * weapon.velocity!, bonus.velocity) *
      (((ammo.flightTime ?? 0) * (weapon.flightTime ?? 1)) / 1000)
    : withBonus(weapon.optimal ?? 0, bonus.optimal) * (ammo.range ?? 1);
  return {
    dps: volley / cycle,
    volley,
    dpsByType: damage.map((value) => value / cycle),
    cycle,
    range,
    ...(isMissile ? {} : { falloff: withBonus(weapon.falloff ?? 0, bonus.falloff) }),
  };
};

export interface AmmoStats {
  ammo: Ammo;
  stats: WeaponStats;
}

/** 一座炮台的全部弹药，DPS 高的在前，相同时射程远的在前 */
export const compareAmmo = (
  tower: ControlTower,
  structure: StarbaseStructure,
  data: StarbaseData,
): AmmoStats[] =>
  ammoFor(structure, data)
    .flatMap((ammo) => {
      const stats = weaponStats(tower, structure, ammo);
      return stats ? [{ ammo, stats }] : [];
    })
    .sort((a, b) => b.stats.dps - a.stats.dps || b.stats.range - a.stats.range);

export interface WeaponRow extends AmmoStats {
  row: PlanRow;
  structure: StarbaseStructure;
}

/** 配置里的炮台和正在用的弹药；没选弹药时用 DPS 最高的普通弹药 */
export const weaponRows = (
  tower: ControlTower,
  rows: readonly PlanRow[],
  data: StarbaseData,
): WeaponRow[] =>
  rows.flatMap((row) => {
    const structure = data.structureByID.get(row.typeID);
    if (!structure?.weapon) return [];
    const options = compareAmmo(tower, structure, data);
    const used =
      options.find((item) => item.ammo.typeID === row.ammo) ??
      options.find((item) => !item.ammo.faction) ??
      options[0];
    return used ? [{ row, structure, ...used }] : [];
  });

export interface WeaponTotals {
  dps: number;
  volley: number;
  dpsByType: number[];
}

/** 全部在线炮台同时开火的总和 */
export const weaponTotals = (rows: readonly WeaponRow[]): WeaponTotals =>
  rows
    .filter(({ row }) => row.online)
    .reduce<WeaponTotals>(
      (sum, { row, stats }) => ({
        dps: sum.dps + stats.dps * row.quantity,
        volley: sum.volley + stats.volley * row.quantity,
        dpsByType: sum.dpsByType.map((value, i) => value + stats.dpsByType[i]! * row.quantity),
      }),
      { dps: 0, volley: 0, dpsByType: [0, 0, 0, 0] },
    );
