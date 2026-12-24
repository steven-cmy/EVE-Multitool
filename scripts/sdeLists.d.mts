export interface ListEffect {
  name?: string;
  modifierInfo?: { modifyingAttributeID?: number; modifiedAttributeID?: number }[];
}

export interface SdeListsResult {
  attrs: Record<string, number[]>;
  modifiers: Record<string, number[]>;
  asteroidKinds: Record<string, 'ore' | 'ice' | 'moon'>;
  reactionRigs: number[][];
  reactionFormulaKinds: Record<string, 'composite' | 'hybrid' | 'biochemical'>;
  compressedOres: number[][];
}

export interface ListsCollector {
  addGroup(groupID: number, categoryID: number, englishName: string | undefined): void;
  addType(typeID: number, groupID: number, marketGroupID: number | undefined, categoryID: number | undefined, extra?: { name?: string; portionSize?: number }): void;
  addMaterials(record: { typeID: number; materials?: { materialTypeID: number; quantity: number }[] }): void;
  addDogma(record: {
    typeID: number;
    dogmaAttributes?: { attributeID: number; value: number }[];
    dogmaEffects?: { effectID: number }[];
  }): void;
  finish(context: { marketGroupParent: Map<number, number | undefined> }): SdeListsResult;
}

export const LIST_ATTRIBUTES: number[];
export const LIST_MODIFIERS: number[][];
export const ICE_MARKET_GROUP_ID: number;
export const MOON_MARKET_GROUP_ID: number;
export const ASTEROID_CATEGORY_ID: number;
export const BLUEPRINT_CATEGORY_ID: number;
export const KIND_BIT: { composite: number; hybrid: number; biochemical: number };
export function createListsCollector(options: { effects: Map<number, ListEffect> }): ListsCollector;
