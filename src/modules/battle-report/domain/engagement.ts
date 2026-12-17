import { battleEnv, type BattleEnv } from './env';
import type { BattleKill } from './types';

/**
 * 遭遇（Engagement）聚类：同星系、时间接近、位置在同一个 grid 附近的击杀。
 * 不跨星门/虫洞，也不把星系内相距很远的地点并在一起。
 *
 * 位置用 ESI 受害者坐标（米）。距离阈值取 1 万 km：同星系 5 分钟内的击杀对里，1 万 km 以内的
 * 绝大多数有共同角色，1 万到 10 万 km 那一段基本是同一时间在不同地点的不相干交火。
 *
 * 聚类之后再按对手拆一次（见 `splitByOpponent`）：同一伙人在几分钟里分别打互不相干的几拨人，
 * 每拨单独成一场；只有双方互有损失的混战、以及混战进行中被卷进来的第三方，才算同一场。
 */

export const NPC_CORPORATION_MAX_ID = 2_000_000;

/**
 * 阵营标识：联盟，没有联盟用军团。NPC 军团（ID < 2000000，民兵除外）返回 undefined：
 * 玩家会用 NPC 军团的小号，同一个 NPC 军团不代表同一方。
 */
export const sideKey = (entity: {
  allianceID?: number;
  corporationID?: number;
}): string | undefined => {
  if (entity.allianceID) return `a:${entity.allianceID}`;
  const corporationID = entity.corporationID;
  if (!corporationID) return undefined;
  if (
    corporationID < NPC_CORPORATION_MAX_ID &&
    !battleEnv.militiaCorporationIDs.has(corporationID)
  ) {
    return undefined;
  }
  return `c:${corporationID}`;
};

export interface KillSides {
  victim?: string;
  attacker(attacker: BattleKill['attackers'][number]): string | undefined;
}

type Hostility = NonNullable<BattleEnv['hostileFactions']>;
const sidesCache = new WeakMap<Hostility, WeakMap<BattleKill, KillSides>>();

/**
 * 一封击杀里，受害者和攻击者各算哪一方。受害者势力和某个攻击者势力互相敌对时，这两方按势力
 * `f:<factionID>` 算；其他人照旧用 sideKey。
 */
export function killSides(kill: BattleKill, env: BattleEnv = battleEnv): KillSides {
  const hostile = env.hostileFactions;
  const victimFaction = kill.victim.factionID;
  if (!hostile || !victimFaction || isNpcKill(kill)) {
    return { victim: sideKey(kill.victim), attacker: sideKey };
  }
  let cache = sidesCache.get(hostile);
  if (!cache) sidesCache.set(hostile, (cache = new WeakMap()));
  let found = cache.get(kill);
  if (!found) {
    const enemies = new Set<number>();
    for (const { factionID } of kill.attackers) {
      if (factionID && hostile(factionID, victimFaction)) enemies.add(factionID);
    }
    found = {
      victim: enemies.size ? `f:${victimFaction}` : sideKey(kill.victim),
      attacker: (attacker) =>
        attacker.factionID && enemies.has(attacker.factionID)
          ? `f:${attacker.factionID}`
          : sideKey(attacker),
    };
    cache.set(kill, found);
  }
  return found;
}

export interface EngagementOptions {
  /** 间隔不超过它就连边（位置也要近） */
  maxGapMs: number;
  /** 间隔在 maxGapMs 与它之间时，还要有共同参战者才连边 */
  softGapMs: number;
  /** 两封击杀的位置距离上限，米 */
  maxDistanceMeters: number;
  /** 少于这个数量的聚类不算遭遇 */
  minKills: number;
  /** 聚类之后按对手再拆一次 */
  splitByOpponent: boolean;
  /** 内部击杀不参与聚类，原样放进 `isolated`；只有聚内部战斗时关掉 */
  separateInternal: boolean;
  /** 单方组并入混战组时，两组时间范围最多相隔多久 */
  brawlAbsorbPadMs: number;
  /** 一起被打掉的联合舰队：主力组至少几封、最长跨度、前后放宽多久 */
  fleetWipeMinKills: number;
  fleetWipeMaxSpanMs: number;
  fleetWipePadMs: number;
  /** 蹲点吸收：两个单方组时间间隔不超过它，且有同一个攻击者、位置相近时合并 */
  campAbsorbGapMs: number;
  /** 蹲点吸收合并后的最长跨度 */
  campAbsorbMaxSpanMs: number;
  /** 虫洞里同时被清的几方：每组至少几封、时间重叠占较短一组跨度的比例 */
  siegeMinKills: number;
  siegeOverlap: number;
  /** 势力敌对关系 */
  env: BattleEnv;
  /** 这个星系是不是可驻地的虫洞（虫洞里同时被清的几方只在这里合并） */
  isResidentialWormhole: (systemID: number) => boolean;
}

export const DEFAULT_ENGAGEMENT_OPTIONS: EngagementOptions = {
  maxGapMs: 5 * 60_000,
  softGapMs: 10 * 60_000,
  maxDistanceMeters: 10_000_000,
  minKills: 2,
  splitByOpponent: true,
  separateInternal: true,
  brawlAbsorbPadMs: 5 * 60_000,
  fleetWipeMinKills: 5,
  fleetWipeMaxSpanMs: 10 * 60_000,
  fleetWipePadMs: 60_000,
  campAbsorbGapMs: 5 * 60_000,
  campAbsorbMaxSpanMs: 3 * 3_600_000,
  siegeMinKills: 5,
  siegeOverlap: 0.5,
  env: battleEnv,
  isResidentialWormhole: (systemID) => battleEnv.isResidentialWormhole(systemID),
};

export interface Engagement {
  /** 第一封击杀的 ID */
  id: number;
  solarSystemID: number;
  startedAt: string;
  endedAt: string;
  /** 按时间从早到晚 */
  kills: BattleKill[];
  /** 其中由蹲点吸收并进来的击杀 */
  campAbsorbedKillIds?: number[];
}

export interface EngagementResult {
  engagements: Engagement[];
  /** 没凑够 minKills 的击杀（孤立击杀），以及全部内部击杀（不参与聚类，合并完战斗后再挂回） */
  isolated: BattleKill[];
}

/** 参与者标识：角色 ID，用来判断两封击杀是不是同一批人 */
const participants = (kill: BattleKill): Set<number> => {
  const ids = new Set<number>();
  if (kill.victim.characterID) {
    ids.add(kill.victim.characterID);
  }
  for (const attacker of kill.attackers) {
    if (attacker.characterID) {
      ids.add(attacker.characterID);
    }
  }
  return ids;
};

const overlaps = (a: Set<number>, b: Set<number>): boolean => {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const id of small) {
    if (large.has(id)) {
      return true;
    }
  }
  return false;
};

const distance = (a: NonNullable<BattleKill['position']>, b: NonNullable<BattleKill['position']>) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * NPC 击杀：攻击者里没有任何带角色 ID 的玩家（不看 zkb）。NPC 军团里有角色的是玩家。
 * NPC 击杀照常进战报和损失统计，但只和 NPC 击杀连成遭遇、战斗。
 */
export const isNpcKill = (kill: BattleKill): boolean =>
  !kill.byStructure && !kill.attackers.some((attacker) => attacker.characterID);

export const isPvpKill = (kill: BattleKill): boolean => !isNpcKill(kill);

/**
 * 内部击杀：受害者和全部玩家攻击者属于同一组织（联盟；受害者没有联盟时看军团，NPC 军团不算）。
 * 不看 zkb.awox：zKill 只要有一个攻击者和受害者同组织就标，混战里的误伤也会带上。
 */
export function isInternalKill(kill: BattleKill): boolean {
  const players = kill.attackers.filter((attacker) => attacker.characterID);
  if (!players.length) return false;
  const { allianceID, corporationID } = kill.victim;
  if (allianceID) return players.every((attacker) => attacker.allianceID === allianceID);
  if (!corporationID || corporationID < NPC_CORPORATION_MAX_ID) return false;
  return players.every((attacker) => attacker.corporationID === corporationID);
}

/** 不在内部战斗里的内部击杀：只计受害方的损失，不参与分方和连接 */
export const isSidelessInternal = (kill: BattleKill): boolean =>
  !kill.internalBattle && isInternalKill(kill);

/** 分方、连接时不看的击杀：带 awox 标记的和内部击杀；内部战斗里的照常看 */
export const isSidelessKill = (kill: BattleKill): boolean =>
  !kill.internalBattle && (!!kill.zkb?.awox || isInternalKill(kill));

/** 去掉内部战斗加上的标记和归属键 */
export function withoutInternalMarks(kill: BattleKill): BattleKill {
  if (!kill.internalBattle && !kill.byStructure) return kill;
  const plain = <T extends { party?: string }>(who: T): T => {
    const copy = { ...who };
    delete copy.party;
    return copy;
  };
  const rest = { ...kill, victim: plain(kill.victim), attackers: kill.attackers.map(plain) };
  delete rest.internalBattle;
  delete rest.perPilot;
  delete rest.byStructure;
  return rest;
}

/** 整场都是 NPC 击杀 */
export const isNpcOnly = (kills: readonly BattleKill[]): boolean =>
  kills.length > 0 && kills.every(isNpcKill);

/** NPC 攻击者：没有角色、联盟，军团也不是玩家军团（玩家建筑属于玩家军团，不算 NPC） */
const isNpcAttacker = (attacker: BattleKill['attackers'][number]): boolean =>
  !attacker.characterID &&
  !attacker.allianceID &&
  !(attacker.corporationID && attacker.corporationID >= NPC_CORPORATION_MAX_ID);

/**
 * 玩家和 NPC 共同击杀算玩家击杀，NPC 攻击者从战报里去掉；原样留在 npcAttackers 里，
 * 保存分享时还给后端。纯 NPC 击杀不动。
 */
export function dropNpcAttackers(kill: BattleKill): BattleKill {
  if (isNpcKill(kill)) return kill;
  const npcAttackers = kill.attackers.filter(isNpcAttacker);
  if (!npcAttackers.length) return kill;
  return {
    ...kill,
    attackers: kill.attackers.filter((attacker) => !isNpcAttacker(attacker)),
    npcAttackers,
  };
}

/** NPC 击杀按受害者阵营拆开；没有阵营的按角色，连角色也没有的各自一组 */
function splitByVictim(list: BattleKill[]): BattleKill[][] {
  const groups = new Map<string, BattleKill[]>();
  for (const kill of list) {
    const { characterID } = kill.victim;
    const key = sideKey(kill.victim) ?? (characterID ? `p:${characterID}` : `k:${kill.killmailID}`);
    groups.set(key, [...(groups.get(key) ?? []), kill]);
  }
  return [...groups.values()];
}

interface GroupInfo {
  kills: BattleKill[];
  start: number;
  end: number;
  attackerSides: Set<string>;
  victimSides: Set<string>;
  attackerChars: Set<number>;
  allChars: Set<number>;
  brawl: boolean;
}

const infoOf = (kills: BattleKill[], env: BattleEnv): GroupInfo => {
  const attackerSides = new Set<string>();
  const victimSides = new Set<string>();
  const attackerChars = new Set<number>();
  const allChars = new Set<number>();
  let start = Infinity;
  let end = -Infinity;
  for (const kill of kills) {
    const at = Date.parse(kill.time);
    start = Math.min(start, at);
    end = Math.max(end, at);
    const sides = killSides(kill, env);
    if (sides.victim) victimSides.add(sides.victim);
    if (kill.victim.characterID) allChars.add(kill.victim.characterID);
    for (const attacker of kill.attackers) {
      const side = sides.attacker(attacker);
      if (side) attackerSides.add(side);
      if (attacker.characterID) {
        attackerChars.add(attacker.characterID);
        allChars.add(attacker.characterID);
      }
    }
  }
  let brawl = false;
  for (const side of attackerSides) {
    if (victimSides.has(side)) {
      brawl = true;
      break;
    }
  }
  return { kills, start, end, attackerSides, victimSides, attackerChars, allChars, brawl };
};

const intersects = <T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean => {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) if (large.has(item)) return true;
  return false;
};

const countShared = <T>(a: ReadonlySet<T>, b: ReadonlySet<T>): number => {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let count = 0;
  for (const item of small) if (large.has(item)) count += 1;
  return count;
};

/** 时间上最接近的一对击杀（两组各取一封）是否在同一处；缺位置的不算 */
function sameSpot(x: GroupInfo, y: GroupInfo, maxDistanceMeters: number): boolean {
  let best = Infinity;
  let near = false;
  for (const a of x.kills) {
    for (const b of y.kills) {
      const gap = Math.abs(Date.parse(a.time) - Date.parse(b.time));
      if (gap > best) continue;
      const here =
        !!a.position && !!b.position && distance(a.position, b.position) <= maxDistanceMeters;
      near = gap < best ? here : near || here;
      best = gap;
    }
  }
  return near;
}

/**
 * 蹲点吸收：同一个人在同一处接连打了几拨互不相干的人，这几个单方组算一场。
 * 只认攻击者角色相同（不看阵营），可以连锁。
 * 每次合并里击杀少的那组（一样多时开始晚的）记进 `absorbed`。
 */
function absorbCamp(
  groups: GroupInfo[],
  options: EngagementOptions,
  absorbed: Set<number>,
): GroupInfo[] {
  const gap = options.campAbsorbGapMs;
  let remaining = groups;
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < remaining.length; i += 1) {
      const x = remaining[i]!;
      for (let j = i + 1; j < remaining.length; j += 1) {
        const y = remaining[j]!;
        if (y.start - x.end > gap || x.start - y.end > gap) continue;
        const span = Math.max(x.end, y.end) - Math.min(x.start, y.start);
        if (span > options.campAbsorbMaxSpanMs) continue;
        if (!intersects(x.attackerChars, y.attackerChars)) continue;
        if (!sameSpot(x, y, options.maxDistanceMeters)) continue;
        remaining = remaining.filter((_, index) => index !== i && index !== j);
        remaining.push(infoOf([...x.kills, ...y.kills], options.env));
        const xIsHost =
          x.kills.length > y.kills.length ||
          (x.kills.length === y.kills.length && x.start <= y.start);
        for (const kill of (xIsHost ? y : x).kills) absorbed.add(kill.killmailID);
        changed = true;
        break outer;
      }
    }
  }
  return remaining;
}

/** 按对手把一个时空聚类拆成几组：每组 = 同一拨人的陆续损失、互有损失的混战，以及混战里被卷进来的第三方 */
function splitCluster(
  list: BattleKill[],
  systemID: number,
  options: EngagementOptions,
  absorbedKillIds: Set<number>,
): BattleKill[][] {
  const count = list.length;
  const parent = list.map((_, index) => index);
  const find = (index: number): number => {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]!]!;
      index = parent[index]!;
    }
    return index;
  };
  const union = (a: number, b: number) => {
    parent[find(a)] = find(b);
  };

  const victimSides = list.map((kill) => killSides(kill, options.env).victim);
  const attackerSideSets = list.map((kill) => {
    const sides = new Set<string>();
    const of = killSides(kill, options.env);
    for (const attacker of kill.attackers) {
      const side = of.attacker(attacker);
      if (side) sides.add(side);
    }
    return sides;
  });

  // 1. 受害者阵营相同
  const firstOfVictim = new Map<string, number>();
  victimSides.forEach((side, index) => {
    if (!side) return;
    const first = firstOfVictim.get(side);
    if (first === undefined) firstOfVictim.set(side, index);
    else union(index, first);
  });

  // 2. 互有损失：一封的受害者阵营出现在另一封的攻击者阵营里
  attackerSideSets.forEach((sides, index) => {
    for (const side of sides) {
      const first = firstOfVictim.get(side);
      if (first !== undefined) union(index, first);
    }
  });

  // 3. 同一角色的船和逃生舱；受害者角色出现在另一封的攻击者里
  const killsOfAttacker = new Map<number, number[]>();
  list.forEach((kill, index) => {
    for (const attacker of kill.attackers) {
      if (!attacker.characterID) continue;
      const kills = killsOfAttacker.get(attacker.characterID) ?? [];
      if (kills[kills.length - 1] !== index) kills.push(index);
      killsOfAttacker.set(attacker.characterID, kills);
    }
  });
  const firstOfVictimChar = new Map<number, number>();
  list.forEach((kill, index) => {
    const character = kill.victim.characterID;
    if (!character) return;
    const first = firstOfVictimChar.get(character);
    if (first === undefined) firstOfVictimChar.set(character, index);
    else union(index, first);
    for (const other of killsOfAttacker.get(character) ?? []) union(index, other);
  });

  const raw = new Map<number, BattleKill[]>();
  for (let index = 0; index < count; index += 1) {
    const root = find(index);
    const group = raw.get(root) ?? [];
    group.push(list[index]!);
    raw.set(root, group);
  }
  let groups = [...raw.values()].map((group) => infoOf(group, options.env));

  // 混战吸收第三方
  const brawls = groups.filter((group) => group.brawl);
  const singles = groups.filter((group) => !group.brawl);
  const pad = options.brawlAbsorbPadMs;
  const absorbed = new Map<GroupInfo, GroupInfo[]>();
  const leftover: GroupInfo[] = [];
  for (const single of singles) {
    let best: GroupInfo | undefined;
    let bestScore = 0;
    for (const brawl of brawls) {
      // 两组的间隔不超过 pad（只放宽一次，不是两边各放宽）
      if (single.end < brawl.start - pad || single.start > brawl.end + pad) continue;
      const sidesMatch =
        intersects(single.attackerSides, brawl.attackerSides) ||
        intersects(single.attackerSides, brawl.victimSides);
      const shared = countShared(single.attackerChars, brawl.allChars);
      if (!sidesMatch && shared === 0) continue;
      const score = shared + (sidesMatch ? 5 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = brawl;
      }
    }
    if (best) absorbed.set(best, [...(absorbed.get(best) ?? []), single]);
    else leftover.push(single);
  }
  groups = brawls.map((brawl) =>
    absorbed.has(brawl)
      ? infoOf(
          [...brawl.kills, ...absorbed.get(brawl)!.flatMap((group) => group.kills)],
          options.env,
        )
      : brawl,
  );

  // 一起被打掉的联合舰队
  const merged = new Set<GroupInfo>();
  const wiped: GroupInfo[] = [];
  const bySize = [...leftover].sort((a, b) => b.kills.length - a.kills.length || a.start - b.start);
  for (const main of bySize) {
    if (merged.has(main)) continue;
    let result = main;
    if (
      main.kills.length >= options.fleetWipeMinKills &&
      main.end - main.start <= options.fleetWipeMaxSpanMs
    ) {
      const taken: GroupInfo[] = [];
      for (const other of bySize) {
        if (other === main || merged.has(other)) continue;
        if (other.kills.length > main.kills.length) continue;
        if (
          other.start < main.start - options.fleetWipePadMs ||
          other.end > main.end + options.fleetWipePadMs
        ) {
          continue;
        }
        if (
          intersects(other.attackerSides, main.attackerSides) ||
          intersects(other.attackerChars, main.attackerChars)
        ) {
          taken.push(other);
        }
      }
      if (taken.length > 0) {
        for (const other of taken) merged.add(other);
        result = infoOf([...main.kills, ...taken.flatMap((group) => group.kills)], options.env);
      }
    }
    wiped.push(result);
  }

  // 蹲点吸收
  let remaining = absorbCamp(wiped, options, absorbedKillIds);

  // 虫洞里同时被清的几方
  if (options.isResidentialWormhole(systemID)) {
    let changed = true;
    while (changed) {
      changed = false;
      outer: for (let i = 0; i < remaining.length; i += 1) {
        const x = remaining[i]!;
        if (x.kills.length < options.siegeMinKills) continue;
        for (let j = i + 1; j < remaining.length; j += 1) {
          const y = remaining[j]!;
          if (y.kills.length < options.siegeMinKills) continue;
          if (!intersects(x.attackerSides, y.attackerSides)) continue;
          const overlap = Math.min(x.end, y.end) - Math.max(x.start, y.start);
          const shorter = Math.min(x.end - x.start, y.end - y.start);
          if (overlap < options.siegeOverlap * shorter) continue;
          remaining = remaining.filter((_, index) => index !== i && index !== j);
          remaining.push(infoOf([...x.kills, ...y.kills], options.env));
          changed = true;
          break outer;
        }
      }
    }
  }

  return [...groups, ...remaining].map((group) =>
    [...group.kills].sort(
      (a, b) => Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID,
    ),
  );
}

/** 按时间和距离连边，返回各连通分量（组内按时间排序） */
function connectedByTime(list: BattleKill[], options: EngagementOptions): BattleKill[][] {
  const sorted = list
    .map((kill) => ({ kill, at: Date.parse(kill.time), who: participants(kill) }))
    .sort((a, b) => a.at - b.at || a.kill.killmailID - b.kill.killmailID);

  const parent = sorted.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) {
      root = parent[root]!;
    }
    while (parent[index] !== root) {
      const next = parent[index]!;
      parent[index] = root;
      index = next;
    }
    return root;
  };

  for (let i = 0; i < sorted.length; i += 1) {
    const a = sorted[i]!;
    for (let j = i + 1; j < sorted.length; j += 1) {
      const b = sorted[j]!;
      const gap = b.at - a.at;
      if (gap > options.softGapMs) {
        break;
      }
      const shared = overlaps(a.who, b.who);
      let near: boolean;
      if (a.kill.position && b.kill.position) {
        near = distance(a.kill.position, b.kill.position) <= options.maxDistanceMeters;
      } else {
        // 缺坐标时没法比位置，只能靠共同参战者
        near = shared;
      }
      const linked = gap <= options.maxGapMs ? near : near && shared;
      if (linked) {
        parent[find(j)] = find(i);
      }
    }
  }

  const groups = new Map<number, BattleKill[]>();
  sorted.forEach((entry, index) => {
    const root = find(index);
    const group = groups.get(root) ?? [];
    group.push(entry.kill);
    groups.set(root, group);
  });
  return [...groups.values()];
}

export function clusterEngagements(
  kills: BattleKill[],
  overrides: Partial<EngagementOptions> = {},
): EngagementResult {
  const options = { ...DEFAULT_ENGAGEMENT_OPTIONS, ...overrides };

  // 玩家击杀和 NPC 击杀分开聚类
  const bySystem = new Map<string, BattleKill[]>();
  const internal: BattleKill[] = [];
  for (const kill of kills) {
    if (options.separateInternal && isInternalKill(kill)) {
      internal.push(withoutInternalMarks(kill));
      continue;
    }
    const key = `${kill.solarSystemID}:${isNpcKill(kill) ? 'npc' : 'player'}`;
    const list = bySystem.get(key) ?? [];
    list.push(kill);
    bySystem.set(key, list);
  }

  const engagements: Engagement[] = [];
  const isolated: BattleKill[] = [];

  for (const list of bySystem.values()) {
    const { solarSystemID } = list[0]!;
    const npc = isNpcKill(list[0]!);
    const groups = connectedByTime(list, options);
    const absorbed = new Set<number>();

    const finalGroups = groups.flatMap((group) =>
      options.splitByOpponent && group.length > 1
        ? npc
          ? splitByVictim(group)
          : splitCluster(group, solarSystemID, options, absorbed)
        : [group],
    );
    // 拆分后的组只用自己的击杀再连一遍：不相干的击杀不能把同一组的时间串起来
    for (const group of finalGroups.flatMap((part) => connectedByTime(part, options))) {
      if (group.length < options.minKills) {
        isolated.push(...group);
        continue;
      }
      const marked = group.filter((kill) => absorbed.has(kill.killmailID));
      engagements.push({
        // 整组都是并进来的（主组被时间距离拆开了）就不算吸收
        ...(marked.length > 0 && marked.length < group.length
          ? { campAbsorbedKillIds: marked.map((kill) => kill.killmailID) }
          : {}),
        id: group[0]!.killmailID,
        solarSystemID,
        startedAt: group[0]!.time,
        endedAt: group[group.length - 1]!.time,
        kills: group,
      });
    }
  }

  engagements.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id);
  isolated.push(...internal);
  return { engagements, isolated };
}

/** 找出包含指定击杀的遭遇 */
export const findEngagement = (
  engagements: Engagement[],
  killmailID: number,
): Engagement | undefined =>
  engagements.find((engagement) => engagement.kills.some((kill) => kill.killmailID === killmailID));
