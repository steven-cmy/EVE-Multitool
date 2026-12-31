type Names = Record<string, string>;
export const NAME_LANGS: string[];
export function researchFields(
  searchTypes: [typeID: number, en: string, zh: string, groupID: number, marketGroupID: number, names: Names][],
  skillUsers: Record<number, number[]>,
): Map<number, { name: Names; datacoreID: number }>;
export function reachableSystems(edges: [number, number][], from?: number): Set<number>;
export function buildAgents(source: {
  characters: {
    characterID: number;
    corporationID: number;
    locationID?: number;
    name: Names;
    skills?: { typeID: number }[];
    agent?: { agentTypeID: number; divisionID: number; level: number; isLocator?: boolean };
  }[];
  agentsInSpace: { agentID: number; dungeonID: number; solarSystemID: number }[];
  stations: { stationID: number; solarSystemID: number }[];
  corporationFaction: ReadonlyMap<number, number | undefined>;
  divisions: { divisionID: number; name: Names }[];
  edges: [number, number][];
  fields: ReadonlyMap<number, { name: Names; datacoreID: number }>;
}): {
  agents: [number, number, number, number, number, number, 0 | 1][];
  corporations: [id: number, factionID: number][];
  divisions: [id: number, name: Names][];
  sites: [id: number, systemID: number][];
  research: number[][];
  fields: [skillID: number, datacoreID: number, name: Names][];
  names: [id: number, name: Names][];
  byLang: Record<string, string[]>;
};
export function keyOf(record: object): number;
interface ArcRecord {
  name: Names;
  factionID?: number;
  arcRestartInterval?: number;
  missions: { agentID: number; nextMissions?: number[] }[];
}
export function arcMissionIDs(arcs: ArcRecord[]): Set<number>;
export function buildEpicArcs(
  arcs: ArcRecord[],
  missions: ReadonlyMap<
    number,
    { name?: Names; killMission?: { dungeonID?: number }; courierMission?: object }
  >,
): {
  id: number;
  name: Names;
  factionID?: number;
  restartDays?: number;
  steps: {
    id: number;
    name: Names;
    agentID: number;
    kind: 'site' | 'courier' | 'talk';
    dungeonID?: number;
    next: number[];
  }[];
}[];
