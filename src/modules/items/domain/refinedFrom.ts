/**
 * 「精炼来源」标签的纯计算：某个物品可以由哪些物品精炼得到。
 *
 * 矿石、冰矿、卫星矿石是主要来源，原矿和压缩矿产出相同，合成一行；其他原料、高密度气云（解压）单列；
 * 装备、舰船等能精炼出矿物的有几千种，单独放一块，界面上默认收起。
 */
import type { SdeSearchRow, SdeTypeMaterial } from '@/core/sde';
import { formatQuantity } from '@/shared/price/format';
import { isBatchCompressedName } from '@/shared/refining/catalog';
import type { UsageEntry, UsageSection } from './usage';

export type OreKind = 'ore' | 'ice' | 'moon';

export interface OreSource {
  typeID: number;
  /** 产出相同的压缩矿 */
  compressedID?: number;
  /** 每份多少个 */
  portion: number;
  /** 产率 100% 时一份得到多少；数量随机时 quantity 是下限 */
  quantity: number;
  quantityMax?: number;
  /** 每 m³ 原矿得到多少，多的排前面；数量随机或没有体积时为空，排最后 */
  perM3?: number;
  /** 每次只得到几种产物里的一种 */
  oneOfMany: boolean;
}

export interface RefinedFrom {
  ores: { kind: OreKind; rows: OreSource[] }[];
  /** 其他原料、高密度气云 */
  others: UsageSection[];
  /** 装备、舰船等 */
  items: UsageSection[];
}

/** 棱柱石：分类上不属于小行星，但它是采来的矿石 */
const PRISMATICITE_GROUP_ID = 4915;
export const COMPRESSED_GAS_GROUP_ID = 4168;
/** 可采集气云、残骸里的合金与复合物（Refinables）、反应产出的粗糙原料和粗糙矿物 */
const RAW_MATERIAL_GROUP_IDS = new Set([711, 355, 428, 4932]);

export interface RefinedFromInput {
  typeID: number;
  records: readonly SdeTypeMaterial[];
  /** 已发布物品的搜索索引 */
  rows: ReadonlyMap<number, SdeSearchRow>;
  /** 小行星分类下的物品组 → 种类；不是矿的返回 undefined */
  kindOf: (groupID: number) => OreKind | undefined;
  /** 原矿 → 压缩矿 */
  compressed: ReadonlyMap<number, number>;
  /** 摊平的 [typeID, 每份个数, …]，没列出的是 1 */
  portions: readonly number[];
}

export function refinedFrom(input: RefinedFromInput): RefinedFrom {
  const portionOf = new Map<number, number>();
  for (let i = 0; i + 1 < input.portions.length; i += 2) portionOf.set(input.portions[i]!, input.portions[i + 1]!);

  const ores = new Map<number, OreSource & { kind: OreKind }>();
  const buckets: Record<'material' | 'gas' | 'items', UsageEntry[]> = { material: [], gas: [], items: [] };

  for (const record of input.records) {
    const row = input.rows.get(record.typeID);
    if (!row || isBatchCompressedName(row[1])) continue;
    const fixed = record.materials.find((entry) => entry.materialTypeID === input.typeID);
    const random = record.randomizedMaterials?.find((entry) => entry.materialTypeID === input.typeID);
    const quantity = fixed?.quantity ?? random?.quantityMin;
    if (!quantity) continue;
    const quantityMax = fixed ? undefined : random?.quantityMax;
    const entry = { typeID: record.typeID, portion: portionOf.get(record.typeID) ?? 1, quantity, quantityMax };

    const groupID = row[3];
    const kind = groupID === PRISMATICITE_GROUP_ID ? 'ore' : input.kindOf(groupID);
    if (kind) {
      const volume = (row[6] ?? 0) * entry.portion;
      ores.set(record.typeID, {
        ...entry,
        kind,
        perM3: volume > 0 && quantityMax === undefined ? quantity / volume : undefined,
        oneOfMany: !fixed && record.randomizedMaterials!.length > 1,
      });
    } else if (groupID === COMPRESSED_GAS_GROUP_ID) buckets.gas.push(entry);
    else if (RAW_MATERIAL_GROUP_IDS.has(groupID)) buckets.material.push(entry);
    else buckets.items.push(entry);
  }

  // 原矿和它的压缩矿合成一行；体积按原矿算
  for (const [rawID, compressedID] of input.compressed) {
    const raw = ores.get(rawID);
    if (raw && ores.delete(compressedID)) raw.compressedID = compressedID;
  }

  const section = (key: keyof typeof buckets): UsageSection[] =>
    buckets[key].length > 0 ? [{ key, entries: buckets[key] }] : [];
  return {
    ores: (['ore', 'ice', 'moon'] as const)
      .map((kind) => ({
        kind,
        rows: [...ores.values()]
          .filter((entry) => entry.kind === kind)
          .sort((a, b) => (b.perM3 ?? 0) - (a.perM3 ?? 0) || a.typeID - b.typeID),
      }))
      .filter((group) => group.rows.length > 0),
    others: [...section('material'), ...section('gas')],
    items: section('items'),
  };
}

export interface RefineOutput {
  typeID: number;
  quantity: number;
  quantityMax?: number;
}

/** 一份精炼出什么（产率 100%）；oneOfMany：每次只得到其中一种 */
export function refineOutputs(record: SdeTypeMaterial | undefined): { outputs: RefineOutput[]; oneOfMany: boolean } {
  const random = record?.randomizedMaterials ?? [];
  return {
    outputs: [
      ...(record?.materials ?? []).map((entry) => ({ typeID: entry.materialTypeID, quantity: entry.quantity })),
      ...random.map((entry) => ({
        typeID: entry.materialTypeID,
        quantity: entry.quantityMin,
        quantityMax: entry.quantityMax,
      })),
    ],
    oneOfMany: random.length > 1,
  };
}

/** 数量；随机的写成“下限–上限” */
export const formatAmount = (entry: { quantity?: number; quantityMax?: number }, locale: string): string => {
  const low = formatQuantity(entry.quantity, locale);
  return entry.quantityMax === undefined || entry.quantityMax === entry.quantity
    ? low
    : `${low}–${formatQuantity(entry.quantityMax, locale)}`;
};
