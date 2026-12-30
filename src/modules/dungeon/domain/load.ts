import { loadNpcNames } from '@/core/sde/npcNames';
import {
  buildList,
  buildRooms,
  type DungeonList,
  type DungeonsFile,
  type Room,
  type RoomsFile,
  SHARDS,
} from './data';

const read = async <T>(name: string): Promise<T> => {
  // 注意用 BASE_URL：GitHub Pages 部署在子路径下
  const response = await fetch(`${import.meta.env.BASE_URL}sde/${name}.json`);
  if (!response.ok) throw new Error(`SDE ${name}.json missing, run npm run sde:index`);
  return (await response.json()) as T;
};

/** 失败不缓存，下次再试 */
const cached = <K, T>(load: (key: K) => Promise<T>) => {
  const known = new Map<K, Promise<T>>();
  return (key: K): Promise<T> => {
    let pending = known.get(key);
    if (!pending) {
      pending = load(key).catch((error) => {
        known.delete(key);
        throw error;
      });
      known.set(key, pending);
    }
    return pending;
  };
};

const list = cached(async () => {
  // 势力的名称；读不到时只是写编号
  const [file] = await Promise.all([
    read<DungeonsFile>('dungeons'),
    loadNpcNames().catch(() => undefined),
  ]);
  return buildList(file);
});
export const loadDungeons = (): Promise<DungeonList> => list('');

const shard = cached((n: number) => read<RoomsFile>(`dungeon-rooms-${n}`));
/** 没有这个副本时是 undefined */
export const loadRooms = async (id: number): Promise<Room[] | undefined> =>
  buildRooms(await shard(id % SHARDS), id);
