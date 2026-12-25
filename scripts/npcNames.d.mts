type Names = Record<string, string>;
export function buildNpcNames(source: {
  stations: {
    stationID: number;
    solarSystemID: number;
    celestialIndex?: number;
    orbitID?: number;
    orbitIndex?: number;
    ownerID?: number;
    operationID?: number;
    useOperationName?: boolean;
  }[];
  operations: { operationID: number; operationName?: Names }[];
  corporations: { corporationID: number; name?: Names }[];
  factions: [number, Names][];
  planetNames: Map<string, Names>;
  getMoon: (id: number) => Promise<{ uniqueName?: Names } | undefined>;
}): Promise<{
  corporations: [number, Names][];
  factions: [number, Names][];
  operations: [number, Names][];
  stations: [number, number, number, number, number, number][];
  orbits: [number, Names, 1?][];
}>;
