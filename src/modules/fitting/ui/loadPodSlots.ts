import type { Fit } from '@eveshipfit/dogma-engine';
import { getTypeDogma, loadFittingIndexRows } from '@/core/sde';
import type { PodSlot, PodSlots } from '@/modules/fitting/domain/pod';

/** 脑插和增效剂所在的分类 */
export const IMPLANT_CATEGORY = 20;
const IMPLANT_SLOT_ATTRIBUTE = 331;
const BOOSTER_SLOT_ATTRIBUTE = 1087;

/**
 * 查装配里（以及 `extra`）的脑插 / 增效剂各自属于哪个槽位；其它物品和查不到的不在结果里。
 */
export async function loadPodSlots(fit: Fit, extra: number[] = []): Promise<PodSlots> {
  const candidates = [
    ...new Set([
      ...fit.items
        .filter((item) => ['cargo', 'implant', 'booster'].includes(item.slot.type))
        .map((item) => item.type_id),
      ...extra,
    ]),
  ];
  if (candidates.length === 0) {
    return new Map();
  }
  const rows = await loadFittingIndexRows().catch(() => []);
  const category = new Map(rows.map((row) => [row[0], row[1]]));
  // 索引读不到时逐个查，靠属性判断
  const typeIDs =
    category.size > 0
      ? candidates.filter((id) => category.get(id) === IMPLANT_CATEGORY)
      : candidates;
  const slots = new Map<number, PodSlot>();
  await Promise.all(
    typeIDs.map(async (typeID) => {
      const dogma = await getTypeDogma(typeID).catch(() => undefined);
      const value = (id: number) =>
        dogma?.dogmaAttributes?.find((entry) => entry.attributeID === id)?.value ?? 0;
      const implant = value(IMPLANT_SLOT_ATTRIBUTE);
      const booster = value(BOOSTER_SLOT_ATTRIBUTE);
      if (implant > 0) {
        slots.set(typeID, { kind: 'implant', index: implant });
      } else if (booster > 0) {
        slots.set(typeID, { kind: 'booster', index: booster });
      }
    }),
  );
  return slots;
}
