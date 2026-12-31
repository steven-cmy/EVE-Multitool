type Names = Partial<Record<string, string>>;
interface Drop {
  types?: number[];
  kinds?: number[];
  sure?: boolean;
  task?: boolean;
}
export interface DungeonDrops {
  names: Names[];
  pages: [title: string, url: string][];
  npcs: Record<number, Names>;
  who: (string | number[])[];
  dungeons: number[][];
  spots: number[][];
  items: Record<number, number[]>;
  kinds: [types: number[], spots: number[]][];
}
export function buildDungeonDrops(
  spawns: {
    pages?: { title: string; url: string }[];
    kinds?: { types: number[] }[];
    dungeons?: Record<
      string,
      {
        page: number;
        groups: {
          room?: number;
          rats: {
            types?: (number | number[])[];
            name?: string;
            size?: string;
            drops?: Drop[];
          }[];
        }[];
        boxes?: { room?: number; name: string; drops: Drop[] }[];
      }
    >;
  },
  list: {
    names?: Names[];
    sites?: number[][];
    missions?: number[][];
    missionDungeons?: number[][];
  },
  npcNames: Record<number, Names>,
): DungeonDrops;
export function droppedTypes(drops: DungeonDrops): number[];
