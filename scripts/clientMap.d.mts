export interface Client {
  read(path: string): Promise<Buffer>;
  /** 存储路径，带内容哈希：没变就不用重新下载 */
  fileOf(path: string): string;
}
type Ores = [typeID: number, count: number][];

export function openClient(build: number | string): Promise<Client>;
export function dataStart(data: Buffer, layout: string): number;
export function dictEntries(
  data: Buffer,
  at: number,
  entrySize?: number,
): Generator<[key: number, at: number]>;
export function parseLandmarks(data: Buffer, layout?: string): Map<number, [number, number]>;
export function parseBelts(data: Buffer, layout?: string): Map<number, Ores>;
export function parseWrecks(data: Buffer, layout?: string): Map<number, number>;
export function readWrecks(client: Client): Promise<Map<number, number>>;
export function readLandmarks(client: Client): Promise<Map<number, [number, number]>>;
export function readBelts(client: Client): Promise<Map<number, Ores>>;
export function oreRows(
  belts: ReadonlyMap<number, Ores>,
  systemOf: ReadonlyMap<number, number>,
  groupOf: ReadonlyMap<number, number>,
): { systems: number[][]; belts: number[][] };
/** 空间站的外观：文件的路径和结构说明的哈希 */
export const STATIONS: { path: string; layout: string };
export function parseStationLooks(data: Buffer, layout?: string): Map<number, number>;
export function parseFacings(
  data: Buffer,
  layout?: string,
): Map<number, [yaw: number, pitch: number, roll: number]>;
