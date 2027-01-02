type Names = Partial<Record<string, string>>;
export type SpaceKind = 'high' | 'low' | 'null' | 'pochven';
/** wormhole-skies.json 的内容 */
export interface WormholeSkies {
  /** 虫洞等级 → 星云 */
  classes: Record<string, string>;
  /** [星域 ID, 名称, 星云, 有哪些去向] */
  regions: [number, Names, string, SpaceKind[]][];
}
export type ViewSet = 'space' | 'empire' | 'null';
/** 星云 → [客户端文件, base64 的 BC1 压缩块] */
export type Views = Record<string, [string, string]>;

export const VIEW_FILES: Record<ViewSet, string>;
export const SKIES_FILE: string;
export const VIEW_SIZE: number;
export function shrinkView(data: Buffer): Buffer;
export function createWormholeSkiesCollector(): {
  addRegion(record: Record<string, unknown>): void;
  addGraphic(record: Record<string, unknown>): void;
  finish(systems: unknown[][]): WormholeSkies;
};
export function viewSets(skies: WormholeSkies): Record<ViewSet, Set<string>>;
export function readViews(
  client: { fileOf(path: string): string; read(path: string): Promise<Buffer> },
  skies: WormholeSkies,
  previous?: Views,
): Promise<Record<ViewSet, Views>>;
