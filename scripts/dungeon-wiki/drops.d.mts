export interface DropKind {
  name?: string;
  faction?: string;
  size?: string;
  types: number[];
}
export function fold(text: string): string;
export function moduleSize(name: string, market: string | undefined): string | undefined;
export function createDrops(sde: {
  /** types-search.json 的行 */
  types: unknown[][];
  categoryOf(group: number): number | undefined;
  marketName(market: number): string | undefined;
}): {
  table: DropKind[];
  read(said: string, factionID: number | undefined): { types: number[]; kinds: number[] };
};
