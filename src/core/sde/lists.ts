import { registerAsteroidKinds } from '@/core/sde/asteroidKinds';

/**
 * 工具清单索引（public/sde/lists.json，构建时由 scripts/sdeLists.mjs 生成，约 2 KB）。
 *
 * 各工具以前把“采矿船有哪些、反应改装件有哪些、哪个矿石组是月矿”写死在代码里；现在以 SDE 为准，
 * 从这个索引读取，代码里的写死清单只作为“索引缺失 / 太旧”时的后备（取并集，SDE 里没有的物品读取时自然被跳过）。
 */
export interface SdeLists {
  release: string;
  /** 属性 id → 带有该属性（值不为 0）的已发布物品 */
  attrs: Record<string, number[]>;
  /** "施加属性:被修改属性" → 带有这种效果修改关系的已发布物品 */
  modifiers: Record<string, number[]>;
  /** 小行星分类下的分组 → 矿石 / 冰 / 月矿 */
  asteroidKinds: Record<string, 'ore' | 'ice' | 'moon'>;
  /** [typeID, 尺寸, 档次, 反应类型位掩码, 时间加成%, 材料加成%] */
  reactionRigs: number[][];
  /** 反应配方（蓝图）物品组 → 反应类型；认不出的组不在里面 */
  reactionFormulaKinds?: Record<string, 'composite' | 'hybrid' | 'biochemical'>;
  /** 压缩矿 [typeID, 每份个数, 精炼技能, 材料, 数量, 材料, 数量, …]；旧索引没有 */
  compressedOres?: number[][];
}

let lists: Promise<SdeLists | undefined> | null = null;

/**
 * 读取清单索引；只读取一次。读不到（索引缺失、网络错误、旧索引没有这个文件）返回 undefined 且不缓存，
 * 调用方用写死的后备清单继续工作，下次再试。
 */
export const loadSdeLists = (): Promise<SdeLists | undefined> => {
  if (!lists) {
    // 注意用 BASE_URL：GitHub Pages 部署在子路径下
    const url = `${import.meta.env.BASE_URL}sde/lists.json`;
    lists = Promise.resolve()
      .then(() => fetch(url))
      .then((response) => {
        if (!response.ok) throw new Error('SDE lists index missing, run npm run sde:index');
        return response.json() as Promise<SdeLists>;
      })
      .then((data) => {
        registerAsteroidKinds(data.asteroidKinds ?? {});
        return data;
      })
      .catch(() => {
        lists = null;
        return undefined;
      });
  }
  return lists;
};

/** 带有任一给定属性的已发布物品；索引读不到返回空数组 */
export async function listTypeIdsByAttributes(attributeIDs: readonly number[]): Promise<number[]> {
  const data = await loadSdeLists();
  if (!data) return [];
  const ids = new Set<number>();
  for (const attributeID of attributeIDs) {
    for (const typeID of data.attrs[String(attributeID)] ?? []) ids.add(typeID);
  }
  return [...ids].sort((a, b) => a - b);
}

/** 效果里 `施加属性` 修改 `被修改属性` 的已发布物品；索引读不到返回空数组 */
export async function listTypeIdsByModifier(modifyingAttributeID: number, modifiedAttributeID: number): Promise<number[]> {
  const data = await loadSdeLists();
  return data?.modifiers[`${modifyingAttributeID}:${modifiedAttributeID}`] ?? [];
}

/** 把写死的后备清单放前面（保持原来的显示顺序），再接上 SDE 里多出来的，去重 */
export const mergeIds = (fallback: readonly number[], fromSde: readonly number[]): number[] => [
  ...new Set([...fallback, ...fromSde]),
];
