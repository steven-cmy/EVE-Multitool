import type { ModelRecipesFile, ModelTypesFile } from '../src/modules/items/ui/preview/lists';

type Row = Record<string, unknown>;

export const MODEL_LIST_TABLES: string[];
/** 物品 → 残骸 */
export function wrecksIn(
  file: Partial<Pick<ModelRecipesFile, 'wrecks' | 'wreckNames'>>,
): Record<number, number>;
export function createModelsCollector(): {
  addType(row: Row): void;
  addGroup(row: Row): void;
  add(table: string, row: Row): void;
  finish(options?: { wreckTable?: Map<number, number>; previousWrecks?: Record<number, number> }): {
    types: Omit<ModelTypesFile, 'release'>;
    recipes: Omit<ModelRecipesFile, 'release'>;
  };
};
