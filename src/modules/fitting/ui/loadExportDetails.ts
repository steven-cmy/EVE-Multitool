import type { Fit, FitItem } from '@eveshipfit/dogma-engine';
import {
  getDogmaAttributes,
  getGroup,
  getType,
  getTypeDogma,
  loadMutaplasmids,
  type Mutaplasmid,
} from '@/core/sde';
import {
  NO_EXPORT_DETAILS,
  findMutaplasmid,
  mutationDetails,
  type ExportDetails,
  type MutationDetails,
} from '@/modules/fitting/domain/exportDetails';

/** 弹药分类 */
const CHARGE_CATEGORY = 8;

const hasMutation = (item: FitItem): boolean => {
  const attributes = item.mutation?.attributes;
  if (!attributes) {
    return false;
  }
  return attributes instanceof Map ? attributes.size > 0 : Object.keys(attributes).length > 0;
};

/**
 * 查好导出需要的信息：突变装备的突变质体与属性名、每个模块装填的弹药数、货柜物品是不是弹药。
 * 某一项查不到（例如装配索引较旧，没有突变质体表）时，那一项退回默认写法。
 */
export async function loadExportDetails(fit: Fit): Promise<ExportDetails> {
  const mutated = fit.items.filter(hasMutation);
  const loaded = fit.items.filter((item) => item.charge);
  const cargo = fit.items.filter((item) => item.slot.type === 'cargo');
  const typeIDs = [
    ...new Set([
      ...loaded.flatMap((item) => [item.type_id, item.charge!.type_id]),
      ...cargo.map((item) => item.type_id),
    ]),
  ];

  const [mutaplasmids, attributeTable, types] = await Promise.all([
    mutated.length > 0
      ? loadMutaplasmids().catch(() => new Map<number, Mutaplasmid[]>())
      : new Map<number, Mutaplasmid[]>(),
    mutated.length > 0 ? getDogmaAttributes().catch(() => new Map()) : new Map(),
    Promise.all(typeIDs.map((id) => getType(id).catch(() => undefined))),
  ]);
  const typeOf = new Map(typeIDs.map((id, index) => [id, types[index]]));

  const bases = [...new Set(mutated.map((item) => item.mutation!.base))];
  const baseDogma = await Promise.all(bases.map((id) => getTypeDogma(id).catch(() => undefined)));
  const baseValues = new Map(
    bases.map((id, index) => [
      id,
      new Map(
        (baseDogma[index]?.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
      ),
    ]),
  );

  const groupIDs = [
    ...new Set(
      cargo.map((item) => typeOf.get(item.type_id)?.groupID).filter((id) => id !== undefined),
    ),
  ];
  const groups = await Promise.all(groupIDs.map((id) => getGroup(id).catch(() => undefined)));
  const categoryOf = new Map(groupIDs.map((id, index) => [id, groups[index]?.categoryID]));

  const mutations = new Map<FitItem, MutationDetails | undefined>();
  for (const item of mutated) {
    const values = baseValues.get(item.mutation!.base);
    const mutaplasmid = findMutaplasmid(item, mutaplasmids.get(item.type_id) ?? [], (attribute) =>
      values?.get(attribute),
    );
    mutations.set(
      item,
      mutationDetails(item, mutaplasmid, (attribute) => attributeTable.get(attribute)?.name),
    );
  }

  return {
    mutation: (item) => mutations.get(item),
    chargesLoaded: (item) => {
      const capacity = typeOf.get(item.type_id)?.capacity ?? 0;
      const volume = item.charge ? (typeOf.get(item.charge.type_id)?.volume ?? 0) : 0;
      return capacity > 0 && volume > 0
        ? Math.max(1, Math.floor(Number((capacity / volume).toPrecision(7))))
        : NO_EXPORT_DETAILS.chargesLoaded(item);
    },
    isCharge: (typeID) => {
      const group = typeOf.get(typeID)?.groupID;
      const category = group === undefined ? undefined : categoryOf.get(group);
      // 查不到的不当弹药：货柜里的装备写进 DNA 会让游戏保存出错
      return category === CHARGE_CATEGORY;
    },
  };
}
