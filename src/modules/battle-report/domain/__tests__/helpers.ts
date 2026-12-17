import type { BattleEnv } from '../env';
import type { Node } from '../battle';
import { makeNode } from '../battle';
import type { Engagement } from '../engagement';
import type { BattleKill } from '../types';

/** 规则测试用的小工具：造击杀、造节点 */

export const T0 = Date.UTC(2026, 11, 1, 18, 0, 0);
let nextId = 1_000_000;

export interface Who {
  a?: number;
  c?: number;
  ch?: number;
  ship?: number;
}

export const SECOND = 1000;
export const MINUTE = 60_000;

export const at = (minutes: number): string => new Date(T0 + minutes * MINUTE).toISOString();

export const kill = (
  minutes: number,
  victim: Who,
  attackers: Who[],
  extra: Partial<BattleKill> = {},
): BattleKill => ({
  killmailID: nextId++,
  hash: 'h',
  time: at(minutes),
  solarSystemID: 30_000_001,
  position: { x: 0, y: 0, z: 0 },
  zkb: { totalValue: 1, points: 1, npc: false, solo: false, awox: false, labels: [] },
  victim: {
    allianceID: victim.a,
    corporationID: victim.c,
    characterID: victim.ch,
    shipTypeID: victim.ship ?? 587,
    damageTaken: 1,
  },
  attackers: attackers.map((who, index) => ({
    allianceID: who.a,
    corporationID: who.c,
    characterID: who.ch,
    shipTypeID: who.ship ?? 588,
    damageDone: 1,
    finalBlow: index === 0,
  })),
  iskValue: 0,
  ...extra,
});

/** 一个联盟里的 n 个攻击者，角色 ID 从 base 起 */
export const crew = (alliance: number, base: number, count: number): Who[] =>
  Array.from({ length: count }, (_, index) => ({ a: alliance, ch: base + index }));

export const engagementOf = (kills: BattleKill[]): Engagement => {
  const sorted = [...kills].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  return {
    id: sorted[0]!.killmailID,
    solarSystemID: sorted[0]!.solarSystemID,
    startedAt: sorted[0]!.time,
    endedAt: sorted[sorted.length - 1]!.time,
    kills: sorted,
  };
};

/** 全部虫洞星系都当可驻地，建筑船型是 35832 和 16 */
export const wormholeEnv: BattleEnv = {
  isResidentialWormhole: (id) => id >= 31_000_000 && id <= 31_999_999,
  structureTypeIDs: new Set([35_832, 16]),
};

export const plainEnv: BattleEnv = {
  isResidentialWormhole: () => false,
  structureTypeIDs: new Set(),
};

export interface FakeNodeInput {
  id?: number;
  system?: number;
  /** 开始、结束时间（分钟，相对 T0） */
  start?: number;
  end?: number;
  /** 参战角色：从 base 起 count 个，或直接给 ID */
  who?: number[];
  parties?: Record<number, number>;
  kills?: number;
  attackers?: number[];
  attackerSides?: string[];
  victimSides?: string[];
  brawl?: boolean;
  center?: [number, number, number];
}

const partiesFrom = (input: FakeNodeInput) =>
  new Map(Object.entries(input.parties ?? { 1: 1 }).map(([k, v]) => [Number(k), v]));

/** 直接指定判断要用的各项，不经过击杀 */
export const fakeNode = (input: FakeNodeInput = {}): Node => {
  const id = input.id ?? nextId++;
  const start = T0 + (input.start ?? 0) * MINUTE;
  const end = T0 + (input.end ?? input.start ?? 0) * MINUTE;
  const who = new Set(input.who ?? []);
  const kills = input.kills ?? 5;
  return {
    engagement: {
      id,
      solarSystemID: input.system ?? 30_000_001,
      startedAt: new Date(start).toISOString(),
      endedAt: new Date(end).toISOString(),
      kills: [],
    },
    start,
    end,
    who,
    parties: partiesFrom(input),
    localParties: partiesFrom(input),
    fightKills: [],
    kills,
    attackers: new Set(input.attackers ?? [...who]),
    attackerSides: new Set(input.attackerSides ?? []),
    victimSides: new Set(input.victimSides ?? []),
    brawl: input.brawl ?? true,
    center: input.center,
    structures: [],
    single: false,
  };
};

export const range = (from: number, count: number): number[] =>
  Array.from({ length: count }, (_, index) => from + index);

export { makeNode };
