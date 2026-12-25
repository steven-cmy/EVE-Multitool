export function buildMapCharacter(tables: {
  characters: {
    characterID: number;
    corporationID: number;
    locationID?: number;
    agent?: { agentTypeID: number; level: number };
  }[];
  agentsInSpace: { agentID: number; solarSystemID: number }[];
  stations: { stationID: number; solarSystemID: number }[];
  corporationFaction: ReadonlyMap<number, number | undefined>;
  contraband: {
    typeID: number;
    factions?: { factionID: number; confiscateMinSec: number; attackMinSec: number }[];
  }[];
}): {
  agents: number[][];
  corporations: [corporationID: number, factionID: number][];
  contraband: [typeID: number, factionID: number, confiscate: number, attack: number][];
};
