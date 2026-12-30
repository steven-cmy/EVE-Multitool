type Row = Record<string, unknown>;

export const WRECK_GROUP: number;
export const NPC_CATEGORY: number;
export function wreckOf(
  models: Map<number, unknown>,
  types: Row[],
  groups: Row[],
  table?: Map<number, number>,
  previous?: Record<number, number>,
): Record<number, number>;
