/**
 * 生成 public/sde/starbases.json（母星工具用）：控制塔、其他母星建筑、燃料表和炮台弹药。全部来自 SDE。
 * 这里只做收集与整理，下载由 build-sde-index.mjs 负责。
 */

const STARBASE_CATEGORY = 23;
const CONTROL_TOWER_GROUP = 365;
/** controlTowerResources 的 purpose：1 是平时在线消耗，4 是增强时消耗 */
const PURPOSE = { online: 1, reinforced: 4 };
const ATTR = {
  hull: 9,
  powerOutput: 11,
  power: 30,
  cpuOutput: 48,
  cpu: 50,
  shield: 263,
  armor: 265,
  /** 控制塔尺寸：1 小、2 中、3 大 */
  size: 1031,
  securityMax: 1032,
  /** 锶包合物舱容量（普通燃料舱是物品自带的 capacity） */
  strontiumBay: 1233,
  securityMin: 1946,
};
/** 炮台分组：激光、混合、射弹、导弹 */
const LASER = 430;
const HYBRID = 449;
const PROJECTILE = 426;
const MISSILE = 417;
const WEAPON_GROUPS = new Set([LASER, HYBRID, PROJECTILE, MISSILE]);
const WEAPON_ATTR = {
  /** 射击间隔（毫秒） */
  cycle: 51,
  optimal: 54,
  damage: 64,
  lockRange: 76,
  chargeSize: 128,
  falloff: 158,
  missileDamage: 212,
  missileCycle: 506,
  missileVelocity: 645,
  missileFlightTime: 646,
};
const CHARGE_GROUPS = [604, 605, 606, 609, 610];
/** 电磁、热能、动能、爆炸 */
const AMMO_DAMAGE = [114, 118, 117, 116];
const AMMO_ATTR = { velocity: 37, range: 120, flightTime: 281, metaGroup: 1692 };
const FACTION_META = 4;
/** 控制塔对各类炮台的加成（百分比）：属性 ID → 炮台分组和作用的数值 */
const TOWER_BONUS = [
  [728, LASER, 'damage'],
  [750, LASER, 'optimal'],
  [766, HYBRID, 'damage'],
  [752, PROJECTILE, 'optimal'],
  [753, PROJECTILE, 'falloff'],
  [754, PROJECTILE, 'cycle'],
  [755, MISSILE, 'cycle'],
  [792, MISSILE, 'velocity'],
];

const weaponOf = (values) => {
  const get = (id, fallback) => values.get(id) ?? fallback;
  const common = {
    lockRange: get(WEAPON_ATTR.lockRange, 0),
    chargeGroups: CHARGE_GROUPS.filter((id) => values.get(id)).map((id) => values.get(id)),
    ...(values.has(WEAPON_ATTR.chargeSize)
      ? { chargeSize: values.get(WEAPON_ATTR.chargeSize) }
      : {}),
  };
  return values.has(WEAPON_ATTR.missileCycle)
    ? {
        ...common,
        cycle: get(WEAPON_ATTR.missileCycle, 0),
        damage: get(WEAPON_ATTR.missileDamage, 1),
        velocity: get(WEAPON_ATTR.missileVelocity, 1),
        flightTime: get(WEAPON_ATTR.missileFlightTime, 1),
      }
    : {
        ...common,
        cycle: get(WEAPON_ATTR.cycle, 0),
        damage: get(WEAPON_ATTR.damage, 1),
        optimal: get(WEAPON_ATTR.optimal, 0),
        falloff: get(WEAPON_ATTR.falloff, 0),
      };
};
/** 电磁、热能、动能、爆炸：控制塔护盾的承伤比例，以及强化阵列的倍率 */
const SHIELD_RESONANCE = [271, 274, 273, 272];
const RESONANCE_MULTIPLIER = [133, 130, 131, 132];

export function createStarbasesCollector() {
  /** groupID → 各语言名称 */
  const groups = new Map();
  const types = new Map();
  const dogma = new Map();
  /** 全部已发布物品的体积；燃料属于别的分类，读到燃料表时才知道要哪些 */
  const volumes = new Map();
  /** 物品 → 分组。弹药属于别的分类，读完炮台才知道要哪些，所以先记下带伤害的物品 */
  const typeGroups = new Map();
  const damaging = new Map();
  /** typeID → 燃料表 */
  const resources = new Map();

  return {
    addGroup(record) {
      if (record.categoryID === STARBASE_CATEGORY) groups.set(record.groupID, record.name ?? {});
    },
    /** 要在 addGroup 之后调用 */
    addType(record) {
      if (record.published !== true) return;
      volumes.set(record.typeID, record.volume ?? 0);
      typeGroups.set(record.typeID, record.groupID);
      if (groups.has(record.groupID)) types.set(record.typeID, record);
    },
    addDogma(record) {
      if (!typeGroups.has(record.typeID)) return;
      const attributes = record.dogmaAttributes ?? [];
      const values = () => new Map(attributes.map((a) => [a.attributeID, a.value]));
      if (types.has(record.typeID)) {
        dogma.set(record.typeID, values());
      } else if (attributes.some((a) => a.value > 0 && AMMO_DAMAGE.includes(a.attributeID))) {
        damaging.set(record.typeID, values());
      }
    },
    addResources(record) {
      if (types.has(record.typeID)) resources.set(record.typeID, record.resources ?? []);
    },
    finish() {
      const towers = [];
      const structures = [];
      const usedVolumes = {};
      const fuelOf = (row) => {
        usedVolumes[row.resourceTypeID] = volumes.get(row.resourceTypeID) ?? 0;
        return { typeID: row.resourceTypeID, perHour: row.quantity };
      };
      for (const [typeID, record] of [...types].sort((a, b) => a[0] - b[0])) {
        const values = dogma.get(typeID) ?? new Map();
        const get = (id, fallback = 0) => values.get(id) ?? fallback;
        if (record.groupID !== CONTROL_TOWER_GROUP) {
          const multipliers = RESONANCE_MULTIPLIER.map((id) => get(id, 1));
          structures.push({
            typeID,
            groupID: record.groupID,
            cpu: get(ATTR.cpu),
            power: get(ATTR.power),
            ...(values.has(ATTR.securityMax) ? { securityMax: get(ATTR.securityMax) } : {}),
            ...(values.has(ATTR.securityMin) ? { securityMin: get(ATTR.securityMin) } : {}),
            ...(multipliers.some((value) => value !== 1) ? { resonance: multipliers } : {}),
            ...(WEAPON_GROUPS.has(record.groupID) ? { weapon: weaponOf(values) } : {}),
          });
          continue;
        }
        const rows = resources.get(typeID) ?? [];
        const online = rows.filter((row) => row.purpose === PURPOSE.online);
        const fuel = online.find((row) => !row.factionID);
        const strontium = rows.find((row) => row.purpose === PURPOSE.reinforced);
        // 没有燃料表的控制塔算不了消耗，不收
        if (!fuel || !strontium) continue;
        const bonuses = {};
        for (const [id, groupID, field] of TOWER_BONUS) {
          if (get(id)) (bonuses[groupID] ??= {})[field] = get(id);
        }
        towers.push({
          typeID,
          size: get(ATTR.size),
          cpu: get(ATTR.cpuOutput),
          power: get(ATTR.powerOutput),
          shield: get(ATTR.shield),
          armor: get(ATTR.armor),
          hull: get(ATTR.hull),
          resonance: SHIELD_RESONANCE.map((id) => get(id, 1)),
          fuelBay: record.capacity ?? 0,
          strontiumBay: get(ATTR.strontiumBay),
          bonuses,
          fuel: fuelOf(fuel),
          strontium: fuelOf(strontium),
          /** 只有在这个势力的主权星系、安全等级不低于 minSecurity 时才消耗的宪章 */
          charters: online
            .filter((row) => row.factionID)
            .map((row) => ({
              ...fuelOf(row),
              factionID: row.factionID,
              minSecurity: row.minSecurityLevel ?? 0,
            }))
            .sort((a, b) => a.factionID - b.factionID),
        });
      }
      const usedGroups = new Set(structures.map((row) => row.groupID));
      const weapons = structures.flatMap((row) => (row.weapon ? [row.weapon] : []));
      const ammo = [];
      for (const [typeID, values] of [...damaging].sort((a, b) => a[0] - b[0])) {
        const groupID = typeGroups.get(typeID);
        const size = values.get(WEAPON_ATTR.chargeSize);
        const fits = weapons.some(
          (weapon) =>
            weapon.chargeGroups.includes(groupID) &&
            (weapon.chargeSize === undefined || weapon.chargeSize === size),
        );
        if (!fits) continue;
        ammo.push({
          typeID,
          groupID,
          damage: AMMO_DAMAGE.map((id) => values.get(id) ?? 0),
          ...(size === undefined ? {} : { size }),
          ...(values.has(AMMO_ATTR.range) ? { range: values.get(AMMO_ATTR.range) } : {}),
          ...(values.has(AMMO_ATTR.flightTime)
            ? {
                velocity: values.get(AMMO_ATTR.velocity) ?? 0,
                flightTime: values.get(AMMO_ATTR.flightTime),
              }
            : {}),
          ...(values.get(AMMO_ATTR.metaGroup) === FACTION_META ? { faction: true } : {}),
        });
      }
      return {
        groups: Object.fromEntries([...groups].filter(([id]) => usedGroups.has(id))),
        towers,
        structures,
        volumes: usedVolumes,
        ammo,
      };
    },
  };
}
