/**
 * 路线分享链接（纯函数）：`/map?r=<版本>.<舰船>.<选项>.<起点><段>.<段>….<校验>`
 *
 * 途经的每个星系、每段的走法和多等的时间都写进去，对方看到的是同一条路线，不会按自己的设置重算。
 * 不含角色、疲劳、建筑、要避开的星系和堵门设置。
 * - 舰船：typeID，36 进制；没选是 0
 * - 选项：路线偏好一个字母，三个技能各一位数字；手填了对齐时间时接 -a<0.01 秒>，常规速度接 -v<m/s>，36 进制
 *   版本 2：过门段里有跳桥，相邻两站之间没有星门的就是。用户同意才写进去；没有跳桥时仍写成版本 1
 *   版本 3：手填了跃迁速度时接 -w<0.01 AU/s>，36 进制；过门段里有跳桥时再接 -b
 * - 段：g 过门、j 跳跃，大写表示终点是自动加的途经点；接着每个星系 3 个字符；多等时接 -<秒>，36 进制
 * - 校验：2 个字符；粘贴时少了一截能看出来，不会当成一条更短的路线
 * 改了格式就加版本号；旧版本要继续能读。
 */
import type { LegKind } from '@/shared/route/legKinds';
import { legKey, type RouteLeg } from '@/shared/route/mixedRoute';
import type { RouteMode } from '@/shared/route/routing';
import type { RouteDraft } from './editRoute';

const VERSION = '1';
const WITH_BRIDGES = '2';
const WITH_WARP = '3';
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** 已知空间从 0 开始，虫洞星系接在后面；3 个字符够到 238327 */
const KNOWN = 30_000_000;
const WORMHOLE = 31_000_000;
const WORMHOLE_FROM = 110_000;
const MODES: Record<string, RouteMode> = { s: 'shortest', h: 'highsec', a: 'avoid' };

export interface SharedRoute {
  draft: RouteDraft;
  /** 自动加的途经点 */
  auto: number[];
  mode: RouteMode;
  ship?: number;
  calibration: number;
  conservation: number;
  freighters: number;
  align?: number;
  speed?: number;
  warp?: number;
  /** 过门段里有跳桥 */
  bridges?: boolean;
}
/** version：由更新的版本生成；broken：不完整或被改过 */
export type SharedFailure = 'version' | 'broken';

const systemCode = (id: number): string => {
  let value = id >= WORMHOLE ? id - WORMHOLE + WORMHOLE_FROM : id - KNOWN;
  let text = '';
  for (let i = 0; i < 3; i++) {
    text = DIGITS[value % 62]! + text;
    value = Math.floor(value / 62);
  }
  return text;
};
const systemFrom = (code: string): number => {
  const value = [...code].reduce((sum, char) => sum * 62 + DIGITS.indexOf(char), 0);
  return value >= WORMHOLE_FROM ? value - WORMHOLE_FROM + WORMHOLE : value + KNOWN;
};

const checkOf = (text: string): string => {
  let sum = 7;
  for (const char of text) sum = (sum * 31 + char.charCodeAt(0)) % 3844;
  return DIGITS[Math.floor(sum / 62)]! + DIGITS[sum % 62]!;
};

export type ShareInput = Omit<SharedRoute, 'draft'> & {
  /** 现在的每一段；有走不通的不能分享 */
  legs: readonly RouteLeg[];
  holds?: RouteDraft['holds'];
};

export function shareText(input: ShareInput): string | undefined {
  const { legs, holds } = input;
  if (!legs.length || legs.some((leg) => leg.failed || leg.systems.length < 2)) return undefined;
  const auto = new Set(input.auto);
  const mode = Object.keys(MODES).find((key) => MODES[key] === input.mode)!;
  const options = [
    mode,
    input.calibration,
    input.conservation,
    input.freighters,
    input.align ? `-a${Math.round(input.align * 100).toString(36)}` : '',
    input.speed ? `-v${Math.round(input.speed).toString(36)}` : '',
    input.warp ? `-w${Math.round(input.warp * 100).toString(36)}` : '',
    input.warp && input.bridges ? '-b' : '',
  ].join('');
  const parts = legs.map((leg, index) => {
    const added = index < legs.length - 1 && auto.has(leg.to);
    const kind = added ? leg.kind[0]!.toUpperCase() : leg.kind[0]!;
    const waits = holds?.get(legKey(leg.from, leg.to)) ?? [];
    const fits = waits.length === (leg.kind === 'jump' ? leg.systems.length - 1 : 1);
    const held = fits && waits.some((wait) => wait * 60 >= 1);
    return [
      kind + leg.systems.slice(1).map(systemCode).join(''),
      ...(held ? waits.map((wait) => Math.round(wait * 60).toString(36)) : []),
    ].join('-');
  });
  const text = [
    input.warp ? WITH_WARP : input.bridges ? WITH_BRIDGES : VERSION,
    (input.ship ?? 0).toString(36),
    options,
    systemCode(legs[0]!.from) + parts.join('.'),
  ].join('.');
  return `${text}.${checkOf(text)}`;
}

export function parseShared(text: string): SharedRoute | SharedFailure {
  const end = text.lastIndexOf('.');
  const [version, ship = '', options = '', first = '', ...rest] = text.slice(0, end).split('.');
  if (/^\d+$/.test(version ?? '') && Number(version) > Number(WITH_WARP)) return 'version';
  if (end < 0 || checkOf(text.slice(0, end)) !== text.slice(end + 1)) return 'broken';
  const option =
    /^([sha])([0-5])([0-5])([0-5])(?:-a([0-9a-z]{1,6}))?(?:-v([0-9a-z]{1,5}))?(?:-w([0-9a-z]{1,4}))?(-b)?$/.exec(
      options,
    );
  if (
    ![VERSION, WITH_BRIDGES, WITH_WARP].includes(version!) ||
    !/^[0-9a-z]{1,7}$/.test(ship) ||
    !option
  )
    return 'broken';
  const start = first.slice(0, 3);
  const parts = [first.slice(3), ...rest].map((part) =>
    /^([gjGJ])((?:[0-9A-Za-z]{3})+)((?:-[0-9a-z]{1,4})*)$/.exec(part),
  );
  if (!/^[0-9A-Za-z]{3}$/.test(start)) return 'broken';
  const stops = [systemFrom(start)];
  const kinds: LegKind[] = [];
  const picks = new Map<string, readonly number[]>();
  const holds = new Map<string, readonly number[]>();
  const auto: number[] = [];
  for (const part of parts) {
    if (!part) return 'broken';
    const kind: LegKind = part[1]!.toLowerCase() === 'g' ? 'gate' : 'jump';
    const systems = part[2]!.match(/.{3}/g)!.map(systemFrom);
    const waits = part[3]
      ? part[3]
          .slice(1)
          .split('-')
          .map((seconds) => parseInt(seconds, 36) / 60)
      : [];
    if (waits.length && waits.length !== (kind === 'jump' ? systems.length : 1)) return 'broken';
    const to = systems[systems.length - 1]!;
    const key = legKey(stops[stops.length - 1]!, to);
    if (systems.length > 1) picks.set(key, systems.slice(0, -1));
    if (waits.length) holds.set(key, waits);
    if (part[1] !== part[1]!.toLowerCase()) auto.push(to);
    stops.push(to);
    kinds.push(kind);
  }
  return {
    draft: { stops, kinds, picks, holds },
    auto,
    mode: MODES[option[1]!]!,
    ship: parseInt(ship, 36) || undefined,
    calibration: Number(option[2]),
    conservation: Number(option[3]),
    freighters: Number(option[4]),
    align: option[5] ? parseInt(option[5], 36) / 100 : undefined,
    speed: option[6] ? parseInt(option[6], 36) : undefined,
    warp: option[7] ? parseInt(option[7], 36) / 100 : undefined,
    bridges: version === WITH_BRIDGES || !!option[8] || undefined,
  };
}

/** 分享的路线里，过门段相邻的两站 */
export const sharedHops = ({ stops, kinds, picks }: RouteDraft): [number, number][] =>
  stops.slice(1).flatMap((to, index) => {
    if (kinds[index] !== 'gate') return [];
    const from = stops[index]!;
    const route = [from, ...(picks.get(legKey(from, to)) ?? []), to];
    return route.slice(1).map((id, at): [number, number] => [route[at]!, id]);
  });

/** 一条路线经过的全部星系 */
export const sharedSystems = ({ stops, picks }: RouteDraft): number[] => [
  stops[0]!,
  ...stops.slice(1).flatMap((to, index) => [...(picks.get(legKey(stops[index]!, to)) ?? []), to]),
];

/**
 * 途中有对方要避开的星系时，把它们改成途经点：途经点不受避开影响，导入后仍是同一条路线。
 */
export function keepThrough(draft: RouteDraft, avoided: ReadonlySet<number>): RouteDraft {
  const stops = [draft.stops[0]!];
  const kinds: LegKind[] = [];
  const picks = new Map<string, readonly number[]>();
  const holds = new Map<string, readonly number[]>();
  draft.stops.slice(1).forEach((to, index) => {
    const from = draft.stops[index]!;
    const kind = draft.kinds[index]!;
    const waits = draft.holds?.get(legKey(from, to));
    let route = [from];
    let used = 0;
    const between = draft.picks.get(legKey(from, to)) ?? [];
    [...between, to].forEach((id, at) => {
      route.push(id);
      if (at < between.length && !avoided.has(id)) return;
      const key = legKey(route[0]!, id);
      if (route.length > 2) picks.set(key, route.slice(1, -1));
      const hops = kind === 'jump' ? route.length - 1 : used ? 0 : 1;
      const part = waits?.slice(used, used + hops) ?? [];
      if (part.some((wait) => wait > 0)) holds.set(key, part);
      used += hops;
      stops.push(id);
      kinds.push(kind);
      route = [id];
    });
  });
  return { stops, kinds, picks, holds };
}
