type Names = Partial<Record<string, string>>;
/** 去掉 SDE 名称里的内部标注，和英文相同的语言不留 */
export function cleanName(name: Names): Names;
export const SHARDS: number;
export const ROOM_FILES: string[];
export const EMPTY_LIST: Record<string, never[]>;
export const EMPTY_SHARD: { types: never[]; dungeons: Record<string, never> };
export const UNIT: number;
export const KINDS: string[];

export interface ClientObject {
  id: number;
  type: number;
  at: number[];
  /** 警戒距离、分散距离（米） */
  aggression?: number;
  jitter?: number;
  /** 可采集物的储量（单位数） */
  amount?: number;
  /** 偏航、俯仰、滚转（度） */
  turn?: number[];
  /** 摆放物自己要等或要触发才出现 */
  waits?: boolean;
  /** 在这里刷怪的触发器：怪群编号、要不要触发、备注里的第几波（没有是 0） */
  spawns: { group: number; triggered: boolean; wave: number }[];
}
export interface ClientDungeon {
  level: number;
  factionID: number;
  entry: number;
  ships: Map<number, number[]>;
  rooms: {
    id: number;
    name: string;
    /** 标题、正文的文字编号；0 是没有 */
    message: number[];
    grid: number[];
    objects: ClientObject[];
  }[];
}
/** 备注里写的第几波；没有写是 0 */
export function waveIn(note: string): number;
export function parseDungeons(
  data: Buffer,
  wanted: ReadonlySet<number>,
  layout?: string,
): Map<number, ClientDungeon>;
export function readDungeons(
  client: { read(path: string): Promise<Buffer> },
  wanted: ReadonlySet<number>,
): Promise<Map<number, ClientDungeon>>;
export function readMessages(
  client: { read(path: string): Promise<Buffer> },
  dungeons: ReadonlyMap<number, ClientDungeon>,
): Promise<Map<number, Names>>;
export function gridOf(rooms: readonly { grid: number[] }[]): number[][];
export function linkRooms(
  rooms: readonly { name: string; spot: number[]; gates: { id: number; at: number[] }[] }[],
  first: number,
): { order: number[]; to: Map<number, { room: number; sure: boolean }> };
export function landingOf(
  objects: readonly ClientObject[],
  entry: number,
): { at: number[]; sure: boolean } | undefined;
type Mark = [id: number, name: number, mark: string | Names];
export function marksOf(
  groups: [name: number, ids: number[]][],
  thingsOf: (id: number) => { typeID: number; radius: number; name: Names }[],
  titles?: ReadonlyMap<number, string>,
): Mark[];
export function createDungeonsCollector(): {
  addType(
    record: {
      typeID: number;
      groupID: number;
      graphicID?: number;
      radius?: number;
      volume?: number;
      name?: Names;
    },
    categoryID: number,
  ): void;
  addGraphic(record: { graphicID: number; sofHullName?: string; graphicFile?: string }): void;
  /** 第一列是编号的 SDE 记录 */
  addDungeon(record: object): void;
  addArchetype(record: object): void;
  addMission(record: object): void;
  wanted(): Set<number>;
  finish(
    parsed: ReadonlyMap<number, ClientDungeon>,
    texts?: ReadonlyMap<number, Names>,
    titles?: ReadonlyMap<number, string>,
  ): {
    list: {
      names: Names[];
      sites: number[][];
      marks: Mark[];
      missions: number[][];
      archetypes: [id: number, title: Names][];
      missionDungeons: number[][];
      counts: number[][];
    };
    shards: {
      types: [number, number, number, Names, number?, number?, number?][];
      dungeons: Record<string, Room[]>;
    }[];
  };
};
interface Room {
  name?: string;
  message?: [title: Names, body: Names];
  spot: number[];
  landing?: number[];
  guess?: 1;
  gates?: number[][];
  spawns?: number[][];
  spawnInfo?: number[][];
  items: number[][];
  turns: (number[] | 0)[];
  amounts?: (number[] | 0)[];
}
