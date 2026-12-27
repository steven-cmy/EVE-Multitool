import { BLUEPRINT_COPYABLE, BLUEPRINT_INVENTED, BLUEPRINT_SOLD } from '@/core/sde';

/** 看蓝图的哪一种：原版 bp、拷贝 bpc（和 TypeVariation 的写法一致） */
export type BlueprintKind = 'bp' | 'bpc';

/** 有没有依据确认这种蓝图存在；false 是没查到，不代表不存在 */
export interface BlueprintKinds {
  bp: boolean;
  bpc: boolean;
}

/** 后端数据里的依据：公开合同里有原版、有拷贝，LP 商店能兑换（换到的是拷贝） */
export interface BlueprintSightings {
  original?: boolean;
  copy?: boolean;
  lpStore?: boolean;
}

/** NPC 出售的是原版；能拷贝的原版和发明都会得到拷贝 */
export function blueprintKinds(flags: number, seen: BlueprintSightings = {}): BlueprintKinds {
  const bp = (flags & BLUEPRINT_SOLD) !== 0 || seen.original === true;
  const bpc =
    (flags & BLUEPRINT_INVENTED) !== 0 ||
    (bp && (flags & BLUEPRINT_COPYABLE) !== 0) ||
    seen.copy === true ||
    (seen.lpStore === true && !bp);
  return { bp, bpc };
}

/** 确定只有原版、不能拷贝的（反应公式等），没有切换的必要 */
export const originalOnly = (flags: number, kinds: BlueprintKinds): boolean =>
  kinds.bp && !kinds.bpc && (flags & BLUEPRINT_COPYABLE) === 0;

/** 想看的那种没有依据、另一种有时，显示另一种 */
export const shownKind = (kinds: BlueprintKinds, wanted: BlueprintKind = 'bp'): BlueprintKind => {
  const other = wanted === 'bp' ? 'bpc' : 'bp';
  return !kinds[wanted] && kinds[other] ? other : wanted;
};
