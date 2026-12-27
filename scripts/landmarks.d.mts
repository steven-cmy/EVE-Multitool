type Row = Record<string, unknown>;
type Names = Record<string, string>;

export type LandmarkRow = [
  id: number,
  x: number,
  y: number,
  z: number,
  flatX: number,
  flatY: number,
  name: Names,
  text: Names,
  systemID: number,
  constellationID: number,
  /** 二维位置是推算的：1，来自客户端：0 */
  estimated: number,
];

export function createLandmarksCollector(): {
  addSystem(record: Row): void;
  addConstellation(record: Row): void;
  addRegion(record: Row): void;
  addLandmark(record: Row): void;
  finish(flatByID?: ReadonlyMap<number, readonly [number, number]>): { landmarks: LandmarkRow[]; regions: [number, Names][] };
};
