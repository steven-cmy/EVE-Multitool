export interface TypeFlagsInput {
  skillUsers: Record<string, number[]>;
  chargeUse: number[][];
  charges: number[][];
  fittingRows: (number | number[] | undefined)[][];
  materialIDs: Iterable<number>;
  manufacturing: Iterable<number>;
  reaction: Iterable<number>;
}

export interface TypeFlagsResult {
  manufacturing: number[];
  reaction: number[];
  usedBy: number[];
  usedWith: number[];
}

export function computeTypeFlags(input: TypeFlagsInput): TypeFlagsResult;
