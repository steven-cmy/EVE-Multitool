export interface TypeVariationsData {
  metaGroups: [number, Record<string, string>][];
  techGroups: number[];
  families: number[][];
  blueprints: [number, number, number, 0 | 1][];
}

export declare const BLUEPRINT_SOLD: 1;
export declare const BLUEPRINT_COPYABLE: 2;
export declare const BLUEPRINT_INVENTED: 4;

export declare function createVariationsCollector(): {
  addType(record: {
    typeID: number;
    published?: boolean;
    metaGroupID?: number;
    techLevel?: number;
    marketGroupID?: number;
    variationParentTypeID?: number;
  }): void;
  addMetaGroup(record: { metaGroupID: number; name?: Record<string, string> }): void;
  addCorporation(record: { corporationTrades?: { typeID: number }[] }): void;
  addBlueprint(record: { blueprintTypeID: number; activities?: Record<string, unknown> }): void;
  finish(): TypeVariationsData;
};
