import type { PageGroup } from './parse.mjs';

interface ClientRoom {
  /** [网子塔, 导弹台, 其余的炮] */
  sentries: number[];
  names: Set<string>;
  spots: { at: number[]; groups: number[]; away?: number }[];
  gates: number;
}
interface Variant {
  title: string;
  rooms: object[];
}
export function variantsOf(groups: readonly PageGroup[], many: boolean): Variant[];
export function pairVersions(
  versions: { id: number; rooms: ClientRoom[] }[],
  variants: Variant[],
): Map<number, { variant: Variant; picked?: number[]; how: string }>;
interface Found {
  dungeon: number;
  group: { rats: { types?: (number | number[])[] }[]; checked?: boolean };
}
export function shareGroups(byGroup: ReadonlyMap<number, Found[]>): {
  shared: Map<number, Found>;
  conflicts: [key: number, dungeons: number[]][];
};
