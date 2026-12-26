import type { ModelRecipesFile, ModelTypesFile } from '../src/modules/items/ui/preview/lists';

type Row = Record<string, unknown>;

export const MODEL_LIST_TABLES: string[];
export function createModelsCollector(): {
  addType(row: Row): void;
  addGroup(row: Row): void;
  add(table: string, row: Row): void;
  finish(): {
    types: Omit<ModelTypesFile, 'release'>;
    recipes: Omit<ModelRecipesFile, 'release'>;
  };
};
