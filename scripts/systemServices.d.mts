export function countSystemServices(source: {
  stations: { solarSystemID: number; operationID?: number; ownerID?: number }[];
  operations: Map<number, number[]>;
  corporationFaction: Map<number, number>;
  militiaFactions: Set<number>;
  security: Map<number, number>;
}): number[][];
export function starClass(typeName: string | undefined): string;
