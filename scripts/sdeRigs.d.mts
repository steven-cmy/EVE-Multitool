export const MANUFACTURING_RIG_GROUPS: number[];
export const LAB_RIG_GROUPS: number[];

export interface RigRow {
  typeID: number;
  groupID: number;
  name: Record<string, string>;
  materialPercent: number;
  timePercent: number;
  costPercent: number;
  hiSec: number;
  lowSec: number;
  nullSec: number;
  size: number;
  calibration: number;
}

export function buildRigRows(
  searchRows: Iterable<readonly unknown[]>,
  attributes: Map<number, Map<number, number>>,
): RigRow[];
