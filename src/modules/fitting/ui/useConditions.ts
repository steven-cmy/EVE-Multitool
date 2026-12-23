import { computed, ref } from 'vue';
import { DAMAGE_PRESETS } from '@/modules/fitting/domain/damageProfiles';

/**
 * 装配的计算条件：伤害类型占比、反应式装甲、增效剂副作用、放出的无人机。
 * 写进 localStorage（只保存这些条件，不含装配本身）。
 */

/** uniform、单一类型、npc:<势力>、ammo:<typeID> 或 custom */
export type DamagePreset = string;
export const SECURITY_LEVELS = ['high_sec', 'low_sec', 'null_sec', 'wormhole'] as const;
export type SecurityLevel = (typeof SECURITY_LEVELS)[number];

/** 舰船不提供安全等级选项：按 0.0 计算，这里什么装备都能开启。建筑另有选项（structureSecurity） */
export const FITTING_SECURITY: SecurityLevel = 'null_sec';

const STORAGE_KEY = 'fitting-conditions';

export function useConditions() {
  const damagePreset = ref<DamagePreset>('uniform');
  const damage = ref<Record<string, number>>({ ...DAMAGE_PRESETS.uniform });
  const reactiveAdapt = ref(true);
  /** 建筑所在星系的安全等级：影响改装件加成和能上线的装备 */
  const structureSecurity = ref<SecurityLevel>(FITTING_SECURITY);
  /** 键见 model.ts 的 droneKey：普通无人机是 typeID，突变无人机带上数值 */
  const activeDrones = ref<Record<string, number>>({});
  const activeFighters = ref<Record<number, number>>({});
  /** 每种增效剂打开的副作用 effectID；没有记录时沿用装配自带的 */
  const boosterSideEffectIDs = ref<Record<number, number[]>>({});

  const restore = () => {
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw) as {
        damagePreset?: DamagePreset;
        damage?: Record<string, number>;
        reactiveAdapt?: boolean;
        structureSecurity?: SecurityLevel;
        activeDrones?: Record<string, number>;
        activeFighters?: Record<number, number>;
        boosterSideEffectIDs?: Record<number, number[]>;
      };
      if (parsed.damagePreset) damagePreset.value = parsed.damagePreset;
      if (parsed.damage) damage.value = { ...damage.value, ...parsed.damage };
      if (typeof parsed.reactiveAdapt === 'boolean') reactiveAdapt.value = parsed.reactiveAdapt;
      if (parsed.structureSecurity && SECURITY_LEVELS.includes(parsed.structureSecurity)) {
        structureSecurity.value = parsed.structureSecurity;
      }
      if (parsed.activeDrones) {
        activeDrones.value = Object.fromEntries(
          Object.entries(parsed.activeDrones).map(([key, count]) => [key, Number(count)]),
        );
      }
      if (parsed.activeFighters) {
        activeFighters.value = Object.fromEntries(
          Object.entries(parsed.activeFighters).map(([id, count]) => [Number(id), Number(count)]),
        );
      }
      if (parsed.boosterSideEffectIDs) {
        boosterSideEffectIDs.value = Object.fromEntries(
          Object.entries(parsed.boosterSideEffectIDs).map(([id, effects]) => [
            Number(id),
            (effects as number[]).filter((effect) => Number.isFinite(effect)),
          ]),
        );
      }
    } catch {
      // 忽略损坏的本地存储
    }
  };

  const save = () => {
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          damagePreset: damagePreset.value,
          damage: damage.value,
          reactiveAdapt: reactiveAdapt.value,
          structureSecurity: structureSecurity.value,
          activeDrones: activeDrones.value,
          activeFighters: activeFighters.value,
          boosterSideEffectIDs: boosterSideEffectIDs.value,
        }),
      );
    } catch {
      // 忽略存储错误
    }
  };

  const setDamagePreset = (preset: DamagePreset) => {
    damagePreset.value = preset;
    const shares = DAMAGE_PRESETS[preset];
    if (shares) {
      damage.value = { ...shares };
    }
  };

  const setDamageShare = (type: string, percent: number | null) => {
    damage.value = { ...damage.value, [type]: Math.max(0, Math.min(100, percent ?? 0)) / 100 };
    damagePreset.value = 'custom';
  };

  const setDroneActive = (key: string, count: number) => {
    activeDrones.value = { ...activeDrones.value, [key]: Math.max(0, Math.round(count)) };
  };

  const damageProfile = computed(() => ({
    em: Number(damage.value.em ?? 0),
    thermal: Number(damage.value.thermal ?? 0),
    kinetic: Number(damage.value.kinetic ?? 0),
    explosive: Number(damage.value.explosive ?? 0),
  }));

  restore();

  return {
    damagePreset,
    damage,
    reactiveAdapt,
    structureSecurity,
    activeDrones,
    activeFighters,
    boosterSideEffectIDs,
    damageProfile,
    setDamagePreset,
    setDamageShare,
    setDroneActive,
    save,
  };
}

export type Conditions = ReturnType<typeof useConditions>;
