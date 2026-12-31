/**
 * wiki 页面和客户端副本配对：哪一份页面内容说的是哪个副本、哪一间、哪一处刷新区。
 * 依据只有客户端里看得到的：炮台、建筑的名字、刷新区离落点多远。拿不准就不配，或者标“未核对”。
 */
import { readLabel, factionsIn } from './parse.mjs';

/** 距离对得上：wiki 写的多是概数，放宽 4 公里 */
export const NEAR = 4000;
const fold = (text) =>
  text
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** 炮台分三种数：[网子塔, 导弹台, 其余的炮] */
export function sentryKind(name) {
  if (/stasis|web/i.test(name)) return 0;
  return /missile|cruise|torpedo|rocket/i.test(name) ? 1 : 2;
}

const SINGLE =
  /^(?:walk?th?r?ough\w*|walktrhough|walkthroughs?|site|site details|details|single .*(?:pocket|room).*|deadspace pocket|enem(?:y|ies)|hostiles?|npcs?|defenders:?|overview|general|spawns?|combat|the site|site info\w*|strategy|encounter|mission details|pocket|room|rats|waves?|waves? details|information|description|tips)$/i;
const ROOMS = /\b(?:room|pocket|area|chamber|section|level|zone|gate)\b/i;
const WARP = /^warp[- ]?in\b|^on warp|^entrance|^arrival/i;
/** 这些标题说的是另一份内容：几个地点、几种布局、几个势力 */
const VARIANT =
  /\b(?:variants?|variations?|versions?|types?|layouts?|locations?|parts?|stages?|steps?|examples?|haven|sanctum|spawn|sites?)\b|\((?:rock|gas|high|low|null)[^)]*\)/i;

const WAVES = /^(?:initial|wave|reinforcement|\w+ (?:spawn|wave))\b/i;

/** 各级标题 → { variant（哪一份内容）, room（哪一间）, sub（这一间里的哪一处） } */
export function placeOf(path, many) {
  let variant = [];
  let room = '';
  let inside = false;
  let sub = '';
  for (const title of path) {
    if (SINGLE.test(title)) continue;
    if (WARP.test(title) || (ROOMS.test(title) && !/\b(?:variant|variation|type)\b/i.test(title))) {
      room = title;
      inside = true;
      sub = '';
    } else if (WAVES.test(title) || /^(?:structures?|loot|mining|hacking)\b/i.test(title)) continue;
    // 一间下面的小标题说的还是这一间
    else if (inside && !/\b(?:variants?|variations?|versions?|layouts?)\b/i.test(title))
      sub = title;
    else if (VARIANT.test(title) || factionsIn(title).length || (many && !room)) {
      variant = [...variant, title];
      room = '';
    } else room = title;
  }
  return { variant: variant.join(' / '), room, sub };
}

/** 页面的各组 → 每份内容 { title, rooms: [{ title, groups, things, sentries }] } */
export function variantsOf(groups, many) {
  const variants = new Map();
  for (const group of groups) {
    const label = [...group.path.filter((title) => WAVES.test(title)), group.caption, group.part]
      .filter(Boolean)
      .map(readLabel);
    const said = Object.assign({}, ...label);
    const place = placeOf(group.path, many);
    const title = place.variant;
    if (!variants.has(title)) variants.set(title, { title, rooms: new Map() });
    const { rooms } = variants.get(title);
    const key = said.room !== undefined ? `room ${said.room}` : place.room;
    if (!rooms.has(key))
      rooms.set(key, { title: key, groups: [], things: new Set(), sentries: [0, 0, 0] });
    const room = rooms.get(key);
    // 建筑表和怪表分开：表里没有写船级的行都是建筑
    for (const row of group.rows) {
      if (row.thing || said.things || !row.size) room.things.add(row.name);
      if (row.size === 'sentry' && !said.wave && !said.maybe && row.count)
        room.sentries[sentryKind(row.name)] += row.count[1] ?? row.count[0];
    }
    room.groups.push({ ...group, said, ...(place.sub && { sub: place.sub }) });
  }
  return [...variants.values()].map(({ title, rooms }) => ({ title, rooms: [...rooms.values()] }));
}

/** 客户端的一间：炮台数、看得见的东西的名字、刷新区离落点的距离 */
export function clientRoom(room, types) {
  const sentries = [0, 0, 0];
  const names = new Set();
  for (const [index, ...at] of room.items) {
    const [, kind, , name] = types[index];
    names.add(fold(name.en ?? ''));
    if (kind === 1) sentries[sentryKind(name.en ?? '')] += at.length / 3;
  }
  const landing = room.landing;
  const spots = (room.spawns ?? []).map(([x, y, z, , ...groups]) => ({
    at: [x, y, z],
    groups,
    ...(landing && { away: 10 * Math.hypot(x - landing[0], y - landing[1], z - landing[2]) }),
  }));
  return { sentries, names, spots, gates: room.gates?.length ?? 0 };
}

const sum = (list) => list.reduce((total, value) => total + value, 0);
export const sameSentries = (a, b) => sum(a) > 0 && a.every((count, i) => count === b[i]);
const thingNames = (text) => {
  const inner = [...text.matchAll(/\(([^()]+)\)/g)].map(([, name]) => name);
  return [text.replace(/\([^()]*\)/g, ' '), ...inner].flatMap((name) => name.split('/')).map(fold);
};
/** 到处都有的东西说明不了是哪一间 */
const COMMON =
  /^(?:|acceleration gate|asteroids?|beacon|container|cargo container|wreck|structure|veldspar|gate)$/;

/** 页面的一间和客户端的一间像不像 */
export function alike(wiki, client) {
  let score = 0;
  const rats = wiki.groups.some(
    ({ rows, said }) => !said.things && rows.some(({ size }) => size && size !== 'sentry'),
  );
  if (rats && !client.spots.length) score -= 3;
  if (sameSentries(wiki.sentries, client.sentries)) score += 4;
  else {
    const [a, b] = [sum(wiki.sentries), sum(client.sentries)];
    if (a && a === b) score += 2;
    else if (a || b) score -= (2 * Math.abs(a - b)) / Math.max(a, b);
  }
  let found = 0;
  for (const thing of wiki.things)
    if (thingNames(thing).some((name) => !COMMON.test(name) && client.names.has(name))) found += 1;
  score += Math.min(found, 3) * 1.5;
  const away = wiki.groups.filter(({ said }) => said.away && !said.things);
  if (away.length && client.spots.length)
    score +=
      away.filter(({ said }) => client.spots.some((spot) => fits(said.away, spot.away))).length /
      away.length;
  return score;
}
const fits = ([low, high], away) => away >= low - NEAR && away <= high + NEAR;

/** 页面的几间按先后放进客户端的几间，总分最高的放法；second 是换一种放法最多几分 */
export function alignRooms(wiki, client) {
  const table = wiki.map((room) => client.map((other) => alike(room, other)));
  const all = [];
  const walk = (i, from, picked, score) => {
    if (all.length > 20000) return;
    if (i === wiki.length) return void all.push({ picked, score });
    for (let j = from; j <= client.length - (wiki.length - i); j += 1)
      walk(i + 1, j + 1, [...picked, j], score + table[i][j]);
  };
  if (wiki.length <= client.length && client.length <= 16) walk(0, 0, [], 0);
  all.sort((a, b) => b.score - a.score);
  if (!all.length) return undefined;
  const [best, next] = all;
  const spawning = client.flatMap(({ spots }, i) => (spots.length ? [i] : []));
  const sure = !next || best.score - next.score >= 1 || spawning.join() === best.picked.join();
  return { ...best, sure };
}

/** 副本的怪群编号：完全一样的几个版本刷的是同样的怪 */
export const groupKey = (rooms) =>
  rooms
    .map(({ spots }) =>
      [...new Set(spots.flatMap(({ groups }) => groups))].sort((a, b) => a - b).join(),
    )
    .join(';');

/**
 * 同名的几个副本和页面的几份内容怎么对应。`versions`：[{ id, rooms }]，`variants` 来自 variantsOf。
 * 返回 Map(副本编号 → { variant, picked, sure, how })；挑不出唯一一个的不在里面。
 */
export function pairVersions(versions, variants) {
  const out = new Map();
  const classes = new Map();
  for (const version of versions) {
    const spawning = version.rooms.some(({ spots }) => spots.length);
    const key = spawning ? groupKey(version.rooms) : `#${version.id}`;
    if (!classes.has(key)) classes.set(key, []);
    classes.get(key).push(version);
  }
  const sorts = [...classes.values()];
  const useful = variants.filter(({ rooms }) => rooms.length);
  const give = (list, variant, how) => {
    for (const { id, rooms } of list) {
      const placed = alignRooms(variant.rooms, rooms);
      out.set(id, { variant, how, ...(placed?.sure && { picked: placed.picked }) });
    }
  };
  if (!useful.length) return out;
  if (sorts.length === 1 && useful.length === 1) {
    give(sorts[0], useful[0], versions.length > 1 ? 'same' : 'only');
    return out;
  }
  // 只在一部分版本里出现的建筑：标题和表里提到的，就是那个版本
  const known = sorts.map(
    ([{ rooms }]) => new Set(rooms.flatMap(({ names }) => [...names].flatMap(wordsIn))),
  );
  const special = known.map((words) =>
    [...words].filter((word) => !known.every((other) => other.has(word))),
  );
  const scores = sorts.map((list, i) =>
    useful.map((variant) => {
      const placed = Math.max(
        ...list.map(({ rooms }) => alignRooms(variant.rooms, rooms)?.score ?? -9),
      );
      const words = variantWords(variant);
      return placed + 1.5 * Math.min(2, special[i].filter((word) => words.has(word)).length);
    }),
  );
  // 几份内容和几个版本一样多：看整套怎么放总分最高。写着“第几个地点”的是远征的先后，副本编号也按这个先后排
  if (sorts.length === useful.length && sorts.length <= 6) {
    const orders = permutations(sorts.map((_, i) => i))
      .map((order) => ({ order, score: sum(order.map((variant, i) => scores[i][variant])) }))
      .sort((a, b) => b.score - a.score);
    const [best, next] = orders;
    const inOrder = orders.find(({ order }) => order.every((variant, i) => variant === i));
    const steps = useful.every(({ title }, i) => stepIn(title) === i + 1);
    if (steps && inOrder.score >= best.score - 1) {
      sorts.forEach((list, i) => give(list, useful[i], 'steps'));
      return out;
    }
    if (best.score - next.score >= 1.5) {
      sorts.forEach((list, i) => give(list, useful[best.order[i]], 'evidence'));
      return out;
    }
  }
  // 只写了其中几步的远征
  const steps = useful.map(({ title }) => stepIn(title));
  if (
    sorts.length === versions.length &&
    versions.length <= 4 &&
    new Set(steps).size === steps.length
  ) {
    steps.forEach((step, variant) => {
      const row = scores[step - 1];
      if (row && row[variant] >= Math.max(0, ...row) - 1)
        give(sorts[step - 1], useful[variant], 'steps');
    });
    if (out.size) return out;
  }
  const lead = (row, best) => row[best] - Math.max(-9, ...row.filter((_, i) => i !== best));
  sorts.forEach((list, i) => {
    const best = scores[i].indexOf(Math.max(...scores[i]));
    const column = scores.map((row) => row[best]);
    const clear =
      scores[i][best] >= 2 &&
      (useful.length === 1 || lead(scores[i], best) >= 1.5) &&
      (sorts.length === 1 || lead(column, i) >= 1.5);
    if (clear) give(list, useful[best], 'evidence');
  });
  return out;
}

/** 太常见、说明不了是哪个版本的词 */
const DULL = new Set(
  'asteroid cloud small medium large xsmall non interactable indestructible particle environment sphere curved blood raider raiders bloodraider guristas serpentis sansha angel cartel drone rogue pirate station location first second third fourth variant type layout spawn wave group pocket room walkthrough initial defenders structures battleship cruiser frigate gate stargate'.split(
    ' ',
  ),
);
const wordsIn = (text) =>
  fold(text)
    .split(' ')
    .map((word) => word.replace(/s$/, ''))
    .filter((word) => word.length > 3 && !DULL.has(word) && !/\d/.test(word));
const variantWords = ({ title, rooms }) =>
  new Set(
    [
      title,
      ...rooms.flatMap(({ things, groups }) => [
        ...things,
        ...groups.map(({ caption }) => caption),
      ]),
    ].flatMap(wordsIn),
  );

const permutations = (list) =>
  list.length < 2
    ? [list]
    : list.flatMap((value, i) =>
        permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [value, ...rest]),
      );
const STEPS = 'first second third fourth fifth sixth'.split(' ');
/** “Location 2”“Third escalation”是第几步；不是这种写法的返回 undefined */
export function stepIn(title) {
  if (!/\b(?:locations?|parts?|escalations?|stages?|steps?|sites?)\b/i.test(title))
    return undefined;
  const digits = /(\d+)/.exec(title)?.[1];
  const word = STEPS.findIndex((step) => new RegExp(`\\b${step}\\b`, 'i').test(title));
  return digits ? Number(digits) : word < 0 ? undefined : word + 1;
}

/** 一组怪落在哪处刷新区：距离对得上、别的组没有更近的；返回和 groups 一样长的列表 */
export function spotsFor(groups, client) {
  const pairs = [];
  groups.forEach(({ said }, i) => {
    if (!said.away || said.things) return;
    const middle = (said.away[0] + said.away[1]) / 2;
    client.spots.forEach((spot, j) => {
      if (spot.away !== undefined && fits(said.away, spot.away))
        pairs.push([Math.abs(spot.away - middle), i, j]);
    });
  });
  const out = groups.map(() => undefined);
  const options = groups.map((_, i) =>
    pairs.filter(([, group]) => group === i).map(([, , spot]) => spot),
  );
  options.forEach((spots, i) => {
    // 只有一处可选，别的组也不能只选它
    if (
      spots.length === 1 &&
      options.filter((other) => other.length === 1 && other[0] === spots[0]).length === 1
    )
      out[i] = spots[0];
  });
  // 整间就一处刷新区：没写距离的也只能在那里
  if (client.spots.length === 1)
    groups.forEach(({ said }, i) => {
      if (!said.away && !said.things) out[i] = 0;
    });
  return { spots: out, near: options.map(({ length }) => length > 0) };
}

const typesIn = ({ rats }) => new Set(rats.flatMap(({ types = [] }) => types.flat()));
/**
 * 一个怪群编号在一处可信地配上以后，别处出现同一编号的可以直接用。`byGroup`：编号 → [{ dungeon, group }]。
 * 同一编号配出完全不同的怪时互相矛盾：两边都改成未核对，也不往外传。
 */
export function shareGroups(byGroup) {
  const shared = new Map();
  const conflicts = [];
  for (const [key, found] of byGroup) {
    const [first, ...rest] = found.map(({ group }) => typesIn(group));
    if (rest.some((other) => ![...other].some((type) => first.has(type)))) {
      conflicts.push([key, found.map(({ dungeon }) => dungeon)]);
      for (const { group } of found) group.checked = false;
    } else shared.set(key, found[0]);
  }
  return { shared, conflicts };
}
