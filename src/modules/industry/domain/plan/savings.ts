/**
 * 怎么省：每次只换一处来源（买或自己造、解码器、图纸、精炼），整份计划重算一遍，比现在便宜的才列出来。
 * 几处一起换会互相影响，省下的不能相加：按单独省得多的先换，每加一处都重算，更便宜才留下。
 */
import { COST_KINDS, partsTotal, type CostKind, type CostParts, type PriceSteps } from './breakdown';
import type { Sources } from './process';
import { DEFAULT_INVENTION_PREFS } from './types';

export type SavingChange =
  /** also：下面几层也跟着自己造的 */
  | { kind: 'method'; typeID: number; method: 'buy' | 'build'; also: readonly number[] }
  | { kind: 'decryptor'; typeID: number; decryptor: number | 'none' }
  | { kind: 't1'; typeID: number; t1: 'copy' | 'buy' }
  | { kind: 't2'; typeID: number; t2: 'invent' | 'buy' }
  | { kind: 'copy'; typeID: number; way: 'copy' | 'buyCopy' }
  | { kind: 'refining' };

/** 同一处的几种换法只能选一种 */
export const savingSpot = (change: SavingChange): string =>
  change.kind === 'refining' ? 'refining' : `${change.kind === 'method' || change.kind === 'copy' ? change.kind : 'invention'}:${change.typeID}`;

export function withSavings(sources: Sources, changes: readonly SavingChange[]): Sources {
  const next = { ...sources, overrides: { ...sources.overrides }, inventions: { ...sources.inventions }, blueprints: { ...sources.blueprints } };
  for (const change of changes) {
    switch (change.kind) {
      case 'method':
        if (change.method === 'build') for (const typeID of [change.typeID, ...change.also]) next.overrides[typeID] = 'build';
        else delete next.overrides[change.typeID];
        break;
      case 'refining':
        next.refining = { ...next.refining, enabled: true };
        break;
      case 'copy':
        next.blueprints[change.typeID] = { ...next.blueprints[change.typeID], way: change.way };
        break;
      default: {
        const prefs = next.inventions[change.typeID] ?? DEFAULT_INVENTION_PREFS;
        next.inventions[change.typeID] =
          change.kind === 'decryptor' ? { ...prefs, decryptor: change.decryptor } : change.kind === 't1' ? { ...prefs, t1: change.t1 } : { ...prefs, t2: change.t2 };
      }
    }
  }
  return next;
}

export interface SavingsInput {
  /** 现在的成本各项 */
  now: CostParts;
  changes: readonly SavingChange[];
  /** 换了这几处以后的成本各项；算不出来时为空 */
  evaluate: (changes: readonly SavingChange[]) => CostParts | undefined;
}
export interface Saving {
  change: SavingChange;
  saved: number;
  /** 各项少花多少，负数是多花 */
  less: CostParts;
  /** 主要省在哪一项 */
  kind: CostKind;
}
export interface SavingsResult {
  rows: Saving[];
  /** 一起换：真正留下的几处，和重算后总共省多少 */
  together: { changes: SavingChange[]; saved: number };
}

/** 不到 1 ISK 的是取整误差 */
const LEAST = 1;

/** 每试一次让出一次，给出试了多少次 */
export function* findSavings({ now, changes, evaluate }: SavingsInput): Generator<number, SavingsResult> {
  const total = partsTotal(now);
  const best = new Map<string, Saving>();
  let tried = 0;
  for (const change of changes) {
    const parts = evaluate([change]);
    yield ++tried;
    const saved = parts ? total - partsTotal(parts) : Number.NaN;
    const spot = savingSpot(change);
    if (!parts || !(saved >= LEAST) || saved <= (best.get(spot)?.saved ?? 0)) continue;
    const less = Object.fromEntries(COST_KINDS.map((kind) => [kind, now[kind] - parts[kind]])) as CostParts;
    best.set(spot, { change, saved, less, kind: COST_KINDS.reduce((most, kind) => (less[kind] > less[most] ? kind : most)) });
  }
  const rows = [...best.values()].sort((a, b) => b.saved - a.saved);
  let kept: SavingChange[] = [];
  let lowest = total;
  for (const { change, saved } of rows) {
    if (!kept.length) {
      [kept, lowest] = [[change], total - saved];
      continue;
    }
    const parts = evaluate([...kept, change]);
    yield ++tried;
    const cost = parts ? partsTotal(parts) : Number.NaN;
    if (cost <= lowest - LEAST) [kept, lowest] = [[...kept, change], cost];
  }
  return { rows, together: { changes: kept, saved: total - lowest } };
}

/**
 * 想赚 percent 时，条最多能到哪里。利润率是利润 ÷ 成本，税费和成品运费不随成本变，先留出来：
 * 条正好到这条线时，利润率就是 percent。
 */
export function targetLine({ gross, steps }: Pick<PriceSteps, 'gross' | 'steps'>, percent: number): number {
  const fees = steps.filter((step) => !(COST_KINDS as readonly string[]).includes(step.key)).reduce((sum, step) => sum + step.cost, 0);
  return gross > fees ? fees + (gross - fees) / (1 + percent / 100) : gross;
}
