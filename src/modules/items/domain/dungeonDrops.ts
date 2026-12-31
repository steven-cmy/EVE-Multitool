import { loadJson } from '@/core/sde/relations';
import type { Localized } from '@/core/sde/types';

/** public/sde/dungeon-drops.json，由 scripts/dungeonDrops.mjs 生成；每一列的意思写在那里 */
export interface DungeonDropsFile {
  names: Localized[];
  pages: [title: string, url: string][];
  npcs: Record<string, Localized>;
  who: (string | number[])[];
  dungeons: [
    id: number,
    name: number,
    page: number,
    factionID: number,
    level: number,
    mission: number,
  ][];
  spots: [dungeon: number, room: number, who: number, sure: number, task: number][];
  items: Record<string, number[]>;
  kinds: [types: number[], spots: number[]][];
}

/** 在副本里的一处：哪一间的谁掉的 */
export interface DropPlace {
  dungeonID: number;
  /** 从 0 数；不知道是哪一间时没有 */
  room?: number;
  /** 怪（几种之一），或者 wiki 写的箱子名 */
  npcs: { id: number; name: Localized }[];
  box: string;
  sure: boolean;
  task: boolean;
}
export interface DungeonDrop {
  key: string;
  name: Localized;
  page: { title: string; url: string };
  factionID: number;
  /** 0 = 不是任务 */
  level: number;
  /** 同名、同一个 wiki 页的几个版本 */
  versions: { id: number; mission: number }[];
  places: DropPlace[];
}

/** 掉这件物品的副本；同名、同一个 wiki 页的几个版本合成一条，每处只列一次。有固定掉落的在前 */
export function dungeonDropsOf(file: DungeonDropsFile, typeID: number): DungeonDrop[] {
  const spots = new Set([
    ...(file.items[typeID] ?? []),
    ...file.kinds.flatMap(([types, where]) => (types.includes(typeID) ? where : [])),
  ]);
  const drops = new Map<string, DungeonDrop>();
  const seen = new Set<string>();
  for (const spot of [...spots].sort((a, b) => a - b)) {
    const [at, room, whoID, sure, task] = file.spots[spot]!;
    const [id, name, page, factionID, level, mission] = file.dungeons[at]!;
    const key = `${name} ${page}`;
    let drop = drops.get(key);
    if (!drop) {
      const [title, url] = file.pages[page]!;
      drop = {
        key,
        name: file.names[name]!,
        page: { title, url },
        factionID,
        level,
        versions: [],
        places: [],
      };
      drops.set(key, drop);
    }
    if (!drop.versions.some((version) => version.id === id)) drop.versions.push({ id, mission });
    // 几个版本的势力或等级不同时不写
    if (drop.factionID !== factionID) drop.factionID = 0;
    if (drop.level !== level) drop.level = 0;
    const look = [key, room, whoID, sure, task].join();
    if (seen.has(look)) continue;
    seen.add(look);
    const who = file.who[whoID]!;
    drop.places.push({
      dungeonID: id,
      room: room < 0 ? undefined : room,
      npcs:
        typeof who === 'string' ? [] : who.map((npc) => ({ id: npc, name: file.npcs[npc] ?? {} })),
      box: typeof who === 'string' ? who : '',
      sure: !!sure,
      task: !!task,
    });
  }
  const isSure = (drop: DungeonDrop) => drop.places.some(({ sure }) => sure);
  return [...drops.values()].sort((a, b) => Number(isSure(b)) - Number(isSure(a)));
}

export const loadDungeonDrops = loadJson<DungeonDropsFile>('dungeon-drops.json');
