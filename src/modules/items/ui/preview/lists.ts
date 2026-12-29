/** 哪些物品有模型、用哪几份配方：和别的 SDE 索引一起生成（见 scripts/modelLists.mjs） */
import { loadJson } from '@/core/sde/relations';
import type { Localized } from '@/core/sde';
import { positionsOf } from '../../../../../scripts/model-preview/packed.mjs';
import type { ModelSource, SkinLook } from './modelApi';

/** model-types.json：很小，用来决定显不显示“预览” */
export interface ModelTypesFile {
  release: string;
  /** 有模型的物品，升序，每个数是和前一个编号的差 */
  ids: number[];
  /** 涂装许可证 → 涂装 */
  licenses: Record<number, number>;
}

/** model-recipes.json：打开预览才下载 */
export interface ModelRecipesFile {
  release: string;
  /** 有模型的物品，写法同 `ModelTypesFile` */
  ids: number[];
  /** 每件物品的外观在 `sources` 里的位置 */
  models: number[];
  sources: Omit<ModelSource, 'skins'>[];
  /** 有残骸的物品，和它的残骸在 `wreckNames` 里的位置 */
  wrecks: { ids: number[]; at: number[] };
  wreckNames: [typeID: number, name: Localized][];
  /** 和别的船共用涂装的船，名称 */
  ships: Record<number, Localized>;
  /** [涂装, 适用的船, 名称在 `names` 里的位置, 外观在 `looks` 里的位置] */
  skins: [id: number, ships: number[], name: number, look: number][];
  names: Localized[];
  looks: SkinLook[];
  /** 天空盒的文件名 → 用它的星域 */
  skies: Record<string, Localized[]>;
}

export const loadModelTypes = loadJson<ModelTypesFile>('model-types.json');
export const loadModelRecipes = loadJson<ModelRecipesFile>('model-recipes.json');

const read = new WeakMap<number[], Map<number, number>>();
/** 这件物品在清单里排第几个；没有时是 undefined */
export function positionIn(ids: number[], typeID: number): number | undefined {
  let known = read.get(ids);
  if (!known) {
    known = positionsOf(ids);
    read.set(ids, known);
  }
  return known.get(typeID);
}

/** 这件物品的配方；没有模型时是 undefined */
export function modelIn(
  file: Pick<ModelRecipesFile, 'ids' | 'models' | 'sources'>,
  typeID: number,
): Omit<ModelSource, 'skins'> | undefined {
  const at = positionIn(file.ids, typeID);
  return at === undefined ? undefined : file.sources[file.models[at]!];
}

/** 这件物品被击毁后的残骸；没有时是 undefined */
export function wreckIn(
  file: Pick<ModelRecipesFile, 'wrecks' | 'wreckNames'>,
  typeID: number,
): { id: number; name: Localized } | undefined {
  const at = positionIn(file.wrecks.ids, typeID);
  if (at === undefined) return undefined;
  const [id, name] = file.wreckNames[file.wrecks.at[at]!]!;
  return { id, name };
}

/** 这件物品的配方和能换的涂装；没有模型时是 undefined */
export function sourceIn(file: ModelRecipesFile, typeID: number): ModelSource | undefined {
  const model = modelIn(file, typeID);
  return (
    model && {
      ...model,
      skins: file.skins
        .filter(([, ships]) => ships.includes(typeID))
        .map(([id, , name, look]) => ({ id, name: file.names[name]!, look: file.looks[look]! })),
    }
  );
}
