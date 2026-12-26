import { ref, computed, watch } from 'vue';
import { type SdeType, listTypeIdsByGroup, getType, pickLocale } from '@/core/sde';
import type { Stance } from '@/modules/items';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';
import { useFitEdit } from '@/modules/fitting/ui/useFitEdit';
import { useFitEngine } from '@/modules/fitting/ui/useFitEngine';

/** 模式名 → 船体的姿势；其他舰船的模式不变形 */
const STANCES: [RegExp, Stance][] = [
  [/ Defense Mode$/, 'defense'],
  [/ Propulsion Mode$/, 'speed'],
  [/ Sharpshooter Mode$/, 'sniper'],
];

export type FitModesDeps = Pick<
  ReturnType<typeof useFitBase>,
  'fit' | 'lang' | 'conditions' | 'skillStore'
> &
  Pick<ReturnType<typeof useFitEdit>, 'updateFit'> &
  Pick<ReturnType<typeof useFitEngine>, 'recalculate'>;

export function useFitModes(deps: FitModesDeps) {
  const { fit, lang, conditions, skillStore, updateFit, recalculate } = deps;
  /* ---------- T3 驱逐舰模式：Ship Modifiers 分组里以舰船英文名开头的类型 ---------- */
  const SHIP_MODE_GROUP = 1306;
  const shipModeTypes = ref<SdeType[]>([]);

  const loadShipModes = async (typeID: number, shipType: SdeType | undefined) => {
    shipModeTypes.value = [];
    const shipName = shipType?.name.en;
    if (!shipName) {
      return;
    }
    try {
      const ids = await listTypeIdsByGroup(SHIP_MODE_GROUP, true);
      const types = await Promise.all(ids.map((id) => getType(id)));
      if (fit.value.ship.type_id !== typeID) {
        return;
      }
      shipModeTypes.value = types
        .filter((type): type is SdeType => Boolean(type?.name.en?.startsWith(`${shipName} `)))
        .sort((a, b) => a.typeID - b.typeID);
    } catch {
      // 没有 SDE 索引时不显示模式
    }
  };

  const shipModes = computed(() =>
    shipModeTypes.value.map((type) => ({
      typeID: type.typeID,
      name: pickLocale(type.name, lang.value),
      stance: STANCES.find(([name]) => name.test(type.name.en ?? ''))?.[1],
    })),
  );

  const onSelectMode = (typeID: number) => {
    updateFit((current) => ({ ...current, ship: { ...current.ship, mode: typeID } }));
  };

  watch(
    () => [
      conditions.damageProfile.value,
      conditions.reactiveAdapt.value,
      conditions.structureSecurity.value,
      conditions.activeDrones.value,
      conditions.activeFighters.value,
      conditions.boosterSideEffectIDs.value,
    ],
    () => {
      conditions.save();
      void recalculate();
    },
    { deep: true },
  );

  watch(
    () => skillStore.skills,
    () => void recalculate(),
    { deep: true },
  );
  return { loadShipModes, shipModes, onSelectMode };
}
