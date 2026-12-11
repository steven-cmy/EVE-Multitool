import type { LogEvent } from './types';

/**
 * 升威建筑的伤害上限。数值来自 SDE（不在代码里维护表）：
 * 属性 2034/2035/2036 = 护盾/护甲/结构每秒伤害上限，3354/3355/3356 = 暂停修复所需 DPS。
 * 护盾层的上限在 2022 年起等于护盾血量，实际不起作用。
 *
 * 窗口长度 20 秒是 Steven 给定的（官方 2015 年博客的原型写的是 30 秒，现行数值没有官方文档）。
 */
export const CAP_WINDOW_SECONDS = 20;

export const DOGMA = {
  shieldLimit: 2034,
  armorLimit: 2035,
  structureLimit: 2036,
  shieldPause: 3354,
  armorPause: 3355,
  hullPause: 3356,
} as const;

export interface StructureCaps {
  shieldPerSec?: number;
  armorPerSec?: number;
  structurePerSec?: number;
  armorPauseDps?: number;
  /** 护甲/结构层 20 秒窗口总量（每秒上限乘窗口秒数）。 */
  armorWindow?: number;
  structureWindow?: number;
}

export interface DogmaLike {
  dogmaAttributes: { attributeID: number; value: number }[];
}

/** 从 SDE 的类型属性读出上限；没有这些属性（不是升威建筑）返回 undefined。 */
export function structureCapsFromDogma(dogma: DogmaLike | undefined): StructureCaps | undefined {
  if (!dogma) return undefined;
  const get = (id: number) => dogma.dogmaAttributes.find((a) => a.attributeID === id)?.value;
  const armorPerSec = get(DOGMA.armorLimit);
  const structurePerSec = get(DOGMA.structureLimit);
  if (armorPerSec === undefined && structurePerSec === undefined) return undefined;
  return {
    shieldPerSec: get(DOGMA.shieldLimit),
    armorPerSec,
    structurePerSec,
    armorPauseDps: get(DOGMA.armorPause),
    armorWindow: armorPerSec !== undefined ? armorPerSec * CAP_WINDOW_SECONDS : undefined,
    structureWindow: structurePerSec !== undefined ? structurePerSec * CAP_WINDOW_SECONDS : undefined,
  };
}

/**
 * 有效伤害：显示值是“潜在伤害”，deflected 是被上限削掉的部分（官方 Upwell 2.0 公告）。
 * 没有 deflected 时就是显示值。
 */
export const effectiveDamage = (e: Pick<LogEvent, 'amount' | 'deflected'>): number => Math.max(0, (e.amount ?? 0) - (e.deflected ?? 0));
