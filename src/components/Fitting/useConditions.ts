import { computed, ref } from 'vue';

/**
 * 装配的计算条件：伤害类型占比、反应式装甲、星域安全等级、增效剂副作用、放出的无人机。
 * 写进 localStorage（只保存这些条件，不含装配本身）。
 */

export type DamagePreset = 'uniform' | 'em' | 'thermal' | 'kinetic' | 'explosive' | 'custom';
export type SecurityLevel = 'high_sec' | 'low_sec' | 'null_sec' | 'wormhole';

export const DAMAGE_PRESETS: Record<Exclude<DamagePreset, 'custom'>, Record<string, number>> = {
  uniform: { em: 0.25, thermal: 0.25, kinetic: 0.25, explosive: 0.25 },
  em: { em: 1, thermal: 0, kinetic: 0, explosive: 0 },
  thermal: { em: 0, thermal: 1, kinetic: 0, explosive: 0 },
  kinetic: { em: 0, thermal: 0, kinetic: 1, explosive: 0 },
  explosive: { em: 0, thermal: 0, kinetic: 0, explosive: 1 },
};

const STORAGE_KEY = 'fitting-conditions';

export function useConditions() {
  const damagePreset = ref<DamagePreset>('uniform');
  const damage = ref<Record<string, number>>({ ...DAMAGE_PRESETS.uniform });
  const reactiveAdapt = ref(true);
  const security = ref<SecurityLevel>('high_sec');
  const sideEffectText = ref('');
  const activeDrones = ref<Record<number, number>>({});
  const activeFighters = ref<Record<number, number>>({});
  const boosterEffectsEnabled = ref<Record<number, boolean>>({});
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
        security?: SecurityLevel;
        sideEffectText?: string;
        activeDrones?: Record<string, number>;
        activeFighters?: Record<number, number>;
        boosterEffectsEnabled?: Record<number, boolean>;
        boosterSideEffectIDs?: Record<number, number[]>;
      };
      if (parsed.damagePreset) damagePreset.value = parsed.damagePreset;
      if (parsed.damage) damage.value = { ...damage.value, ...parsed.damage };
      if (typeof parsed.reactiveAdapt === 'boolean') reactiveAdapt.value = parsed.reactiveAdapt;
      if (parsed.security) security.value = parsed.security;
      if (typeof parsed.sideEffectText === 'string') sideEffectText.value = parsed.sideEffectText;
      if (parsed.activeDrones) {
        activeDrones.value = Object.fromEntries(
          Object.entries(parsed.activeDrones).map(([id, count]) => [Number(id), Number(count)]),
        );
      }
      if (parsed.activeFighters) {
        activeFighters.value = Object.fromEntries(
          Object.entries(parsed.activeFighters).map(([id, count]) => [Number(id), Number(count)]),
        );
      }
      if (parsed.boosterEffectsEnabled) {
        boosterEffectsEnabled.value = Object.fromEntries(
          Object.entries(parsed.boosterEffectsEnabled).map(([id, enabled]) => [
            Number(id),
            Boolean(enabled),
          ]),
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
          security: security.value,
          sideEffectText: sideEffectText.value,
          activeDrones: activeDrones.value,
          activeFighters: activeFighters.value,
          boosterEffectsEnabled: boosterEffectsEnabled.value,
          boosterSideEffectIDs: boosterSideEffectIDs.value,
        }),
      );
    } catch {
      // 忽略存储错误
    }
  };

  const setDamagePreset = (preset: DamagePreset) => {
    damagePreset.value = preset;
    if (preset !== 'custom') {
      damage.value = { ...DAMAGE_PRESETS[preset] };
    }
  };

  const setDamageShare = (type: string, percent: number | null) => {
    damage.value = { ...damage.value, [type]: Math.max(0, Math.min(100, percent ?? 0)) / 100 };
    damagePreset.value = 'custom';
  };

  const setDroneActive = (typeID: number, count: number) => {
    activeDrones.value = { ...activeDrones.value, [typeID]: Math.max(0, Math.round(count)) };
  };

  const damageProfile = computed(() => ({
    em: Number(damage.value.em ?? 0),
    thermal: Number(damage.value.thermal ?? 0),
    kinetic: Number(damage.value.kinetic ?? 0),
    explosive: Number(damage.value.explosive ?? 0),
  }));

  const sideEffectIDs = computed(() =>
    sideEffectText.value
      .split(/[,\s]+/)
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isFinite(value) && value > 0),
  );

  restore();

  return {
    damagePreset,
    damage,
    reactiveAdapt,
    security,
    sideEffectText,
    activeDrones,
    activeFighters,
    boosterEffectsEnabled,
    boosterSideEffectIDs,
    damageProfile,
    sideEffectIDs,
    setDamagePreset,
    setDamageShare,
    setDroneActive,
    save,
  };
}

export type Conditions = ReturnType<typeof useConditions>;
