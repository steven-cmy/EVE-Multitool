/**
 * 变种家族、元组名称、蓝图原版和拷贝的依据（public/sde/type-variations.json，由 scripts/typeVariations.mjs 从 SDE 生成）。
 * 只在第一次用到时下载，之后走内存。
 */
import { loadJson } from './relations';
import type { Localized } from './types';

export interface TypeVariationsFile {
  release: string;
  metaGroups: [number, Localized][];
  /** 没写 metaGroupID、按 techLevel 对应的物品，摊平成 [typeID, 元组, …] */
  techGroups: number[];
  /** 每个家族摊平成 [typeID, 元组, 是否已发布, …] */
  families: number[][];
  /** [蓝图 typeID, 产物 typeID, 依据, 是否已发布] */
  blueprints: [number, number, number, number][];
}

/** 蓝图的依据，和 scripts/typeVariations.mjs 一致 */
export const BLUEPRINT_SOLD = 1;
export const BLUEPRINT_COPYABLE = 2;
export const BLUEPRINT_INVENTED = 4;

export interface Variation {
  typeID: number;
  /** 元组；蓝图取产物的。0 是 SDE 没写 */
  metaGroupID: number;
  published: boolean;
  /** 蓝图才有：有没有原版和拷贝的依据 */
  blueprintFlags?: number;
}

export interface VariationIndex {
  metaGroups: Map<number, Localized>;
  /** 没写 metaGroupID 的物品按 techLevel 对应的元组 */
  techGroups: Map<number, number>;
  /** typeID → 同一家族的全部物品（含自己） */
  familyOf: Map<number, Variation[]>;
  /** 蓝图 typeID → 产物和依据 */
  blueprints: Map<number, { productID: number; flags: number; published: boolean }>;
  /** 产物 typeID → 蓝图 */
  blueprintsOf: Map<number, number[]>;
}

export function buildVariationIndex(file: TypeVariationsFile): VariationIndex {
  const familyOf = new Map<number, Variation[]>();
  for (const flat of file.families) {
    const family: Variation[] = [];
    for (let i = 0; i + 2 < flat.length; i += 3) {
      family.push({ typeID: flat[i]!, metaGroupID: flat[i + 1]!, published: flat[i + 2] === 1 });
    }
    for (const member of family) familyOf.set(member.typeID, family);
  }
  const techGroups = new Map<number, number>();
  for (let i = 0; i + 1 < file.techGroups.length; i += 2) {
    techGroups.set(file.techGroups[i]!, file.techGroups[i + 1]!);
  }
  const blueprints: VariationIndex['blueprints'] = new Map();
  const blueprintsOf = new Map<number, number[]>();
  for (const [typeID, productID, flags, published] of file.blueprints) {
    blueprints.set(typeID, { productID, flags, published: published === 1 });
    const list = blueprintsOf.get(productID);
    if (list) list.push(typeID);
    else blueprintsOf.set(productID, [typeID]);
  }
  return { metaGroups: new Map(file.metaGroups), techGroups, familyOf, blueprints, blueprintsOf };
}

const loadFile = loadJson<TypeVariationsFile>('type-variations.json');
let index: Promise<VariationIndex> | null = null;

export const loadVariationIndex = (): Promise<VariationIndex> => {
  index ??= loadFile()
    .then(buildVariationIndex)
    .catch((error) => {
      index = null;
      throw error;
    });
  return index;
};

/**
 * 一个物品的全部衍生型（含自己）；蓝图给出产物各衍生型的蓝图。
 * 未发布的默认不列，自己除外。只有自己一个时返回空数组。
 */
export function variationsOf(data: VariationIndex, typeID: number, showUnpublished = false): Variation[] {
  const blueprint = data.blueprints.get(typeID);
  const family = data.familyOf.get(blueprint?.productID ?? typeID) ?? [];
  const all = blueprint
    ? family.flatMap((product) =>
        (data.blueprintsOf.get(product.typeID) ?? []).map((id): Variation => {
          const { flags, published } = data.blueprints.get(id)!;
          return { typeID: id, metaGroupID: product.metaGroupID, published, blueprintFlags: flags };
        }),
      )
    : family;
  const shown = all.filter((entry) => showUnpublished || entry.published || entry.typeID === typeID);
  return shown.length > 1 ? shown : [];
}

/** 可以对比属性的衍生型 typeID（含自己，升序），只含已发布的；没有时返回空数组 */
export const getVariantIds = async (typeID: number): Promise<number[]> => {
  const family = (await loadVariationIndex()).familyOf.get(typeID) ?? [];
  const ids = family.filter((entry) => entry.published).map((entry) => entry.typeID);
  return ids.length > 1 && ids.includes(typeID) ? ids : [];
};
