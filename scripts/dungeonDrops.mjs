/**
 * 哪些副本掉这件物品：把 wiki 整理出来的掉落（spawns.json）反过来做索引，写成 dungeon-drops.json，
 * 物品页的「获得来源」用。只收有页面的副本；死亡空间装备、势力装备这种只写了一类的，类里每一件都算。
 */

/**
 * @param spawns scripts/dungeonNpcs.mjs 的 readSpawns()
 * @param list 写好的 dungeons.json；沿用的旧文件可能缺几列，缺了就当没有页面
 * @param npcNames dungeon-npcs.json 的 names
 */
export function buildDungeonDrops(
  { dungeons = {}, pages = [], kinds = [] },
  { names = [], sites = [], missions = [], missionDungeons = [] },
  npcNames,
) {
  const missionsOf = new Map();
  for (const [id, name, dungeon] of missions)
    missionsOf.set(dungeon, [...(missionsOf.get(dungeon) ?? []), { id, name }]);
  const levels = new Map(missionDungeons.map(([id, faction, level]) => [id, { faction, level }]));
  /** 副本 → [名称, 势力, 任务等级, 任务]；几个任务共用一个副本时取名字和 wiki 页面一样的 */
  const about = new Map(sites.map(([id, name, , faction]) => [id, [name, faction, 0, 0]]));
  for (const [id, { faction, level }] of levels) {
    const options = missionsOf.get(id) ?? [];
    const title = pages[dungeons[id]?.page]?.title ?? '';
    const mission = options.find(({ name }) => title.startsWith(names[name].en)) ?? options[0];
    if (mission) about.set(id, [mission.name, faction, level, mission.id]);
  }

  /** 去重后的表，返回序号 */
  const tableOf = () => {
    const rows = [];
    const known = new Map();
    const add = (row) => {
      const key = JSON.stringify(row);
      if (!known.has(key)) known.set(key, rows.push(row) - 1);
      return known.get(key);
    };
    return { rows, add };
  };
  const [usedNames, usedPages, who, places, spots] = Array.from({ length: 5 }, tableOf);
  const items = new Map();
  const byKind = kinds.map(() => new Set());
  const npcs = {};
  const record = (id, room, source, drops = []) => {
    for (const { types = [], kinds: groups = [], sure, task } of drops) {
      if (!types.length && !groups.length) continue;
      const [name, ...rest] = about.get(id);
      const { title, url } = pages[dungeons[id].page];
      const place = places.add([
        id,
        usedNames.add(names[name]),
        usedPages.add([title, url]),
        ...rest,
      ]);
      const spot = spots.add([place, room ?? -1, who.add(source), sure ? 1 : 0, task ? 1 : 0]);
      for (const type of types) items.set(type, (items.get(type) ?? new Set()).add(spot));
      for (const group of groups) byKind[group].add(spot);
      if (Array.isArray(source)) for (const npc of source) npcs[npc] = npcNames[npc] ?? {};
    }
  };
  for (const [key, { groups, boxes = [] }] of Object.entries(dungeons)) {
    const id = Number(key);
    if (!about.has(id)) continue;
    for (const { room, rats } of groups)
      for (const { types, name, size, drops } of rats)
        record(id, room, types?.map((type) => [type].flat()[0]) ?? name ?? size ?? '', drops);
    for (const { room, name, drops } of boxes) record(id, room, name, drops);
  }
  const used = kinds.flatMap(({ types }, i) => (byKind[i].size ? [[types, [...byKind[i]]]] : []));
  return {
    names: usedNames.rows,
    /** [标题, 网址] */
    pages: usedPages.rows,
    /** 怪 → 名称 */
    npcs,
    /** 谁掉的：怪的编号（几种之一），或者 wiki 写的箱子名 */
    who: who.rows,
    /** [副本, 名称序号, 页面序号, 势力, 任务等级, 任务]；不是任务的是 0 */
    dungeons: places.rows,
    /** [副本序号, 第几间（从 0 数；-1 是不知道）, 谁掉的, 是否固定, 是否任务物品] */
    spots: spots.rows,
    /** 物品 → 在哪几处 */
    items: Object.fromEntries([...items].map(([type, found]) => [type, [...found]])),
    /** [这一类的物品, 在哪几处] */
    kinds: used,
  };
}

/** 全部会掉的物品 */
export const droppedTypes = ({ items, kinds }) => [
  ...Object.keys(items).map(Number),
  ...kinds.flatMap(([types]) => types),
];
