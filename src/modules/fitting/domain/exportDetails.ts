import type { FitItem } from '@eveshipfit/dogma-engine';
import type { Mutaplasmid } from '@/core/sde';
import type { RackKind } from './model';

/** 引擎的突变信息，外加用的是哪种突变质体（引擎不管质体；分享链接里没有这一项） */
export type RolledMutation = NonNullable<FitItem['mutation']> & { mutaplasmid?: number };

/**
 * 导出文本（EFT / DNA / XML）需要、但装配本身没有的信息。由界面先异步查好（SDE、装配索引），
 * 再交给同步的导出函数；查不到时退回不带这些信息的写法。
 */
export interface MutationDetails {
  /** 原版装备 typeID */
  base: number;
  /** 突变质体 typeID */
  mutaplasmid: number;
  /** 属性名（英文 dogma 名）和突变后的值，按名称排序 */
  attributes: { name: string; value: number }[];
}

export interface ExportDetails {
  /** 突变装备的突变信息；不是突变装备或查不到时为 undefined */
  mutation(item: FitItem): MutationDetails | undefined;
  /** 模块里装填的弹药数量（弹夹容量 / 弹药体积，至少 1） */
  chargesLoaded(item: FitItem): number;
  /** 是不是弹药类物品（DNA 只写货柜里的弹药） */
  isCharge(typeID: number): boolean;
  /** 每排的槽位数；给了就把末尾和整排的空槽也写进 EFT，不给时只写中间的空槽 */
  slots?: Partial<Record<RackKind, number>>;
}

export const NO_EXPORT_DETAILS: ExportDetails = {
  mutation: () => undefined,
  chargesLoaded: () => 1,
  isCharge: () => true,
};

export const mutatedValues = (item: FitItem): Map<number, number> => {
  const attributes = item.mutation?.attributes;
  if (!attributes) {
    return new Map();
  }
  return attributes instanceof Map
    ? new Map(attributes)
    : new Map(Object.entries(attributes).map(([id, value]) => [Number(id), Number(value)]));
};

/**
 * 质体的倍率范围（从小到大）。PyFa 把倍率取整到三位小数，所以边界取精确值和取整值里较宽的。
 */
export function mutationBounds(range: readonly [number, number]): [number, number] {
  const ends = range.flatMap((bound) => [bound, Math.round(bound * 1000) / 1000]);
  return [Math.min(...ends) - 1e-9, Math.max(...ends) + 1e-9];
}

/**
 * 找出产出这件突变装备的突变质体：装配里记着时直接用，否则按数值推断：能产出这个深渊类型、适用于它的原版装备、属性集合一致。
 * 多个质体都符合时（Decayed / Gravid / Unstable 等），选每项属性倍率都落在范围内的那个，
 * 否则 PyFa 等工具导入时会把数值截到范围内。
 */
export function findMutaplasmid(
  item: FitItem,
  candidates: readonly Mutaplasmid[],
  /** 原版装备的属性值 */
  baseValue: (attribute: number) => number | undefined,
): Mutaplasmid | undefined {
  const values = mutatedValues(item);
  const base = item.mutation?.base;
  if (base === undefined || values.size === 0) {
    return undefined;
  }
  const recorded = (item.mutation as RolledMutation).mutaplasmid;
  const known = candidates.find((candidate) => candidate.id === recorded);
  if (known) {
    return known;
  }
  const matching = candidates.filter(
    (candidate) =>
      candidate.bases.includes(base) &&
      [...values.keys()].every((attribute) => String(attribute) in candidate.ranges),
  );
  const fits = (candidate: Mutaplasmid) =>
    [...values].every(([attribute, value]) => {
      const original = baseValue(attribute);
      const range = candidate.ranges[String(attribute)];
      if (!original || !range) {
        return true;
      }
      const ratio = value / original;
      const [low, high] = mutationBounds(range);
      return ratio >= low && ratio <= high;
    });
  return matching.find(fits) ?? matching[0];
}

/** 突变信息：属性名按字母排序 */
export function mutationDetails(
  item: FitItem,
  mutaplasmid: Mutaplasmid | undefined,
  attributeName: (attribute: number) => string | undefined,
): MutationDetails | undefined {
  const base = item.mutation?.base;
  if (!mutaplasmid || base === undefined) {
    return undefined;
  }
  const attributes: { name: string; value: number }[] = [];
  for (const [attribute, value] of mutatedValues(item)) {
    const name = attributeName(attribute);
    if (!name) {
      return undefined;
    }
    attributes.push({ name, value });
  }
  attributes.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { base, mutaplasmid: mutaplasmid.id, attributes };
}

/** 数值写成最短的、能原样读回的形式（去掉浮点误差带来的长尾） */
export const formatMutatedValue = (value: number): string => String(Number(value.toPrecision(12)));
