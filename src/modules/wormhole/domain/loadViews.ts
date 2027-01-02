import { unpackBlocks } from '@/shared/image/blocks';
import type { ViewSet, Views, WormholeSkies } from '../../../../scripts/wormholeSkies.mjs';

/** 和 scripts/wormholeSkies.mjs 的 VIEW_SIZE 一致 */
export const VIEW_SIZE = 256;

const readJson = async <T>(name: string): Promise<T> => {
  const response = await fetch(`${import.meta.env.BASE_URL}sde/${name}`);
  if (!response.ok) throw new Error(`${name} is missing, run npm run sde:index`);
  return (await response.json()) as T;
};
/** 用到时才下载，之后留在内存；失败不缓存 */
const once = <T>(files: Map<string, Promise<T>>, key: string, load: () => Promise<T>) => {
  if (!files.has(key)) {
    const loading = load();
    loading.catch(() => files.delete(key));
    files.set(key, loading);
  }
  return files.get(key)!;
};

const skies = new Map<string, Promise<WormholeSkies>>();
export const loadSkies = (): Promise<WormholeSkies> =>
  once(skies, 'skies', () => readJson('wormhole-skies.json'));

export type Pictures = ReadonlyMap<string, Uint8ClampedArray<ArrayBuffer>>;
const pictures = new Map<string, Promise<Pictures>>();

export const decodeView = (text: string): Uint8ClampedArray<ArrayBuffer> => {
  const blocks = Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
  return new Uint8ClampedArray(unpackBlocks(blocks, 'bc1', VIEW_SIZE, VIEW_SIZE, 1));
};

/** 星云 → RGBA，256×256 */
export const loadPictures = (set: ViewSet): Promise<Pictures> =>
  once(pictures, set, async () => {
    const { views } = await readJson<{ views: Views }>(`wormhole-views-${set}.json`);
    return new Map(Object.entries(views).map(([sky, [, text]]) => [sky, decodeView(text)]));
  });
