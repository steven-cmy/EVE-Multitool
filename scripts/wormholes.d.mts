/** SDE 的一条记录 */
type SdeRow = Record<string, unknown>;

export function createWormholesCollector(): {
  addType(record: SdeRow): void;
  addAttribute(record: SdeRow): void;
  addDogma(record: SdeRow): void;
  addSystem(record: SdeRow): void;
  addConstellation(record: SdeRow): void;
  addFaction(record: SdeRow): void;
  addRegion(record: SdeRow): void;
  addSecondarySun(record: SdeRow): void;
  addStar(record: SdeRow): void;
  finish(): Record<string, unknown> & { terms: Record<string, Record<string, string>> };
};
