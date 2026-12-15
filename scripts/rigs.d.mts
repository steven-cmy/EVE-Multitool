export interface RigEntry {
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

export function buildRigEntry(
  typeID: number,
  groupID: number,
  name: Record<string, string>,
  attributes: Map<number, number>,
): RigEntry;
