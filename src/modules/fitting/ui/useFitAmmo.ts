import { reactive, watch, computed } from 'vue';
import { getType, getTypeDogma } from '@/core/sde';
import { fullLoadCount } from '@/shared/market/chargeLoad';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';

export /* ---------- 弹药装载比例：装进去的弹药体积 / 装备容量 ---------- */
interface AmmoInfo {
  capacity: number;
  takesCharges: boolean;
}

export type FitAmmoDeps = Pick<ReturnType<typeof useFitBase>, 'fit' | 'attrOf'>;

export function useFitAmmo(deps: FitAmmoDeps) {
  const { fit, attrOf } = deps;
  const moduleAmmo = reactive(new Map<number, AmmoInfo>());
  const chargeVolume = reactive(new Map<number, number>());

  watch(
    () => fit.value.items.map((item) => `${item.type_id}:${item.charge?.type_id ?? ''}`).join(','),
    async () => {
      for (const item of fit.value.items) {
        if (!moduleAmmo.has(item.type_id) && ['high', 'medium', 'low'].includes(item.slot.type)) {
          const [type, dogma] = await Promise.all([
            getType(item.type_id),
            getTypeDogma(item.type_id),
          ]);
          moduleAmmo.set(item.type_id, {
            capacity: type?.capacity ?? 0,
            // chargeGroup1：能装弹药的装备才有
            takesCharges: [604, 605, 606, 609, 610].some((id) => attrOf(dogma, id) > 0),
          });
        }
        const chargeID = item.charge?.type_id;
        if (chargeID !== undefined && !chargeVolume.has(chargeID)) {
          chargeVolume.set(chargeID, (await getType(chargeID))?.volume ?? 0);
        }
      }
    },
    { immediate: true },
  );

  /** 每个槽位的弹药：比例 0..1 与发数；不能装弹药的装备没有 */
  const ammo = computed(() => {
    const map = new Map<string, { ratio: number; count: number }>();
    for (const item of fit.value.items) {
      const info = moduleAmmo.get(item.type_id);
      if (!info?.takesCharges || !('index' in item.slot)) {
        continue;
      }
      const key = `${item.slot.type}-${item.slot.index}`;
      const volume = item.charge ? (chargeVolume.get(item.charge.type_id) ?? 0) : 0;
      if (!item.charge || volume <= 0 || info.capacity <= 0) {
        map.set(key, { ratio: 0, count: 0 });
        continue;
      }
      const count = fullLoadCount(info.capacity, volume) ?? 0;
      map.set(key, { ratio: Math.min(1, (count * volume) / info.capacity), count });
    }
    return map;
  });
  return { ammo };
}
