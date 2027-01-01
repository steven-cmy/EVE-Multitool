import type { Localized } from '@/core/sde/types';
import type { DamageValues } from '@/shared/fit/resist';
import { startsEmpty } from './waves';
import type { Room } from './data';

/** data/spawns.json，由 scripts/dungeon-wiki/build.mjs 从 wiki 页面整理 */
export interface SpawnsFile {
  client: number;
  source: { name: string; url: string; licence: string; licenceUrl: string; fetchedAt: string };
  pages: WikiPage[];
  dungeons: Record<string, { page: number; shared?: 1; groups: GroupRow[]; boxes?: BoxRow[] }>;
  /** 有页面，但同名的有几个版本，不知道写的是哪一个：副本 → 页面 */
  several: Record<string, number>;
  kinds: DropKind[];
}
/** wiki 只写了是哪一类的掉落：死亡空间装备写 `name`（“Pithum A-Type”），势力装备写 `faction` 和尺寸 */
export interface DropKind {
  name?: string;
  faction?: 'dreadGuristas' | 'domination' | 'trueSansha' | 'darkBlood' | 'shadowSerpentis';
  /** 没有时是全部尺寸 */
  size?: 'small' | 'medium' | 'large';
  types: number[];
}
export interface WikiPage {
  title: string;
  url: string;
  revision: number;
  timestamp: string;
}
/** [最少, 最多]；最多是 null 表示没有上限 */
type CountRow = number | [number, number | null];
export type Trigger = string | { said: string };
export interface Drop {
  /** wiki 原文 */
  said: string;
  sure?: boolean;
  /** 任务物品、钥匙 */
  task?: boolean;
  types?: number[];
  kinds?: DropKind[];
}
/** 文件里 `kinds` 是序号 */
type DropRow = Omit<Drop, 'kinds'> & { kinds?: number[] };
interface RatRow {
  /** 几种之一；一个名字有好几种物品时那一种是数组 */
  types?: (number | number[])[];
  count?: CountRow;
  size?: string;
  rank?: string;
  /** 认不出的名字，wiki 原文 */
  name?: string;
  more?: 1;
  friend?: 1;
  trigger?: Trigger;
  drops?: DropRow[];
}
interface GroupRow {
  room?: number;
  place?: string;
  wave?: number;
  until?: number | null;
  group?: number | string;
  away?: [number, number];
  /** 配上的刷怪点，页面不用，原因见 data.ts 的 RoomRow */
  spawn?: number[];
  checked?: false;
  later?: 1;
  auto?: 1;
  maybe?: 1;
  label?: string;
  rats: RatRow[];
  from?: number;
}
interface BoxRow {
  room?: number;
  name: string;
  drops: DropRow[];
}

export const ABILITIES = [
  'scram',
  'disrupt',
  'web',
  'neut',
  'nos',
  'paint',
  'damp',
  'track',
  'guide',
  'ecm',
  'armor',
  'shield',
] as const;
export type AbilityCode = (typeof ABILITIES)[number];
export interface Ability {
  strength?: number[];
  range?: number;
  falloff?: number;
  /** 毫秒 */
  cycle?: number;
  /** 0 到 1；没有写的是一直用 */
  chance?: number;
  /** 你的船能减轻它的抗性属性；没有时减不了 */
  resist?: number;
}
type Four = [em: number, thermal: number, kinetic: number, explosive: number];
/** 一种怪的数值；每一项的意思写在 scripts/dungeonNpcs.mjs */
export interface NpcStats {
  hp: [shield: number, armor: number, hull: number];
  /** 百分比，和 hp 一样的三层 */
  resists: [Four, Four, Four];
  bounty: number;
  security: number;
  signature: number;
  speed: number;
  orbitSpeed: number;
  orbit: number;
  engage: number;
  gun?: { range: [optimal: number, falloff: number]; shot: Four; cycle: number; ramp?: number };
  missile?: { type: number; range: number; shot: Four; cycle: number; speed: number };
  abilities?: Partial<Record<AbilityCode, Ability>>;
}
/** public/sde/dungeon-npcs.json */
export interface NpcsFile {
  npcs: Record<string, NpcStats>;
  names: Record<string, Localized>;
  /** 市场分组 → 掉落的一类里属于它的物品 */
  sections?: [name: Localized, types: number[]][];
}

export type Range = readonly [low: number, high: number];
export const totalHp = ({ hp }: NpcStats) => hp[0] + hp[1] + hp[2];
const sum = (values: readonly number[]) => values.reduce((all, value) => all + value, 0);
/** 每秒伤害，按四种伤害分开 */
export const perSecond = ({ shot, cycle }: { shot: Four; cycle: number }) =>
  shot.map((value) => (value * 1000) / cycle) as Four;
/** 分解炮台越打越疼，是起始到最高的范围 */
export function dps({ gun, missile }: NpcStats): Range {
  const shots = gun ? sum(perSecond(gun)) : 0;
  const rockets = missile ? sum(perSecond(missile)) : 0;
  return [shots + rockets, shots * (gun?.ramp ?? 1) + rockets];
}
/** 炮和导弹里远的那一个；都没有时是 0 */
export const reach = ({ gun, missile }: NpcStats) =>
  Math.max(gun ? gun.range[0] + gun.range[1] : 0, missile?.range ?? 0);

const DAMAGE = ['em', 'thermal', 'kinetic', 'explosive'] as const;
export const byDamage = (values: Readonly<Four>, unit = 1): DamageValues =>
  Object.fromEntries(DAMAGE.map((key, i) => [key, values[i]! / unit])) as unknown as DamageValues;
/** 三层加起来最不耐哪种伤害；差不到百分之一的算一样，四种都一样时没有 */
export function weakest({ hp, resists }: NpcStats): (typeof DAMAGE)[number][] {
  const hold = DAMAGE.map((_, i) =>
    sum(hp.map((points, layer) => points / Math.max(0.001, 1 - resists[layer]![i]! / 100))),
  );
  const least = Math.min(...hold);
  const found = DAMAGE.filter((_, i) => hold[i]! <= least * 1.01);
  return found.length === DAMAGE.length ? [] : found;
}

/** 一种怪。同名的几种物品数值不同时有几个 `forms`，不知道是哪一个 */
export interface Kind {
  id: number;
  forms: { id: number; stats: NpcStats }[];
}
export interface Rat {
  /** 刷其中一种；认不出名字时是空的 */
  kinds: Kind[];
  /** 没有写数量时没有；没有上限时最多是 Infinity */
  count?: Range;
  size?: string;
  rank?: string;
  /** 认不出的名字，wiki 原文 */
  name?: string;
  /** 还有没写出来的种类 */
  more: boolean;
  friend: boolean;
  trigger?: Trigger;
  drops: Drop[];
}
export interface Group {
  id: number;
  /** 从 0 数；对不上是哪一间时没有，这时 `place` 是 wiki 写的名字 */
  room?: number;
  place?: string;
  /** 0 是进场时已经在的；没有写明时没有 */
  wave?: number;
  /** 写的是“第几到第几波”；Infinity 是“以后都是” */
  until?: number;
  /** 后来的增援，不知道第几波 */
  later: boolean;
  /** 进场就开火 */
  auto: boolean;
  /** 不一定刷 */
  maybe: boolean;
  /** wiki 写的离落点多远（米） */
  away?: Range;
  /** 说明里归不进上面几项的，wiki 原文 */
  label?: string;
  checked: boolean;
  /** 图上是哪几座炮台；别的怪不知道刷在哪里，是空的 */
  things: number[];
  /** 客户端摆着的炮台，不是 wiki 写的 */
  sentries: boolean;
  /** wiki 写作初始波，按客户端改成了第 1 波；这一间后面的编号都加了 1 */
  renumbered?: boolean;
  /** 从这个副本搬来的：两边用同一个怪群编号 */
  from?: number;
  rats: Rat[];
}
export interface Box {
  room?: number;
  name: string;
  drops: Drop[];
}
/** 一个副本会刷什么。`known`：有；`several`：有几个版本，不知道 wiki 写的是哪一个；`none`：wiki 没有 */
export interface Plan {
  state: 'known' | 'several' | 'none';
  page?: WikiPage;
  /** 整份都是靠怪群编号从别的副本搬来的 */
  shared: boolean;
  groups: Group[];
  boxes: Box[];
}

const countOf = (count: CountRow | undefined): Range | undefined => {
  if (count === undefined) return undefined;
  return typeof count === 'number' ? [count, count] : [count[0], count[1] ?? Infinity];
};

/** 触发的是第几波，编号加 1：wave:2:kill → wave:3:kill */
const laterTrigger = (trigger: Trigger | undefined) =>
  typeof trigger === 'string' && trigger.startsWith('wave')
    ? trigger.replace(/\d+/, (number) => String(Number(number) + 1))
    : trigger;

export function buildPlan(
  file: SpawnsFile,
  npcs: NpcsFile,
  rooms: readonly Room[],
  dungeonID: number,
): Plan {
  const kindOf = (type: number | number[]): Kind => {
    const ids = [type].flat();
    const forms = new Map<string, Kind['forms'][number]>();
    for (const id of ids) {
      const stats = npcs.npcs[id];
      if (!stats) continue;
      const key = JSON.stringify(stats);
      if (!forms.has(key)) forms.set(key, { id, stats });
    }
    return { id: ids[0]!, forms: [...forms.values()] };
  };
  const dropsOf = (rows: readonly DropRow[] = []) =>
    rows.map(({ kinds, ...drop }): Drop => ({
      ...drop,
      ...(kinds && { kinds: kinds.map((n) => file.kinds[n]!) }),
    }));
  const found = file.dungeons[dungeonID];
  const several = file.several[dungeonID];
  /** 客户端里进场时没有怪、wiki 却写了初始波的各间 */
  const late = new Set(
    rooms
      .filter(startsEmpty)
      .map(({ index }) => index)
      .filter((index) => found?.groups.some(({ room, wave }) => room === index && wave === 0)),
  );
  const groups = (found?.groups ?? []).map((row, id): Group => {
    const room = row.room === undefined ? undefined : rooms[row.room];
    const shift = room && late.has(room.index) ? 1 : 0;
    return {
      id,
      room: room?.index,
      place: row.place,
      wave: row.wave === undefined ? undefined : row.wave + shift,
      until: row.until === null ? Infinity : row.until && row.until + shift,
      ...(shift && row.wave === 0 && { renumbered: true }),
      later: !!row.later,
      auto: !!row.auto,
      maybe: !!row.maybe,
      away: row.away,
      label: row.label,
      checked: row.checked !== false,
      things: [],
      sentries: false,
      from: row.from,
      rats: row.rats.map((rat) => ({
        kinds: (rat.types ?? []).map(kindOf),
        count: countOf(rat.count),
        size: rat.size,
        rank: rat.rank,
        name: rat.name,
        more: !!rat.more,
        friend: !!rat.friend,
        trigger: shift ? laterTrigger(rat.trigger) : rat.trigger,
        drops: dropsOf(rat.drops),
      })),
    };
  });
  for (const { index, items } of rooms) {
    const placed = new Map<number, number[]>();
    for (const { kind, typeID, id } of items) {
      if (kind === 'sentry') placed.set(typeID, [...(placed.get(typeID) ?? []), id]);
    }
    if (!placed.size) continue;
    groups.push({
      id: groups.length,
      room: index,
      later: false,
      auto: false,
      maybe: false,
      checked: true,
      things: [...placed.values()].flat(),
      sentries: true,
      rats: [...placed].map(([typeID, ids]) => ({
        kinds: [kindOf(typeID)],
        count: [ids.length, ids.length],
        size: 'sentry',
        more: false,
        friend: false,
        drops: [],
      })),
    });
  }
  const page = found?.page ?? several;
  return {
    state: found ? 'known' : several === undefined ? 'none' : 'several',
    page: page === undefined ? undefined : file.pages[page],
    shared: !!found?.shared,
    groups,
    boxes: (found?.boxes ?? []).map((box) => ({ ...box, drops: dropsOf(box.drops) })),
  };
}

const forms = (rat: Rat) => rat.kinds.flatMap((kind) => kind.forms.map(({ stats }) => stats));
/** 有没有一种的数值不知道 */
export const isPartial = (rat: Rat) =>
  !rat.count ||
  rat.more ||
  !!rat.name ||
  !rat.kinds.length ||
  rat.kinds.some((k) => !k.forms.length);
const rangeOf = (ranges: readonly Range[]): Range | undefined =>
  ranges.length
    ? [Math.min(...ranges.map(([low]) => low)), Math.max(...ranges.map(([, high]) => high))]
    : undefined;
export interface Figures {
  hp: Range;
  dps: Range;
  reach: Range;
  bounty: Range;
}
/** 一只的数值；几种之一时是最低到最高，一种都不知道时没有 */
export function figures(rat: Rat): Figures | undefined {
  const all = forms(rat);
  const of = (value: (stats: NpcStats) => number) =>
    rangeOf(all.map((stats) => [value(stats), value(stats)]));
  const hp = of(totalHp);
  return hp && { hp, dps: rangeOf(all.map(dps))!, reach: of(reach)!, bounty: of((s) => s.bounty)! };
}

export interface Mark {
  code: AbilityCode;
  /** 几种之一，只有其中几种有 */
  some: boolean;
  abilities: Ability[];
}
/** 有哪些特殊能力，扰频、扰断排在最前 */
export function marksOf(rats: readonly Rat[]): Mark[] {
  return ABILITIES.flatMap((code): Mark[] => {
    const all = rats.flatMap(forms);
    const found = new Map<string, Ability>();
    for (const { abilities } of all) {
      const ability = abilities?.[code];
      if (ability) found.set(JSON.stringify(ability), ability);
    }
    const some = all.some(({ abilities }) => !abilities?.[code]);
    return found.size ? [{ code, some, abilities: [...found.values()] }] : [];
  });
}

/** 打它会刷下一波 */
export const callsWave = ({ trigger }: Rat) =>
  typeof trigger === 'string' && trigger.startsWith('wave');

export interface Totals {
  count: Range;
  hp: Range;
  dps: Range;
  bounty: Range;
  /** 有的怪数量或数值不知道，没有算全 */
  partial: boolean;
}
const times = (a: number, b: number) => (a && b ? a * b : 0);
/** 不一定刷的从 0 算起；友方的不算 */
export function totals(groups: readonly Group[]): Totals {
  const out = { count: [0, 0], hp: [0, 0], dps: [0, 0], bounty: [0, 0], partial: false };
  for (const { maybe, rats } of groups) {
    for (const rat of rats) {
      if (rat.friend) continue;
      if (isPartial(rat)) out.partial = true;
      const [least, most] = rat.count ?? [0, 0];
      const low = maybe ? 0 : least;
      out.count[0]! += low;
      out.count[1]! += most;
      const one = figures(rat);
      if (!one) continue;
      for (const key of ['hp', 'dps', 'bounty'] as const) {
        out[key][0]! += times(low, one[key][0]);
        out[key][1]! += times(most, one[key][1]);
      }
    }
  }
  return out as unknown as Totals;
}

/** 换算成有效血量：各层的血量除以按伤害占比平均的承伤；不给占比就是血量 */
export const effectiveHp = (stats: NpcStats, mix?: Readonly<Four>) =>
  mix
    ? sum(
        stats.hp.map(
          (points, layer) =>
            points /
            Math.max(
              0.001,
              sum(mix.map((part, i) => part * (1 - stats.resists[layer]![i]! / 100))),
            ),
        ),
      )
    : totalHp(stats);

/** 没有写上限的当作这么多只 */
const MANY = 1e6;
/**
 * 每一点血量值多少赏金，最低到最高。几种之一、数量不定时，血量和赏金要取同一种、同样多只，
 * 所以不能拿两头的合计相除。一只都没有赏金时没有
 */
export function worth(groups: readonly Group[], mix?: Readonly<Four>): Range | undefined {
  const terms = groups.flatMap(({ maybe, rats }) =>
    rats.flatMap((rat) => {
      const each = forms(rat).map((stats) => [stats.bounty, effectiveHp(stats, mix)] as const);
      if (rat.friend || !rat.count || !each.length) return [];
      const [least, most] = rat.count;
      return [{ each, counts: [maybe ? 0 : least, Math.min(most, MANY)] }];
    }),
  );
  /** 反复按现在的比值挑：每种怪取让合计最大（或最小）的那一种和只数，比值不变时就是最大（最小） */
  const extreme = (sign: 1 | -1, start: number): number | undefined => {
    let ratio = start;
    for (let i = 0; i < 50; i++) {
      let [isk, hp] = [0, 0];
      for (const { each, counts } of terms) {
        const picks = each.flatMap(([b, h]) => counts.map((n) => [b * n, h * n] as const));
        const gain = ([b, h]: readonly [number, number]) => sign * (b - ratio * h);
        const best = picks.reduce((a, b) => (gain(b) > gain(a) ? b : a));
        isk += best[0];
        hp += best[1];
      }
      if (!hp) return i ? ratio : undefined;
      const next = isk / hp;
      if (Math.abs(next - ratio) <= ratio * 1e-9) return next;
      ratio = next;
    }
    return ratio;
  };
  const high = extreme(1, 0);
  if (!high) return undefined;
  return [extreme(-1, high)!, high];
}

export const GROUPINGS = ['wave', 'room', 'size'] as const;
export type Grouping = (typeof GROUPINGS)[number];
export const SORTS = ['page', 'dps', 'hp', 'bounty'] as const;
export type Sort = (typeof SORTS)[number];

export interface Line {
  key: string;
  rat: Rat;
  groups: Group[];
}
export interface Section {
  key: string;
  /** 按船级分时没有房间 */
  room?: number;
  place?: string;
  size?: string;
  /** 标题按第一群写：同一段里的波次都一样 */
  groups: Group[];
  lines: Line[];
  /** 小计算哪些；按船级分时每一群只剩这一级的怪 */
  counted: Group[];
}

/** 按船级分时从小到大 */
export const SIZES = [
  'sentry',
  'drone',
  'fighter',
  'frigate',
  'destroyer',
  'cruiser',
  'battlecruiser',
  'battleship',
  'industrial',
  'carrier',
  'dreadnought',
  'supercarrier',
  'titan',
] as const;
const sizeRank = (size: string | undefined) => {
  const at = SIZES.indexOf(size as (typeof SIZES)[number]);
  return at < 0 ? SIZES.length : at;
};

/** 同样的怪合成一行，数量相加；没写数量的不合 */
function linesOf(entries: readonly { rat: Rat; group: Group }[], sort: Sort): Line[] {
  const lines = new Map<string, Line>();
  for (const { rat, group } of entries) {
    const { kinds, count, ...rest } = rat;
    const key = JSON.stringify([kinds.map(({ id }) => id), !!count, group.maybe, rest]);
    const line = lines.get(key);
    if (!line) lines.set(key, { key, rat, groups: [group] });
    else {
      if (count) {
        const [low, high] = line.rat.count!;
        line.rat = { ...line.rat, count: [low + count[0], high + count[1]] };
      }
      if (!line.groups.includes(group)) line.groups.push(group);
    }
  }
  const out = [...lines.values()];
  if (sort === 'page') return out;
  const value = ({ rat }: Line) => figures(rat)?.[sort][1] ?? -1;
  return out.sort((a, b) => value(b) - value(a));
}

const waveKey = ({ wave, until, later, sentries }: Group) =>
  sentries ? 'sentries' : `${wave ?? ''}-${until ?? ''}-${later}`;
const FAR = 1e6;
/** 炮台在最前，然后是第 0、1、2……波，没写第几波的在后 */
const waveRank = ({ wave, later, sentries }: Group) =>
  sentries ? -1 : (wave ?? (later ? FAR + 1 : FAR));

export function sections(groups: readonly Group[], by: Grouping, sort: Sort): Section[] {
  if (by === 'size') {
    const found = new Map<string, { rat: Rat; group: Group }[]>();
    for (const group of groups) {
      for (const rat of group.rats) {
        const size = rat.size ?? '';
        found.set(size, [...(found.get(size) ?? []), { rat, group }]);
      }
    }
    return [...found]
      .sort(([a], [b]) => sizeRank(a) - sizeRank(b))
      .map(([size, entries]) => ({
        key: `size ${size}`,
        size,
        groups: [...new Set(entries.map(({ group }) => group))],
        lines: linesOf(entries, sort),
        counted: entries.map(({ rat, group }) => ({ ...group, rats: [rat] })),
      }));
  }
  const found = new Map<string, Group[]>();
  const ordered = [...groups].sort(
    (a, b) =>
      (a.room ?? FAR) - (b.room ?? FAR) ||
      (a.room === undefined ? 0 : waveRank(a) - waveRank(b)) ||
      a.id - b.id,
  );
  for (const group of ordered) {
    const place = `${group.room ?? group.place ?? '?'}`;
    const key = [place, by === 'wave' ? waveKey(group) : ''].join(' ');
    found.set(key, [...(found.get(key) ?? []), group]);
  }
  return [...found].map(([key, mine]) => ({
    key,
    room: mine[0]!.room,
    place: mine[0]!.place,
    groups: mine,
    lines: linesOf(
      mine.flatMap((group) => group.rats.map((rat) => ({ rat, group }))),
      sort,
    ),
    counted: mine,
  }));
}

/** 刷这一波要打谁：同一间里写了触发它的怪 */
export function causes(group: Group, groups: readonly Group[]): { rat: Rat; how: string }[] {
  if (!group.wave) return [];
  return groups
    .filter((other) => other.room === group.room && other.place === group.place)
    .flatMap(({ rats, wave }) =>
      rats.flatMap((rat) => {
        if (typeof rat.trigger !== 'string') return [];
        const [what, ...rest] = rat.trigger.split(':');
        if (what !== 'wave') return [];
        const number = rest.find((part) => /^\d+$/.test(part));
        const target = number ? Number(number) : wave === undefined ? undefined : wave + 1;
        const how = rest.find((part) => !/^\d+$/.test(part)) ?? 'kill';
        return target === group.wave ? [{ rat, how }] : [];
      }),
    );
}

const fold = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '');
/** 图上这个箱子里有什么：wiki 写的名字和它一样，或者这一间就这一个。`mine` 空而 `others` 有，是对不上哪一个 */
export function contentsOf(
  { name, room }: { name: string; room: Room },
  boxes: readonly Box[],
): { mine: Box[]; others: Box[] } {
  const here = boxes.filter((box) => box.room === room.index);
  const named = here.filter((box) => fold(box.name) === fold(name));
  const alone = room.items.filter(({ kind }) => kind === 'box' || kind === 'boss').length === 1;
  const mine = named.length ? named : alone && here.length === 1 ? here : [];
  return { mine, others: here.filter((box) => !mine.includes(box)) };
}
