import type { StarbasesFile } from '../src/modules/starbase/domain/data';

/** SDE 的一条记录 */
type SdeRow = Record<string, unknown>;

export function createStarbasesCollector(): {
  addGroup(record: SdeRow): void;
  addType(record: SdeRow): void;
  addDogma(record: SdeRow): void;
  addResources(record: SdeRow): void;
  finish(): StarbasesFile;
};
