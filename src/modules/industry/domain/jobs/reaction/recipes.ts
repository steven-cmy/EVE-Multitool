import type { SdeBlueprint } from '@/core/sde/types';
import { reactionKindOfGroup, type ReactionKind, type ReactionRecipe } from './reaction';

/** 把 SDE 蓝图的反应活动转成配方；没有反应活动或没有产物 / 材料返回 undefined */
export function recipeOf(
  blueprint: SdeBlueprint,
  groupOf: (blueprintTypeID: number) => number | undefined,
  kindOverride?: ReactionKind,
): ReactionRecipe | undefined {
  const activity = blueprint.activities.reaction;
  const product = activity?.products?.[0];
  if (!activity || !product || !activity.materials?.length) return undefined;
  return {
    blueprintTypeID: blueprint.blueprintTypeID,
    productTypeID: product.typeID,
    outputQuantity: product.quantity,
    baseTimeSeconds: activity.time ?? 0,
    materials: activity.materials.map((material) => ({ typeID: material.typeID, quantity: material.quantity })),
    kind: kindOverride ?? reactionKindOfGroup(groupOf(blueprint.blueprintTypeID)),
    maxProductionLimit: blueprint.maxProductionLimit,
  };
}

/** 产物 → 配方：同一产物有多个配方时取 blueprintTypeID 最小的（反应配方实际都是一对一） */
export function recipesByProduct(
  table: Iterable<SdeBlueprint>,
  groupOf: (blueprintTypeID: number) => number | undefined,
): Map<number, ReactionRecipe> {
  const result = new Map<number, ReactionRecipe>();
  for (const blueprint of table) {
    const recipe = recipeOf(blueprint, groupOf);
    if (!recipe) continue;
    const existing = result.get(recipe.productTypeID);
    if (!existing || recipe.blueprintTypeID < existing.blueprintTypeID) result.set(recipe.productTypeID, recipe);
  }
  return result;
}
