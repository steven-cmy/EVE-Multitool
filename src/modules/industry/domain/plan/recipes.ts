import type { SdeBlueprint } from '@/core/sde/types';
import { classifyInventionSkills } from '../invention';
import { recipeOf as reactionRecipeOf } from '@/modules/industry/domain/jobs/reaction/recipes';
import { isRelicGroup } from '../jobs/reverse/entry';
import type { InventionSource, Recipe, RecipeBook } from './types';
import type { RigProduct } from '../rigs';

export interface RecipeBookSource {
  blueprints: Iterable<SdeBlueprint>;
  /** 产物 → 分类 / 组（改装件适用性判断用） */
  rigProductOf: (typeID: number) => RigProduct | undefined;
  /** 蓝图（配方）的物品组，反应类型由它推出 */
  groupOf: (blueprintTypeID: number) => number | undefined;
  /** SDE 英文名：区分加密技能与科学技能 */
  englishNameOf: (typeID: number) => string;
}

const skillReqs = (skills: readonly { typeID: number; level: number }[] | undefined) =>
  (skills ?? []).map((skill) => ({ typeID: skill.typeID, level: skill.level }));

/** 蓝图 → 发明来源：T2 蓝图 typeID → 能发明它的 T1 蓝图（取 typeID 最小的）；T3 蓝图 → 成功率最高的古文物，其余的在 relics 里 */
export function inventionSources(
  blueprints: readonly SdeBlueprint[],
  englishNameOf: (typeID: number) => string,
  groupOf: (typeID: number) => number | undefined = () => undefined,
): Map<number, InventionSource> {
  const result = new Map<number, InventionSource>();
  const byID = new Map(blueprints.map((blueprint) => [blueprint.blueprintTypeID, blueprint]));
  const materialsOf = (blueprint: SdeBlueprint | undefined) =>
    (blueprint?.activities.manufacturing?.materials ?? []).map((m) => ({ typeID: m.typeID, quantity: m.quantity }));
  for (const blueprint of blueprints) {
    const invention = blueprint.activities.invention;
    if (!invention?.products?.length) continue;
    const t1Materials = materialsOf(blueprint);
    const skills = classifyInventionSkills((invention.skills ?? []).map((s) => s.typeID), englishNameOf);
    const relic = isRelicGroup(groupOf(blueprint.blueprintTypeID));
    for (const product of invention.products) {
      const existing = result.get(product.typeID);
      if (!relic && existing && existing.t1BlueprintTypeID < blueprint.blueprintTypeID) continue;
      const source: InventionSource = {
        ...(relic ? { relic } : {}),
        t1BlueprintTypeID: blueprint.blueprintTypeID,
        t2BlueprintTypeID: product.typeID,
        baseProbability: product.probability ?? 0,
        baseRuns: product.quantity,
        datacores: (invention.materials ?? []).map((m) => ({ typeID: m.typeID, quantity: m.quantity })),
        inventionSeconds: invention.time ?? 0,
        copySeconds: blueprint.activities.copying?.time ?? 0,
        t1Materials,
        productMaterials: materialsOf(byID.get(product.typeID)),
        skills,
        requiredSkills: skillReqs(invention.skills),
        copyRequiredSkills: skillReqs(blueprint.activities.copying?.skills),
      };
      if (relic) {
        const relics = [...(existing?.relics ?? []), source].sort((a, b) => b.baseProbability - a.baseProbability || a.t1BlueprintTypeID - b.t1BlueprintTypeID);
        result.set(product.typeID, { ...relics[0]!, relics });
      } else result.set(product.typeID, source);
    }
  }
  return result;
}

/**
 * 产物 → 配方（制造和反应）。同一产物有多张蓝图时取 blueprintTypeID 最小的；
 * 制造优先于反应（两者实际不会重叠）。T2 配方带上发明来源。
 * 能发明或拷贝的图纸自己也是一种产物，按蓝图编号放进来：每次得到一张拷贝。
 */
export function buildRecipeBook(source: RecipeBookSource): RecipeBook {
  const table = [...source.blueprints];
  const invented = inventionSources(table, source.englishNameOf, source.groupOf);
  const book: RecipeBook = new Map();

  const put = (recipe: Recipe) => {
    const existing = book.get(recipe.productTypeID);
    if (existing) {
      if (existing.kind === 'manufacturing' && recipe.kind === 'reaction') return;
      if (existing.kind === recipe.kind && existing.blueprintTypeID < recipe.blueprintTypeID) return;
    }
    book.set(recipe.productTypeID, recipe);
  };

  const putCopy = (blueprint: SdeBlueprint) => {
    const { manufacturing, copying } = blueprint.activities;
    const { blueprintTypeID } = blueprint;
    const invention = invented.get(blueprintTypeID);
    if (!manufacturing?.products?.length || (!invention && !copying?.time)) return;
    put({
      kind: 'blueprint',
      blueprintTypeID,
      productTypeID: blueprintTypeID,
      outputQuantity: 1,
      baseTimeSeconds: 0,
      materials: [],
      maxProductionLimit: Math.max(1, blueprint.maxProductionLimit ?? 1),
      ...(invention
        ? { invention }
        : {
            copySeconds: copying!.time,
            copySkills: skillReqs(copying!.skills),
            copyMaterials: (manufacturing.materials ?? []).map((m) => ({ typeID: m.typeID, quantity: m.quantity })),
          }),
    });
  };

  for (const blueprint of table) {
    putCopy(blueprint);
    const manufacturing = blueprint.activities.manufacturing;
    const product = manufacturing?.products?.[0];
    if (manufacturing && product && manufacturing.materials?.length) {
      put({
        kind: 'manufacturing',
        blueprintTypeID: blueprint.blueprintTypeID,
        productTypeID: product.typeID,
        outputQuantity: Math.max(1, product.quantity),
        baseTimeSeconds: manufacturing.time ?? 0,
        materials: manufacturing.materials.map((m) => ({ typeID: m.typeID, quantity: m.quantity })),
        maxProductionLimit: Math.max(1, blueprint.maxProductionLimit ?? 1),
        rigProduct: source.rigProductOf(product.typeID),
        invention: invented.get(blueprint.blueprintTypeID),
        requiredSkills: skillReqs(manufacturing.skills),
        copySeconds: blueprint.activities.copying?.time,
        copySkills: skillReqs(blueprint.activities.copying?.skills),
      });
    }
    const reaction = reactionRecipeOf(blueprint, source.groupOf);
    if (reaction) {
      put({
        kind: 'reaction',
        blueprintTypeID: reaction.blueprintTypeID,
        productTypeID: reaction.productTypeID,
        outputQuantity: Math.max(1, reaction.outputQuantity),
        baseTimeSeconds: reaction.baseTimeSeconds,
        materials: reaction.materials,
        maxProductionLimit: Math.max(1, reaction.maxProductionLimit ?? 1),
        reactionKind: reaction.kind,
        requiredSkills: skillReqs(blueprint.activities.reaction?.skills),
      });
    }
  }
  return book;
}
