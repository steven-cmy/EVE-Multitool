import type { Fit, Violation } from '@eveshipfit/dogma-engine';
import { BLOCKING_RULES } from './placement';
import { firstEmptyIndex, type FitItem, type RackKind } from './model';

/**
 * “填满空槽”要守的限制：放置时就会拦住的船体限制和数量上限，加上炮台 / 发射器挂点。
 * CPU、能量栅格、改装值超出不算。
 */
const limitsFill = ({ rule }: Violation): boolean =>
  BLOCKING_RULES.has(rule.type) ||
  (rule.type === 'slots' && (rule.slot === 'turret' || rule.slot === 'launcher'));

export interface FillPlan {
  /** 计算时的装配；装配变了就作废 */
  base: Fit;
  fit: Fit;
  added: number;
}

/** 从第一个空槽起逐个复制 source，碰到新的限制就停。装备分组不跟着复制。 */
export async function planFill(
  base: Fit,
  kind: RackKind,
  source: FitItem,
  total: number,
  validate: (candidate: Fit) => Promise<Violation[]>,
): Promise<FillPlan> {
  const known = new Set((await validate(base)).map((entry) => JSON.stringify(entry)));
  let fit = base;
  let added = 0;
  for (
    let index = firstEmptyIndex(fit, kind, total);
    index >= 0;
    index = firstEmptyIndex(fit, kind, total)
  ) {
    const copy = { ...source, slot: { type: kind, index } } as FitItem;
    delete (copy as { weaponGroup?: number }).weaponGroup;
    const candidate = { ...fit, items: [...fit.items, copy] };
    const violations = await validate(candidate);
    if (violations.some((entry) => limitsFill(entry) && !known.has(JSON.stringify(entry)))) {
      break;
    }
    fit = candidate;
    added += 1;
  }
  return { base, fit, added };
}
