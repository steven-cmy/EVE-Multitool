/** 哪些物品有模型、用哪几份配方：和别的 SDE 索引一起生成（见 scripts/modelLists.mjs） */
import { loadJson } from '@/core/sde/relations';
import type { Localized } from '@/core/sde';
import type { ModelSource, SkinLook } from './modelApi';

/** model-types.json：很小，用来决定显不显示“预览” */
export interface ModelTypesFile {
  release: string;
  models: number[];
  /** 涂装许可证 → 涂装 */
  licenses: Record<number, number>;
}

/** model-recipes.json：打开预览才下载 */
export interface ModelRecipesFile {
  release: string;
  models: Record<number, Omit<ModelSource, 'skins'>>;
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

/** 这件物品的配方和能换的涂装；没有模型时是 undefined */
export function sourceIn(file: ModelRecipesFile, typeID: number): ModelSource | undefined {
  const model = file.models[typeID];
  return (
    model && {
      ...model,
      skins: file.skins
        .filter(([, ships]) => ships.includes(typeID))
        .map(([id, , name, look]) => ({ id, name: file.names[name]!, look: file.looks[look]! })),
    }
  );
}
