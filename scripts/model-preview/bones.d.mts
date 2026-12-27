type Source = Record<string, unknown>;

export function ownBone(index?: number): number | undefined;
export function skinnedBone(set: Source, item: Source, fallback: number): number | undefined;
