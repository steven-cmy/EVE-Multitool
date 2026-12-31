type Names = Partial<Record<string, string>>;
export type MissionRewardRow = [
  about: [
    name: number,
    faction: number,
    level: number,
    dungeon: number,
    page: number,
    siteFaction: number,
    arc: number,
  ],
  items: [typeID: number, count: number, bonus: number, minutes: number][],
];
export function createMissionRewardsCollector(): {
  /** 第一列是编号的 SDE 记录 */
  addMission(record: object): void;
  finish(
    arcs: readonly {
      id: number;
      name: Names;
      factionID?: number;
      steps: readonly { id: number; agentID: number }[];
    }[],
    levels: ReadonlyMap<number, number>,
    dungeons: {
      names: Names[];
      missions: number[][];
      missionDungeons: number[][];
      counts: number[][];
    },
  ): { names: Names[]; arcs: [id: number, name: Names][]; missions: MissionRewardRow[] };
};
