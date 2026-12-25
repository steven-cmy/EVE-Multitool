/**
 * 物品关系索引（构建时由 scripts/build-sde-index.mjs 生成）。
 *
 * - type-relations.json：技能 → 需要它的物品、武器 → 可用弹药组、弹药清单；
 * - type-flags.json：可制造 / 可反应的产物，以及“被使用 / 配合使用”标签非空的物品，
 *   用于决定详情页显示哪些标签（几十 KB，所有物品页都会读）。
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
  /** 能精炼的物品每份多少个，摊平成 [typeID, 个数, …]；只列不是 1 个的。旧索引没有 */
  portions?: number[];
}

export interface TypeFlags {
  release: string;
  /** 有制造蓝图的产物 */
  manufacturing: number[];
  /** 有反应配方的产物 */
  reaction: number[];
  /** “被使用”标签非空的物品 */
  usedBy: number[];
  /** “配合使用”标签非空的物品 */
  usedWith: number[];
  /** 能由别的物品精炼得到的物品；旧索引没有 */
  refinedFrom?: number[];
  /** 能精炼出东西的物品；旧索引没有 */
  refinesInto?: number[];
}

/**
 * 读 public/sde 下的构建产物。文件缺失时开发服务器和 SPA 回退会返回 HTML（状态 200），
 * 直接 response.json() 只会得到 "JSON.parse: unexpected character"，所以这里自己解析并给出明确的错误。
 * 失败不缓存，下次调用会重试。
 */
export class SdeIndexError extends Error {
  constructor(public readonly file: string, detail: string) {
    super(`${file}: ${detail}`);
    this.name = 'SdeIndexError';
  }
}

export const loadJson = <T>(file: string): (() => Promise<T>) => {
  let cached: Promise<T> | null = null;
  return () => {
    if (!cached) {
      // 注意用 BASE_URL：GitHub Pages 部署在子路径下
      cached = fetch(`${import.meta.env.BASE_URL}sde/${file}`)
        .then(async (response) => {
          if (!response.ok) {
            throw new SdeIndexError(file, `HTTP ${response.status}`);
          }
          const text = await response.text();
          try {
            return JSON.parse(text) as T;
          } catch {
            throw new SdeIndexError(file, 'not valid JSON (file missing? run npm run sde:index)');
          }
        })
        .catch((error) => {
          cached = null;
          throw error instanceof SdeIndexError
            ? error
            : new SdeIndexError(file, error instanceof Error ? error.message : String(error));
        });
    }
    return cached;
  };
};

export const loadTypeRelations = loadJson<TypeRelations>('type-relations.json');

export const loadTypeFlags = loadJson<TypeFlags>('type-flags.json');

let flagSets: Promise<
  Record<'manufacturing' | 'reaction' | 'usedBy' | 'usedWith' | 'refinedFrom' | 'refinesInto', Set<number>>
> | null = null;

/** 这个物品有哪些标签有内容；文件读不到时抛错（调用方决定怎么降级） */
export async function getTypeTabFlags(typeID: number): Promise<{
  manufacturing: boolean;
  reaction: boolean;
  usedBy: boolean;
  usedWith: boolean;
  refinedFrom: boolean;
  refinesInto: boolean;
}> {
  if (!flagSets) {
    flagSets = loadTypeFlags()
      .then((data) => ({
        manufacturing: new Set(data.manufacturing),
        reaction: new Set(data.reaction),
        usedBy: new Set(data.usedBy),
        usedWith: new Set(data.usedWith),
        refinedFrom: new Set(data.refinedFrom ?? []),
        refinesInto: new Set(data.refinesInto ?? []),
      }))
      .catch((error) => {
        flagSets = null;
        throw error;
      });
  }
  const sets = await flagSets;
  return {
    manufacturing: sets.manufacturing.has(typeID),
    reaction: sets.reaction.has(typeID),
    usedBy: sets.usedBy.has(typeID),
    usedWith: sets.usedWith.has(typeID),
    refinedFrom: sets.refinedFrom.has(typeID),
    refinesInto: sets.refinesInto.has(typeID),
  };
}
