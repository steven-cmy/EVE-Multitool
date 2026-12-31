export interface TypeFlagsInput {
  skillUsers: Record<string, number[]>;
  chargeUse: number[][];
  charges: number[][];
  fittingRows: (number | number[] | undefined)[][];
  materialIDs: Iterable<number>;
  manufacturing: Iterable<number>;
  reaction: Iterable<number>;
  refinedFrom: Iterable<number>;
  refinesInto: Iterable<number>;
  npcTraded: Iterable<number>;
  missionReward: Iterable<number>;
  dungeonDrop: Iterable<number>;
}

export interface TypeFlagsResult {
  manufacturing: number[];
  reaction: number[];
  usedBy: number[];
  usedWith: number[];
  refinedFrom: number[];
  refinesInto: number[];
  npcTraded: number[];
  missionReward: number[];
  dungeonDrop: number[];
}

export function computeTypeFlags(input: TypeFlagsInput): TypeFlagsResult;

export interface RefiningRecord {
  typeID: number;
  materials?: { materialTypeID: number }[];
  randomizedMaterials?: { materialTypeID: number }[];
}

export function createRefiningCollector(): {
  addType(typeID: number, englishName: string | undefined, portionSize: number | undefined): void;
  addMaterials(record: RefiningRecord): void;
  finish(): { materialIDs: Set<number>; sourceIDs: number[]; portions: number[] };
};
