import { computed, ref, watch } from 'vue';
import type { ShipInfo } from '@/modules/fitting/domain/shipFilter';
import { getTypeDogma, getType, CAPITAL_COLUMN } from '@/core/sde';
import { CORE_GROUP, REQUIRED_CORE_ATTRIBUTE } from '@/modules/fitting/domain/structureCore';
import { withDisplayStates } from '@/modules/fitting/domain/model';
import { fixedNumber } from '@/modules/fitting/domain/gameFormat';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
import type { BayKey } from '@/modules/fitting/ui/useFitBase';

export type FitViewDeps = Pick<
  ReturnType<typeof useFitBase>,
  'indexByType' | 'fit' | 'shipDogma' | 'stats' | 'attrOf' | 'shipCapacity' | 'i18n' | 'isStructure'
>;

export function useFitView(deps: FitViewDeps) {
  const { indexByType, fit, shipDogma, stats, attrOf, shipCapacity, i18n, isStructure } = deps;
  /** 浏览器船体过滤：当前舰船类型/船组/改装件尺寸 */
  const browserShip = computed<ShipInfo | undefined>(() => {
    const row = indexByType.value.get(fit.value.ship.type_id);
    if (!row) {
      return undefined;
    }
    const rigSize = shipDogma.value?.dogmaAttributes.find(
      (entry) => entry.attributeID === 1547,
    )?.value;
    const capital = row[CAPITAL_COLUMN];
    return {
      typeID: fit.value.ship.type_id,
      categoryID: row[1],
      groupID: row[2],
      rigSize,
      capital: capital === undefined ? undefined : capital > 0,
      coreTypeID: attrOf(shipDogma.value, REQUIRED_CORE_ATTRIBUTE) || undefined,
    };
  });

  /* ---------- 圆环外的资源弧、硬点点阵、货舱容量 ---------- */
  /**
   * 资源弧：已用 ÷ 舰船总量。总量用引擎算出的当前舰船属性（含技能）；
   * 引擎还没算完时先用舰船 SDE 属性（cpuOutput 48 / powerOutput 11 / upgradeCapacity 1132）。
   */
  const gauges = computed(() => {
    const s = stats.value;
    if (s) {
      return {
        cpu: { used: s.cpuUsed, total: s.cpuOutput },
        power: { used: s.powerUsed, total: s.powerOutput },
        calibration: { used: s.calibrationUsed, total: s.calibration },
      };
    }
    const dogma = shipDogma.value;
    return dogma
      ? {
          cpu: { used: 0, total: attrOf(dogma, 48) },
          power: { used: 0, total: attrOf(dogma, 11) },
          calibration: { used: 0, total: attrOf(dogma, 1132) },
        }
      : undefined;
  });

  /** 已占用的炮台 / 发射器硬点：看高槽装备带的 turretFitted(42) / launcherFitted(40) 效果 */
  const hardpointsUsed = ref({ turret: 0, launcher: 0 });
  /** 高槽里能分组的装备：炮台和发射器 */
  const weaponTypes = ref<Set<number>>(new Set());

  watch(
    () => fit.value.items,
    async (items) => {
      let turret = 0;
      let launcher = 0;
      const weapons = new Set<number>();
      for (const item of items) {
        if (item.slot.type !== 'high') {
          continue;
        }
        const dogma = await getTypeDogma(item.type_id);
        const effects = (dogma?.dogmaEffects ?? []).map((effect) => effect.effectID);
        if (effects.includes(42) || effects.includes(40)) {
          weapons.add(item.type_id);
        }
        if (effects.includes(42)) {
          turret++;
        } else if (effects.includes(40)) {
          launcher++;
        }
      }
      hardpointsUsed.value = { turret, launcher };
      weaponTypes.value = weapons;
    },
    { immediate: true },
  );

  const hardpoints = computed(() => ({
    turret: { used: hardpointsUsed.value.turret, total: stats.value?.slots.turret ?? 0 },
    launcher: { used: hardpointsUsed.value.launcher, total: stats.value?.slots.launcher ?? 0 },
  }));

  /** 能开启的装备（有默认效果）和能超载的装备（有 heatDamage(1211) 属性） */
  const caps = ref<{ activatable: Set<number>; heatable: Set<number> }>();

  watch(
    () => fit.value.items,
    async (items) => {
      const activatable = new Set<number>();
      const heatable = new Set<number>();
      for (const item of items) {
        if (item.slot.type !== 'high' && item.slot.type !== 'medium' && item.slot.type !== 'low') {
          continue;
        }
        const dogma = await getTypeDogma(item.type_id);
        const isActive = dogma?.dogmaEffects.some((effect) => effect.isDefault) ?? false;
        if (isActive) {
          activatable.add(item.type_id);
        }
        // 能开启的装备和带 heatDamage(1211) 的装备都可以过热
        if (isActive || dogma?.dogmaAttributes.some((entry) => entry.attributeID === 1211)) {
          heatable.add(item.type_id);
        }
      }
      caps.value = { activatable, heatable };
    },
    { immediate: true },
  );

  /** 圆环和槽位列表显示用的装配：被动装备不会显示成“开启” */
  const displayFit = computed(() => withDisplayStates(fit.value, caps.value));

  /** 无人机舱 / 货舱 / 舰载机仓已用体积（物品体积 × 数量，体积来自 SDE） */
  const bayUsed = ref({ drone: 0, cargo: 0, fighter: 0 });

  watch(
    () => fit.value.items,
    async (items) => {
      let drone = 0;
      let cargo = 0;
      let fighter = 0;
      for (const item of items) {
        if (
          item.slot.type !== 'drone_bay' &&
          item.slot.type !== 'cargo' &&
          item.slot.type !== 'fighter_bay'
        ) {
          continue;
        }
        const type = await getType(item.type_id);
        // 量子核心装在核心室里，不占货柜
        if (item.slot.type === 'cargo' && type?.groupID === CORE_GROUP && isStructure.value) {
          continue;
        }
        const volume = (type?.volume ?? 0) * (item.quantity ?? 1);
        if (item.slot.type === 'drone_bay') {
          drone += volume;
        } else if (item.slot.type === 'fighter_bay') {
          fighter += volume;
        } else {
          cargo += volume;
        }
      }
      bayUsed.value = { drone, cargo, fighter };
    },
    { immediate: true },
  );

  const bays = computed(() => ({
    drone: bayUsed.value.drone,
    cargo: bayUsed.value.cargo,
    fighter: bayUsed.value.fighter,
    droneCapacity: stats.value?.drones.bayCapacity ?? attrOf(shipDogma.value, 283),
    cargoCapacity: shipCapacity.value,
    fighterCapacity: attrOf(shipDogma.value, 2055),
  }));

  const implantCount = computed(
    () => fit.value.items.filter((item) => item.slot.type === 'implant').length,
  );
  const boosterCount = computed(
    () => fit.value.items.filter((item) => item.slot.type === 'booster').length,
  );

  /** art 是客户端图标名，没有对应图标的舱位用字符 icon */
  type BayChip = { key: BayKey; icon: string; art?: string; label: string; value: string };
  const bayChips = computed<BayChip[]>(() => {
    const all: BayChip[] = [
      {
        key: 'cargo',
        icon: '▣',
        label: i18n.t('fitting.window.dock.cargo'),
        value: `${fixedNumber(bays.value.cargo, 1)} / ${fixedNumber(bays.value.cargoCapacity, 1)} m³`,
      },
      {
        key: 'drones',
        icon: '✈',
        art: 'filtericondrones',
        label: i18n.t('fitting.window.dock.drones'),
        value: `${fixedNumber(bays.value.drone, 1)} / ${fixedNumber(bays.value.droneCapacity, 1)} m³`,
      },
    ];
    if (bays.value.fighterCapacity > 0) {
      all.push({
        key: 'fighters',
        icon: '✦',
        label: i18n.t('fitting.window.dock.fighters'),
        value: `${fixedNumber(bays.value.fighter, 1)} / ${fixedNumber(bays.value.fighterCapacity, 1)} m³`,
      });
    }
    all.push(
      {
        key: 'implants',
        icon: '◇',
        label: i18n.t('fitting.window.dock.implants'),
        value: `${implantCount.value}/10`,
      },
      {
        key: 'boosters',
        icon: '✧',
        label: i18n.t('fitting.window.dock.boosters'),
        value: `${boosterCount.value}`,
      },
    );
    if (!isStructure.value) {
      return all;
    }
    // 建筑没有普通货柜、无人机、植入体和增效剂；导入的装配里真有时仍然显示，方便去掉
    const present: Partial<Record<BayKey, boolean>> = {
      cargo: bays.value.cargo > 0,
      drones: bays.value.drone > 0,
      implants: implantCount.value > 0,
      boosters: boosterCount.value > 0,
    };
    return all.filter((chip) => present[chip.key] ?? true);
  });
  return { browserShip, gauges, hardpoints, weaponTypes, caps, displayFit, bays, bayChips };
}
