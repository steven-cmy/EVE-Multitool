export function parseResourceIndex(
  text: string,
): Map<string, { file: string; size: number; packed: number }>;
export function byFolder(
  index: Map<string, { file: string; size: number; packed: number }>,
): Map<string, Record<string, [file: string, packed: number]>>;
