#!/usr/bin/env node
/**
 * 把 wiki 的副本页面整理成 src/modules/dungeon/data/spawns.json：每个副本哪一间、第几波、刷什么怪、掉什么。
 *
 * 用法：先 `npm run sde:index`，再把原文放到 dungeon-wiki/
 * （`git archive origin/feature/dungeon-wiki-data dungeon-wiki | tar x`，或者用 fetch.mjs 重新取），然后
 * `node scripts/dungeon-wiki/build.mjs`。手动跑，不进构建。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createNames, resolveNames } from './names.mjs';
import {
  alignRooms,
  clientRoom,
  groupKey,
  pairVersions,
  sameSentries,
  shareGroups,
  spotsFor,
  variantsOf,
} from './match.mjs';
import { factionsIn, readPage, sleeperNames } from './parse.mjs';

const RAW = 'dungeon-wiki';
const SDE = path.join('public', 'sde');
const OUT = path.join('src', 'modules', 'dungeon', 'data', 'spawns.json');
const ENTITY = 11;
const UNKNOWN_FACTION = 500021;

const lines = (file) =>
  fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const sde = (file) => JSON.parse(fs.readFileSync(path.join(SDE, file), 'utf8'));
const fold = (text) =>
  text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** SDE 的物品组：types 文件里只有组的编号。取一次存进 .cache */
async function loadGroups(release) {
  const file = path.join('.cache', `sde-groups-${release}.jsonl`);
  if (!fs.existsSync(file)) {
    const response = await fetch(`https://sde.evetech.net/tranquility/${release}/groups.jsonl`);
    if (!response.ok) throw new Error(`groups.jsonl: HTTP ${response.status}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, await response.text());
  }
  return new Map(lines(file).map((group) => [group.groupID, group]));
}

/** 掉落的文字里提到的物品：完整名称对得上的才算 */
function createItems(types) {
  const byName = new Map();
  for (const [id, name, , , market] of types) if (market) byName.set(fold(name), id);
  return (said) => {
    const words = fold(said).split(' ');
    const found = [];
    for (let i = 0; i < words.length; i += 1) {
      const tier = /^(\d+)(?:st|nd|rd|th)$/.exec(words[i]);
      if (tier && words[i + 1] === 'tier' && /^overseer/.test(words[i + 2] ?? '')) {
        const id = byName.get(`${words[i]} tier overseers personal effects`);
        if (id) found.push(id);
        continue;
      }
      for (let size = Math.min(8, words.length - i); size > 1; size -= 1) {
        const id = byName.get(words.slice(i, i + size).join(' '));
        if (!id) continue;
        found.push(id);
        i += size - 1;
        break;
      }
    }
    return [...new Set(found)];
  };
}

const { site, fetchedAt } = JSON.parse(fs.readFileSync(path.join(RAW, 'report.json'), 'utf8'));
const list = sde('dungeons.json');
const shards = new Map();
const roomsOf = (id) => {
  const n = id % 32;
  if (!shards.has(n)) shards.set(n, sde(`dungeon-rooms-${n}.json`));
  const { types, dungeons } = shards.get(n);
  return dungeons[id].map((room) => clientRoom(room, types));
};
const search = sde('types-search.json');
const every = [...search.types, ...sde('types-unpublished.json').types];
const groups = await loadGroups(search.release);
const names = createNames(
  every
    .filter(([, , , group]) => groups.get(group)?.categoryID === ENTITY)
    .map(([id, name, , group]) => [id, name, groups.get(group).name.en]),
);
const itemsIn = createItems(search.types);

const pages = lines(path.join(RAW, 'pages.jsonl'));
const sleepers = sleeperNames(
  lines(path.join(RAW, 'templates.jsonl')).find(({ title }) => /^template:npcwh$/i.test(title))
    .text,
);
const parsed = new Map();
const problems = new Map();
const read = (page) => {
  if (!parsed.has(page)) {
    const { groups: found, problems: odd } = readPage(page.text, sleepers);
    parsed.set(page, found);
    for (const [kind, said] of odd) {
      if (!problems.has(kind)) problems.set(kind, new Map());
      problems.get(kind).set(said, (problems.get(kind).get(said) ?? 0) + 1);
    }
  }
  return parsed.get(page);
};

/** 副本编号 → { page, variant, picked } */
const matched = new Map();
/** 副本编号 → 页面：有页面，但有几个版本，不知道写的是哪一个 */
const unsure = new Map();

// 站点：按名字找页面，同名的几个版本再挑
const byName = new Map();
for (const [id, name] of list.sites) {
  const { en } = list.names[name];
  if (!byName.has(en)) byName.set(en, []);
  byName.get(en).push(id);
}
for (const page of pages) {
  for (const name of page.names) {
    if (!byName.has(name) || !read(page).length) continue;
    const versions = byName.get(name).map((id) => ({ id, rooms: roomsOf(id) }));
    const many = new Set(versions.map(({ rooms }) => groupKey(rooms))).size > 1;
    const pairs = pairVersions(versions, variantsOf(read(page), many));
    for (const { id } of versions) {
      if (pairs.has(id)) matched.set(id, { page, ...pairs.get(id) });
      else unsure.set(id, page);
    }
  }
}

// 任务：页面标题里常带势力和等级，“The Blockade (Serpentis) (Level 4)”
const titleParts = (title) => {
  const level = /\blevel (\d)\b/i.exec(title)?.[1];
  const base = title
    .replace(/\((?:[^()]*\blevel \d[^()]*)\)/gi, '')
    .replace(/\(([^()]*)\)/g, (all, inside) =>
      factionsIn(inside).length || /^(?:mission|mercenaries)$/i.test(inside.trim()) ? '' : all,
    );
  const factions = [...title.matchAll(/\(([^()]*)\)/g)].flatMap(([, inside]) => factionsIn(inside));
  return { base: fold(base), level: level && Number(level), factions };
};
const field = (text, key) =>
  new RegExp(`\\|\\s*${key}\\s*=([^\\n|}]*)`, 'i').exec(text)?.[1].trim() ?? '';
const missionPages = new Map();
for (const page of pages) {
  if (!read(page).length) continue;
  const { base, level, factions } = titleParts(page.title);
  const about = {
    page,
    level: level ?? (Number(/^\d/.exec(field(page.text, 'level'))?.[0]) || undefined),
    factions: factions.length
      ? factions
      : [1, 2, 3, 4].flatMap((n) => factionsIn(field(page.text, `faction${n}`))),
  };
  for (const key of new Set([base, ...page.names.map(fold)])) {
    if (!missionPages.has(key)) missionPages.set(key, []);
    missionPages.get(key).push(about);
  }
}
const missions = new Map();
const aboutDungeon = new Map(
  list.missionDungeons.map(([id, faction, level]) => [id, { faction, level }]),
);
for (const [, name, dungeon] of list.missions) {
  const { en } = list.names[name];
  if (!missions.has(en)) missions.set(en, new Set());
  missions.get(en).add(dungeon);
}
for (const [name, ids] of missions) {
  const candidates = missionPages.get(fold(name));
  if (!candidates) continue;
  const levels = new Set([...ids].map((id) => aboutDungeon.get(id).level));
  for (const id of ids) {
    if (matched.has(id)) continue;
    const { faction, level } = aboutDungeon.get(id);
    const known = faction && faction !== UNKNOWN_FACTION;
    const rooms = roomsOf(id);
    const options = candidates.flatMap((about) =>
      variantsOf(read(about.page), false).map((variant) => {
        const said = /\blevel (\d)\b/i.exec(variant.title)?.[1];
        const itsLevel = said ? Number(said) : about.level;
        const own = factionsIn(variant.title);
        const factions = own.length ? own : about.factions;
        let score = 0;
        if (itsLevel)
          score += itsLevel === level ? 3 : levels.size > 1 || candidates.length > 1 ? -6 : 0;
        else if (levels.size > 1) score -= 3;
        if (known && factions.length) score += factions.includes(faction) ? 3 : -6;
        else if (
          !known &&
          factions.length &&
          new Set(candidates.flatMap((c) => c.factions)).size > 1
        )
          score -= 1;
        const placed = alignRooms(variant.rooms, rooms);
        return {
          page: about.page,
          variant,
          score: score + (placed?.score ?? -4),
          fit: score,
          ...(placed?.sure && { picked: placed.picked }),
        };
      }),
    );
    options.sort((a, b) => b.score - a.score);
    const [best, next] = options;
    if (best.fit >= 0 && best.score > -4 && (!next || best.score - next.score >= 1.5)) {
      matched.set(id, {
        page: best.page,
        variant: best.variant,
        picked: best.picked,
        how: 'mission',
      });
      unsure.delete(id);
    } else if (!unsure.has(id)) unsure.set(id, best.page);
  }
}

// 整理成输出
const factionWords = new Map([
  [500010, 'Guristas'],
  [500011, 'Angel'],
  [500012, 'Blood'],
  [500019, 'Sansha'],
  [500020, 'Serpentis'],
  [500025, 'Rogue Drone'],
  [500001, 'Caldari'],
  [500002, 'Minmatar'],
  [500003, 'Amarr'],
  [500004, 'Gallente'],
]);
const factionOf = new Map([
  ...list.sites.map(([id, , , faction]) => [id, faction]),
  ...list.missionDungeons.map(([id, faction]) => [id, faction]),
]);
const missed = new Map();
const flat = (kinds) => kinds.map((ids) => (ids.length === 1 ? ids[0] : ids));
const dropsOf = (drops) =>
  drops.map((drop) => {
    const types = itemsIn(drop.said);
    return { ...drop, ...(types.length && { types }) };
  });

function ratOf(row, context) {
  const {
    kinds,
    more,
    missed: lost,
  } = row.name
    ? resolveNames(row.name, names, { size: row.size, ...context })
    : { kinds: [], more: false, missed: [] };
  if (lost.length) missed.set(row.name, (missed.get(row.name) ?? 0) + 1);
  const vague = /^[?\s.]*$/.test(row.name);
  return {
    ...(kinds.length && { types: flat(kinds) }),
    ...(row.count && { count: row.count[0] === row.count[1] ? row.count[0] : row.count }),
    ...(row.size && { size: row.size }),
    ...(row.rank && !kinds.length && { rank: row.rank }),
    ...((lost.length || !kinds.length) &&
      !vague && { name: kinds.length ? lost.join(', ') : row.name }),
    ...(more && { more: 1 }),
    ...(row.friend && { friend: 1 }),
    ...(row.trigger && { trigger: row.trigger }),
    ...(row.drops.length && { drops: dropsOf(row.drops) }),
  };
}

const stats = { checked: 0, unchecked: 0, spots: 0, rooms: 0, noRoom: 0 };
const usedPages = [];
const pageIndex = (page) => {
  const at = usedPages.indexOf(page);
  return at < 0 ? usedPages.push(page) - 1 : at;
};
const dungeons = {};
/** 怪群编号 → [{ dungeon, group }]，只收对得上、那一处只刷一群的 */
const byGroup = new Map();
for (const [id, { page, variant, picked }] of [...matched].sort((a, b) => a[0] - b[0])) {
  const client = roomsOf(id);
  const context = { factions: [factionWords.get(factionOf.get(id))].filter(Boolean) };
  const out = [];
  const boxes = [];
  variant.rooms.forEach((room, i) => {
    const at = picked?.[i];
    const place = at === undefined ? undefined : client[at];
    // 摆着的炮台客户端里有，不重复列；没写船级、名字对得上的也是怪
    const isRat = (row) =>
      row.size
        ? !(row.size === 'sentry' && place?.sentries.some(Boolean))
        : !row.thing && resolveNames(row.name, names).kinds.length > 0;
    const spawning = room.groups.filter(({ rows }) => rows.some(isRat));
    const { spots, near } = place ? spotsFor(spawning, place) : { spots: [], near: [] };
    const rows = spawning.flatMap((group) => (group.said.maybe ? [] : group.rows.filter(isRat)));
    const triggers = place?.spots.reduce((total, spot) => total + spot.groups.length, 0) ?? 0;
    const sentries = place && sameSentries(room.sentries, place.sentries);
    const inRoom = place && {
      count: triggers > 0 && Math.abs(rows.length - triggers) <= (triggers < 5 ? 0 : 1),
      groups: place.spots.length > 2 && spawning.length === place.spots.length,
    };
    stats[place ? 'rooms' : 'noRoom'] += 1;
    for (const group of room.groups) {
      for (const row of group.rows) {
        if ((row.size && !group.said.things) || !row.drops.length) continue;
        boxes.push({
          ...(at !== undefined && { room: at }),
          name: row.name || row.thing,
          drops: dropsOf(row.drops),
        });
      }
    }
    spawning.forEach((group, n) => {
      const { said } = group;
      const spot = place?.spots[spots[n]];
      const proofs = [near[n], inRoom && (inRoom.count || inRoom.groups), sentries].filter(
        Boolean,
      ).length;
      const checked = proofs >= 2;
      stats[checked ? 'checked' : 'unchecked'] += 1;
      if (spot) stats.spots += 1;
      const entry = {
        ...(at !== undefined && { room: at }),
        ...(at === undefined && room.title && { place: room.title }),
        ...(said.wave !== undefined && { wave: said.wave }),
        ...(said.until !== undefined && { until: said.until }),
        ...(said.group !== undefined && { group: said.group }),
        ...(said.away && { away: said.away }),
        ...(spot && { spawn: spot.at }),
        ...(!checked && { checked: false }),
        ...(said.later && { later: 1 }),
        ...(said.auto && { auto: 1 }),
        ...(said.maybe && { maybe: 1 }),
        ...((group.sub || said.said) && {
          label: [group.sub, said.said].filter(Boolean).join(' · '),
        }),
        rats: group.rows.filter(isRat).map((row) => ratOf(row, context)),
      };
      out.push(entry);
      const own = new Set(spot?.groups);
      if (checked && own.size === 1 && !said.maybe) {
        const [key] = own;
        if (!byGroup.has(key)) byGroup.set(key, []);
        byGroup.get(key).push({ dungeon: id, group: entry });
      }
    });
  });
  if (out.length || boxes.length)
    dungeons[id] = { page: pageIndex(page), groups: out, ...(boxes.length && { boxes }) };
}

// 同一个怪群编号在别的副本里出现：刷的是同一群
const { shared, conflicts } = shareGroups(byGroup);
let carried = 0;
for (const id of new Set([...list.sites.map(([site]) => site), ...aboutDungeon.keys()])) {
  if (dungeons[id]) continue;
  const extra = [];
  roomsOf(id).forEach(({ spots }, room) => {
    for (const spot of spots) {
      const own = [...new Set(spot.groups)];
      const source = own.length === 1 && shared.get(own[0]);
      if (!source) continue;
      const { rats } = source.group;
      extra.push({
        room,
        spawn: spot.at,
        // 触发和掉落是那个副本的事，不搬
        rats: rats.map((rat) => ({ ...rat, trigger: undefined, drops: undefined })),
        from: source.dungeon,
      });
    }
  });
  if (!extra.length) continue;
  carried += extra.length;
  dungeons[id] = { page: dungeons[extra[0].from].page, shared: 1, groups: extra };
}

const several = Object.fromEntries(
  [...unsure]
    .filter(([id]) => !dungeons[id] || dungeons[id].shared)
    .map(([id, page]) => [id, pageIndex(page)]),
);
const content = {
  client: list.client,
  source: {
    name: 'EVE University Wiki',
    url: 'https://wiki.eveuniversity.org/',
    licence: site.text,
    licenceUrl: site.url,
    fetchedAt,
  },
  pages: usedPages.map(({ title, url, revision, timestamp }) => ({
    title,
    url,
    revision,
    timestamp,
  })),
  dungeons,
  several,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(content)}\n`);

const isSite = new Set(list.sites.map(([id]) => id));
const count = (ids, site) => ids.filter((id) => isSite.has(Number(id)) === site).length;
const whole = Object.keys(dungeons).filter((id) => !dungeons[id].shared);
console.log(`pages used: ${usedPages.length} of ${pages.length}`);
console.log(`dungeons with rats: ${count(whole, true)} sites, ${count(whole, false)} missions`);
console.log(
  `only through a shared spawn group: ${Object.keys(dungeons).length - whole.length} dungeons, ${carried} groups`,
);
console.log(`several versions, cannot tell which: ${Object.keys(several).length}`);
console.log(
  `groups: ${stats.checked} checked, ${stats.unchecked} not; ${stats.spots} placed on a spawn point; rooms ${stats.rooms}, unknown room ${stats.noRoom}`,
);
console.log(
  `spawn group conflicts: ${conflicts.length}`,
  conflicts.map(([key, ids]) => `${key}: ${ids.join('/')}`).join('; '),
);
for (const [kind, said] of problems)
  console.log(`unread ${kind}: ${[...said.values()].reduce((a, b) => a + b, 0)}`);
console.log(`names not found: ${missed.size}`);
console.log(
  [...missed]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 50)
    .map((entry) => entry.join(' ×'))
    .join('\n'),
);
