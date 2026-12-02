/**
 * 物品关系索引（构建时由 scripts/build-sde-index.mjs 生成）。
 *
 * - type-relations.json：技能 → 需要它的物品、武器 → 可用弹药组、弹药清单；
 * - industry-products.json：可制造 / 可反应的产物 typeID，用于决定是否显示「工业」标签。
 *
 * 都只在需要时才下载一次（详情页点开对应标签），之后走内存。
 */

export interface TypeRelations {
  release: string;
  /** skillID → [typeID, level, typeID, level, ...] */
  skillUsers: Record<string, number[]>;
  /** [武器 typeID, 弹药尺寸（0 不限）, ...可用弹药组 ID] */
  chargeUse: number[][];
  /** [弹药 typeID, groupID, 弹药尺寸] */
  charges: number[][];
}

export interface IndustryProducts {
  release: string;
  manufacturing: number[];
  reaction: number[];
}

const loadJson = <T>(file: string): (() => Promise<T>) => {
  let cached: Promise<T> | null = null;
  return () => {
    if (!cached) {
      // 注意用 BASE_URL：GitHub Pages 部署在子路径下
      cached = fetch(`${import.meta.env.BASE_URL}sde/${file}`)
        .then((response) => {
          if (!response.ok) {
            throw new Error(`${file} missing, run npm run sde:index`);
          }
          return response.json() as Promise<T>;
        })
        .catch((error) => {
          cached = null;
          throw error;
        });
    }
    return cached;
  };
};

export const loadTypeRelations = loadJson<TypeRelations>('type-relations.json');

const loadIndustryProductsFile = loadJson<IndustryProducts>('industry-products.json');

let productSets: Promise<{ manufacturing: Set<number>; reaction: Set<number> }> | null = null;

/** 这个物品是否有制造 / 反应蓝图 */
export async function getIndustrySupport(
  typeID: number,
): Promise<{ manufacturing: boolean; reaction: boolean }> {
  if (!productSets) {
    productSets = loadIndustryProductsFile()
      .then((data) => ({
        manufacturing: new Set(data.manufacturing),
        reaction: new Set(data.reaction),
      }))
      .catch((error) => {
        productSets = null;
        throw error;
      });
  }
  const sets = await productSets;
  return { manufacturing: sets.manufacturing.has(typeID), reaction: sets.reaction.has(typeID) };
}
