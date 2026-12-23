import { getBlueprint, getBlueprintByProduct } from '@/core/sde/industry';

/** 同一件东西的三种图标：产物本身、蓝图原版、蓝图拷贝 */
export type Look = 'product' | 'bpo' | 'bpc';

/** 每种图标用哪个物品出图；没有的不列。拷贝和原版是同一个物品 */
export type Looks = Partial<Record<Look, number>>;

/**
 * 查一个物品（产物或蓝图）能换成哪几种图标。只看制造：反应公式和古文物没有拷贝图。
 * `hasCopyIcon` 问图标服务这个蓝图有没有拷贝图。
 */
export async function findLooks(
  typeId: number,
  hasCopyIcon: (blueprintId: number) => Promise<boolean>,
): Promise<Looks> {
  const own = await getBlueprint(typeId).catch(() => undefined);
  const making = own?.activities?.manufacturing;
  const blueprint = making
    ? typeId
    : own
      ? undefined
      : (await getBlueprintByProduct(typeId, 'manufacturing'))[0]?.blueprintTypeID;
  if (!blueprint) return {};
  const product = making ? making.products?.[0]?.typeID : typeId;
  return {
    ...(product && { product }),
    bpo: blueprint,
    ...((await hasCopyIcon(blueprint)) && { bpc: blueprint }),
  };
}
