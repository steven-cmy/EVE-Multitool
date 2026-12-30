import type { FitStats, Neut, Threatened } from '@/modules/fitting';
import type { Room } from './data';
import { type Ability, type AbilityCode, type Group, isPartial, type NpcStats } from './spawns';
import type { Place, Stack } from './stacks';

/**
 * 一套装配扛不扛得住几波怪。算的是上限：都在射程内、全部打中、一只没打掉，
 * 不算命中、走位、速度和信号半径。装配自己的数值由装配引擎算好送进来。
 */

export type Four = readonly [em: number, thermal: number, kinetic: number, explosive: number];
export const DAMAGE = ['em', 'thermal', 'kinetic', 'explosive'] as const;
export const LAYERS = ['shield', 'armor', 'hull'] as const;
export type Layer = (typeof LAYERS)[number];
type Three = [shield: number, armor: number, hull: number];

const NONE: Four = [0, 0, 0, 0];
const sum = (values: readonly number[]) => values.reduce((all, value) => all + value, 0);
const add = (a: Four, b: Four, times = 1) =>
  a.map((value, i) => value + b[i]! * times) as unknown as Four;
const best = <T>(list: readonly T[], value: (one: T) => number): T | undefined =>
  list.reduce<T | undefined>(
    (most, one) => (most === undefined || value(one) > value(most) ? one : most),
    undefined,
  );

// ---------- 场上有什么 ----------

/** 同一个地方的几只同样的怪；`forms` 是随机出的几种，每一项都按最高的那种算 */
interface Shooter {
  group: Group;
  forms: NpcStats[];
  count: number;
  /** 离落点多远（米）；不知道时没有 */
  away?: number;
}

function shootersOf(groups: readonly Group[], rooms: readonly Room[]): Shooter[] {
  return groups.flatMap((group) => {
    const room = group.room === undefined ? undefined : rooms[group.room];
    const spot = room?.spawns.find(({ id }) => group.things.includes(id));
    return group.rats.flatMap((rat): Shooter[] => {
      const forms = rat.kinds.flatMap((kind) => kind.forms.map(({ stats }) => stats));
      if (rat.friend || !forms.length) return [];
      if (group.sentries && room) {
        // 炮台各在各的位置
        return room.items
          .filter(({ kind, typeID }) => kind === 'sentry' && typeID === rat.kinds[0]?.id)
          .map(({ away }) => ({ group, forms, count: 1, away }));
      }
      const [low, high] = rat.count ?? [0, 0];
      const count = high === Infinity ? low : high;
      return count ? [{ group, forms, count, away: spot?.away ?? group.away?.[0] }] : [];
    });
  });
}

/** 分解炮台按升到最高算 */
const dpsOf = ({ gun, missile }: NpcStats): Four =>
  add(
    add(NONE, gun?.shot ?? NONE, gun ? ((gun.ramp ?? 1) * 1000) / gun.cycle : 0),
    missile?.shot ?? NONE,
    missile ? 1000 / missile.cycle : 0,
  );

export interface Batch {
  /** 第几秒到；不知道刷在多远时没有 */
  time?: number;
  damage: Four;
}
export interface Foes {
  dps: Four;
  /** 炮的第一轮：都够得到，和只算在落点就够得到的 */
  guns: { close: Four; landing: Four };
  /** 在落点挨的第一轮导弹，先到的在前 */
  missiles: Batch[];
  neuts: Neut[];
  ewar: Ewar[];
  /** 有的怪距离未知，落点那几个数按够得到算 */
  farUnknown: boolean;
  /** 有的怪数量或数值不知道，没有算进去 */
  partial: boolean;
}
/** 一种电子战：每个施放者一条 */
export interface Ewar {
  code: AbilityCode;
  sources: (Ability & { count: number })[];
}
const EWAR = ['scram', 'disrupt', 'web', 'paint', 'damp', 'track', 'guide', 'ecm'] as const;
const NEUTS = ['neut', 'nos'] as const;
const strongest = ({ strength = [] }: Ability) => Math.max(0, ...strength.map(Math.abs));

export function foesOf(groups: readonly Group[], rooms: readonly Room[]): Foes {
  const shooters = shootersOf(groups, rooms);
  const foes: Foes = {
    dps: NONE,
    guns: { close: NONE, landing: NONE },
    missiles: [],
    neuts: [],
    ewar: [],
    farUnknown: false,
    partial: groups.some(({ rats }) =>
      rats.some((rat) => !rat.friend && (isPartial(rat) || rat.count?.[1] === Infinity)),
    ),
  };
  const batches = new Map<string, Batch>();
  const ewar = new Map<AbilityCode, Ewar['sources']>();
  for (const { group, forms, count, away } of shooters) {
    foes.dps = add(foes.dps, dpsOf(best(forms, (one) => sum(dpsOf(one)))!), count);

    const guns = forms.flatMap(({ gun }) => gun ?? []);
    const shot = ({ shot: damage }: { shot: Four }) => sum(damage);
    const gun = best(guns, shot);
    if (gun) foes.guns.close = add(foes.guns.close, gun.shot, count);
    const near = best(
      guns.filter(({ range }) => away === undefined || range[0] + range[1] >= away),
      shot,
    );
    if (near) foes.guns.landing = add(foes.guns.landing, near.shot, count);

    const missile = best(
      forms.flatMap((one) => one.missile ?? []).filter(({ range }) => range >= (away ?? 0)),
      shot,
    );
    if (missile) {
      const time =
        away === undefined || !missile.speed
          ? undefined
          : Math.round((away / missile.speed) * 10) / 10;
      const key = [group.id, missile.type, time].join(' ');
      batches.set(key, {
        time,
        damage: add(batches.get(key)?.damage ?? NONE, missile.shot, count),
      });
    }
    if (away === undefined && (guns.length || forms.some((one) => one.missile)))
      foes.farUnknown = true;

    for (const code of NEUTS) {
      const drain = best(
        forms.flatMap(({ abilities }) => abilities?.[code] ?? []).filter(({ cycle }) => cycle),
        (one) => (strongest(one) * (one.chance ?? 1)) / one.cycle!,
      );
      const amount = drain && strongest(drain) * (drain.chance ?? 1);
      if (amount) foes.neuts.push({ amount, cycle: drain.cycle!, count });
    }
    for (const code of EWAR) {
      const ability = best(
        forms.flatMap(({ abilities }) => abilities?.[code] ?? []),
        strongest,
      );
      if (ability) ewar.set(code, [...(ewar.get(code) ?? []), { ...ability, count }]);
    }
  }
  foes.missiles = [...batches.values()].sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
  foes.ewar = EWAR.flatMap((code) => {
    const sources = ewar.get(code);
    return sources ? [{ code, sources }] : [];
  });
  return foes;
}

export const sharesOf = (damage: Four): Four | undefined => {
  const total = sum(damage);
  return total > 0 ? (damage.map((value) => value / total) as unknown as Four) : undefined;
};

// ---------- 扛不扛得住 ----------

interface LayerState {
  hp: number;
  /** 每种伤害能打进来多少 */
  resonance: Four;
  /** 每秒主动维修 */
  repair: number;
  /** 护盾自然回充的峰值 */
  passive: number;
}
type Ship = Record<Layer, LayerState>;

function shipOf(
  stats: FitStats,
  { repairs, resonance }: Pick<FitStats, 'repairs' | 'resonance'> = stats,
): Ship {
  const layer = (name: Layer, hp: number): LayerState => ({
    hp,
    resonance: DAMAGE.map((key) => resonance[name][key]) as unknown as Four,
    repair: repairs[name].hp,
    passive: name === 'shield' ? repairs.passiveShield.hp : 0,
  });
  return {
    shield: layer('shield', stats.shieldHp),
    armor: layer('armor', stats.armorHp),
    hull: layer('hull', stats.hullHp),
  };
}
const through = (damage: Four, resonance: Four) => sum(damage.map((one, i) => one * resonance[i]!));
/** 自然回充在剩 `left`（0 到 1）时是峰值的几倍；四分之一时最快 */
const regen = (left: number) => 4 * (Math.sqrt(left) - left);

const STEPS = 400;
/** 多少秒会爆；有一层扛得住时是 Infinity */
function lasts(ship: Ship, dps: Four): number {
  let time = 0;
  for (const name of LAYERS) {
    const { hp, resonance, repair, passive } = ship[name];
    const net = through(dps, resonance) - repair;
    if (net <= passive) return Infinity;
    for (let i = 0; i < STEPS; i++) time += hp / STEPS / (net - passive * regen((i + 0.5) / STEPS));
  }
  return time;
}
/** 挨打 `seconds` 秒以后三层还剩多少血 */
function after(ship: Ship, dps: Four, seconds: number): Three {
  const left = LAYERS.map((name) => ship[name].hp) as Three;
  const step = seconds / STEPS;
  for (let i = 0; i < STEPS && seconds > 0; i++) {
    let rest = step;
    for (const [n, name] of LAYERS.entries()) {
      const { hp, resonance, repair, passive } = ship[name];
      if (left[n]! <= 0) continue;
      const net = through(dps, resonance) - repair - passive * regen(left[n]! / hp);
      const next = left[n]! - net * rest;
      left[n] = Math.min(hp, Math.max(0, next));
      if (next > 0) break;
      // 这一层打穿了，剩下的时间打下一层
      rest = -next / net;
    }
  }
  return left;
}

export interface Hit {
  /** 三层各剩几成（0 到 1） */
  left: Three;
  /** 打穿了哪几层 */
  pierced: Layer[];
  dead: boolean;
}
/** 一轮齐射从护盾扣起，打穿后剩下的按下一层的抗性继续扣；不计维修 */
export function hit(ship: Ship, volley: Four, from: Three = fullOf(ship)): Hit {
  let share = 1;
  const left = LAYERS.map((name, i) => {
    const damage = through(volley, ship[name].resonance) * share;
    if (damage < from[i]! || !damage) {
      share = 0;
      return from[i]! - damage;
    }
    share *= 1 - from[i]! / damage;
    return 0;
  });
  return {
    left: left.map((hp, i) => hp / ship[LAYERS[i]!].hp) as Three,
    pierced: LAYERS.filter((_, i) => left[i]! <= 0 && from[i]! > 0),
    dead: left[2]! <= 0,
  };
}
const fullOf = (ship: Ship) => LAYERS.map((name) => ship[name].hp) as Three;

export interface Defence {
  layer: Layer;
  /** 抗性前每秒修多少，护盾含自然回充的峰值 */
  raw: number;
  /** 按这几波的伤害占比折算以后 */
  effective: number;
  /** 比挨的伤害多几成；扛不住时是负数 */
  margin: number;
  /** 多少秒会爆；扛得住时是 Infinity */
  lasts: number;
}
function defenceOf(ship: Ship, dps: Four, shares: Four): Defence {
  const layers = LAYERS.map((layer) => {
    const { repair, passive, resonance } = ship[layer];
    const raw = repair + passive;
    return { layer, raw, effective: raw / through(shares, resonance) };
  });
  const main = best(layers, ({ effective }) => effective)!;
  const total = sum(dps);
  return {
    ...main,
    margin: total ? main.effective / total - 1 : Infinity,
    lasts: total ? lasts(ship, dps) : Infinity,
  };
}

/** 一层的有效血量是另一层的这么多倍时，才认得出靠哪一层扛 */
const CLEAR = 1.5;
/** 靠哪一层扛：主动维修最多的那层；没有主动维修时看血量，差不多的分不清 */
function tankOf(ship: Ship, shares: Four): Layer | undefined {
  const active = best(LAYERS, (n) => ship[n].repair / through(shares, ship[n].resonance))!;
  if (ship[active].repair > 0) return active;
  const [shield, armor] = (['shield', 'armor'] as const).map(
    (n) => ship[n].hp / through(shares, ship[n].resonance),
  ) as [number, number];
  if (shield >= armor * CLEAR) return 'shield';
  return armor >= shield * CLEAR ? 'armor' : undefined;
}
/** 占到这么多才算正好被打 */
const AIMED = 0.25;
function weakSpot(resonance: Four, shares: Four): (typeof DAMAGE)[number][] {
  const most = Math.max(...resonance);
  if (most - Math.min(...resonance) < 0.005) return [];
  return DAMAGE.filter((_, i) => resonance[i]! > most - 0.005 && shares[i]! >= AIMED);
}

// ---------- 网子和电子战 ----------

/** 同类效果第 n 个打几折 */
const penalty = (n: number) => Math.exp(-((n / 2.67) ** 2));
const resisted = ({ resist }: Ability, { resistances }: Threatened) =>
  resist === undefined ? 1 : (resistances[resist] ?? 1);
const spread = (sources: Ewar['sources']) =>
  sources.flatMap(({ count, ...one }) => Array.from({ length: Math.min(count, 100) }, () => one));

/** 全部命中后属性变成原来的几倍；第 `at` 项强度，同类递减 */
function factor(sources: Ewar['sources'], at: number, threat: Threatened): number {
  return spread(sources)
    .map((one) => ((one.strength?.[at] ?? 0) / 100) * resisted(one, threat))
    .sort((a, b) => Math.abs(b) - Math.abs(a))
    .reduce((all, change, n) => all * (1 + change * penalty(n)), 1);
}
const SENSORS = ['gravimetric', 'ladar', 'magnetometric', 'radar'] as const;

export type Change = 'speed' | 'signature' | 'lockRange' | 'scanResolution';
export type WeaponChange =
  | 'tracking'
  | 'optimal'
  | 'falloff'
  | 'explosionVelocity'
  | 'explosionRadius'
  | 'missileVelocity'
  | 'flightTime';
export interface Effect {
  code: AbilityCode;
  /** 几率不到 1 时的最高一个；数字都按全部命中算 */
  chance?: number;
  /** 船的属性从多少变成多少 */
  ship?: { what: Change; from: number; to: number }[];
  /** 武器的属性变成几倍 */
  weapon?: { what: WeaponChange; factor: number }[];
  /** 扰频、扰断：合起来还能不能跳 */
  stuck?: boolean;
  /** 装着的微曲会被关 */
  microwarp?: boolean;
  /** 至少被一个干扰到的几率 */
  jammed?: number;
}
export interface Weapons {
  turrets: boolean;
  launchers: boolean;
  microwarp: boolean;
}
const TRACK = ['tracking', 'optimal', 'falloff'] as const;
const GUIDE = ['explosionVelocity', 'explosionRadius', 'missileVelocity', 'flightTime'] as const;

/** 你的船会变成什么样；影响不到这艘船的不写 */
export function effectsOn(
  ewar: readonly Ewar[],
  stats: FitStats,
  threat: Threatened,
  weapons: Weapons,
): Effect[] {
  if (stats.restrictions?.ewarImmune) return [];
  const hold = sum(
    ewar
      .filter(({ code }) => code === 'scram' || code === 'disrupt')
      .flatMap(({ sources }) => sources.map((one) => strongest(one) * one.count)),
  );
  const stuck = threat.warpStatus + hold > 0;
  return ewar.flatMap(({ code, sources }): Effect[] => {
    const odds = Math.max(...sources.map(({ chance }) => chance ?? 1));
    const base = { code, chance: odds < 1 ? odds : undefined };
    const ship = (list: [Change, number, number][]): Effect[] => [
      {
        ...base,
        ship: list.map(([what, from, at]) => ({
          what,
          from,
          to: from * factor(sources, at, threat),
        })),
      },
    ];
    const weapon = (list: readonly WeaponChange[]): Effect[] => {
      const changed = list
        .map((what, at) => ({ what, factor: factor(sources, at, threat) }))
        .filter((one) => one.factor !== 1);
      return changed.length ? [{ ...base, weapon: changed }] : [];
    };
    switch (code) {
      case 'scram':
        return [{ ...base, stuck, microwarp: weapons.microwarp }];
      case 'disrupt':
        return [{ ...base, stuck }];
      case 'web':
        return ship([['speed', stats.maxSpeed, 0]]);
      case 'paint':
        return ship([['signature', stats.signatureRadius, 0]]);
      case 'damp':
        return ship([
          ['lockRange', stats.maxTargetRange, 0],
          ['scanResolution', stats.scanResolution, 1],
        ]);
      case 'track':
        return weapons.turrets ? weapon(TRACK) : [];
      case 'guide':
        return weapons.launchers ? weapon(GUIDE) : [];
      case 'ecm': {
        const at = SENSORS.indexOf(stats.sensorType);
        const miss = spread(sources).reduce(
          (all, one) =>
            all *
            (1 -
              Math.min(
                1,
                ((one.strength?.[at] ?? 0) * resisted(one, threat)) / stats.scanStrength,
              )),
          1,
        );
        return [{ ...base, jammed: 1 - miss }];
      }
      default:
        return [];
    }
  });
}

// ---------- 一行结果 ----------

/** 余量不到这么多写黄 */
export const THIN = 0.2;
export type Verdict = 'hold' | 'thin' | 'fail';
/** 为什么不是绿的 */
export type Reason = 'dps' | 'volley' | 'margin' | 'pierce' | 'missile' | 'capacitor';
export interface Report {
  verdict: Verdict;
  reasons: Reason[];
  foes: Foes;
  shares?: Four;
  ehp: number;
  defence: Defence;
  tank?: Layer;
  /** 正好打在主力一层最弱的抗性上 */
  aimed: (typeof DAMAGE)[number][];
  /** 新刷的这一波的炮；贴脸的用来下结论 */
  guns: { close?: Hit; landing?: Hit };
  missiles: (Batch & { hit: Hit; pierces: boolean })[];
  /** 叠加时先到的几波打了几秒以后才刷最后一波 */
  waited: boolean;
  capacitor: { stable: boolean; percent: number; seconds: number };
  /** 没电以后的防御；电容稳定时没有 */
  powerless?: Defence;
  effects: Effect[];
}

export interface Stage {
  /** 全部在场的 */
  all: Foes;
  /** 叠加时先到的几波；一起出现时没有 */
  before?: Foes;
  /** 最后刷出来的；一起出现时和 all 一样 */
  last: Foes;
}
/** 一套叠加在场上是什么样。没写第几波的不知道先后，按一起出现算 */
export function stageOf({ slots }: Place, stack: Stack, rooms: readonly Room[]): Stage {
  const mine = slots.filter(({ key }) => stack.includes(key));
  const foes = (list: typeof mine) =>
    foesOf(
      list.flatMap(({ groups }) => groups),
      rooms,
    );
  const all = foes(mine);
  const waves = mine.filter(({ key }) => key !== 'sentries');
  if (waves.length < 2 || waves.some(({ key }) => key === 'unknown')) return { all, last: all };
  const last = waves[waves.length - 1]!;
  return { all, before: foes(mine.filter((slot) => slot !== last)), last: foes([last]) };
}

export function report(
  { all, before, last }: Stage,
  { stats, threat }: { stats: FitStats; threat: Threatened },
  weapons: Weapons,
  /** 叠加时隔几秒刷下一波 */
  delay: number,
): Report {
  const ship = shipOf(stats);
  const shares = sharesOf(all.dps);
  const even: Four = [0.25, 0.25, 0.25, 0.25];
  const defence = defenceOf(ship, all.dps, shares ?? even);
  const tank = tankOf(ship, shares ?? even);
  const from = before ? after(ship, before.dps, delay) : fullOf(ship);
  const volley = (damage: Four) => (sum(damage) ? hit(ship, damage, from) : undefined);
  const pierces = ({ pierced, dead }: Hit) => dead || (!!tank && pierced.includes(tank));
  const guns = { close: volley(last.guns.close), landing: volley(last.guns.landing) };
  const missiles = last.missiles.map((batch) => {
    const result = hit(ship, batch.damage, from);
    return { ...batch, hit: result, pierces: pierces(result) };
  });
  const { depletesIn, stable } = stats.capacitor;
  const powerless =
    threat.powerless && defenceOf(shipOf(stats, threat.powerless), all.dps, shares ?? even);

  const fails: Reason[] = [];
  if (defence.lasts < Infinity) fails.push('dps');
  if (guns.close?.dead || from[2] <= 0) fails.push('volley');
  const warns: Reason[] = [];
  if (defence.margin >= 0 && defence.margin < THIN) warns.push('margin');
  if (guns.close && !guns.close.dead && pierces(guns.close)) warns.push('pierce');
  if (missiles.some((one) => one.pierces)) warns.push('missile');
  if (powerless && powerless.lasts < Infinity && defence.lasts === Infinity)
    warns.push('capacitor');
  return {
    verdict: fails.length ? 'fail' : warns.length ? 'thin' : 'hold',
    reasons: [...fails, ...warns],
    foes: all,
    shares,
    ehp: sum(LAYERS.map((n) => ship[n].hp / through(shares ?? even, ship[n].resonance))),
    defence,
    tank,
    aimed: shares ? weakSpot(ship[tank ?? defence.layer].resonance, shares) : [],
    guns,
    missiles,
    waited: !!before,
    capacitor: { stable: depletesIn < 0, percent: stable, seconds: depletesIn },
    powerless,
    effects: effectsOn(all.ewar, stats, threat, weapons),
  };
}
