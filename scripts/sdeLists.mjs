/**
 * 各工具里“挑哪些物品 / 组”的清单（public/sde/lists.json 的计算部分，纯函数，构建脚本与单测共用）。
 *
 * 为什么放在构建时：这些清单要看每个物品的 dogma 属性 / 效果，前端运行时只能一个个下载 typeDogma 记录。
 * 构建脚本本来就流式读完 typeDogma，顺手把“带某个属性的物品”整理成小索引即可。
 *
 * 输出：
 *  - attrs        属性 id → 带有该属性（值不为 0）的已发布物品 typeID。只收录 LIST_ATTRIBUTES 里的属性。
 *  - modifiers    "施加属性:被修改属性" → 带有这种 dogma 效果修改关系的已发布物品 typeID（LIST_MODIFIERS）。
 *  - asteroidKinds 小行星分类下已发布分组 → 'ore' | 'ice' | 'moon'（按分组里物品的市场分组祖先判断）。
 *  - reactionRigs 反应改装件 [typeID, 尺寸(1547), 档次(422), 适用反应类型位掩码, 时间加成%, 材料加成%]。
 *  - compressedOres 压缩矿 / 冰 / 月矿 [typeID, 每份个数, 精炼技能, 材料, 数量, 材料, 数量, …]，数量是一份的产出（产率 100% 时）。
 *  - reactionFormulaKinds 反应配方（蓝图）物品组 → 反应类型：按组名前缀判断（Composite / Polymer / Biochemical / Molecular-Forged Reaction Formulas），
 *    归类与官方 SDE 的 industryTargetFilters 16–18 一致；认不出的组不登记，界面让用户手选。
 */

/**
 * 需要建立“属性 → 物品”索引的属性：
 *  - 采矿舰船的加成（src/modules/mining/domain/catalog.ts 的 SHIP_BONUS_DEFS），以及采矿指挥舰的无人机采矿加成
 *    （3221 Orca / Porpoise、3223 Rorqual；这几艘没有矿机加成属性，但属于采矿船）；
 *  - 采气舰船的加成（src/modules/mining/domain/harvest/catalog.ts 的 SHIP_BONUS_DEFS）；
 *  - 反应改装件的时间 / 材料加成 2713 / 2714。
 */
export const LIST_ATTRIBUTES = [
  1842, 3191, 3181, 3197, 5820, 3177, 5986, 3193, 3230, 3182, 3194, 3240, 3167, 3178, 3221, 3223,
  3237, 3239, 3183, 3226, 3225, 5822, 5952, 2713, 2714,
];

/**
 * 需要建立“效果修改关系 → 物品”索引的 [施加属性, 被修改属性]：
 * 5820（shipBonusOreDestroyer1）只有在效果里修改采矿量 77 时才是采矿产量加成，
 * 在 Perseverance 上它改的是冰矿暴击概率，不能当产量加成。
 */
export const LIST_MODIFIERS = [[5820, 77]];

/** 市场分组：冰矿 Ice Ores / 月矿 Moon Ores（小行星分类下的矿石按它们的子孙分组区分） */
export const ICE_MARKET_GROUP_ID = 1855;
export const MOON_MARKET_GROUP_ID = 2395;
export const ASTEROID_CATEGORY_ID = 25;

/** 反应类型位掩码 */
export const KIND_BIT = { composite: 1, hybrid: 2, biochemical: 4 };
const ALL_KINDS = KIND_BIT.composite | KIND_BIT.hybrid | KIND_BIT.biochemical;

/** 反应改装件效果名里的类型标记：rigReactionHybTimeBonus / CompMatBonus / BioTimeBonus … */
const RIG_EFFECT_KIND = { Hyb: KIND_BIT.hybrid, Comp: KIND_BIT.composite, Bio: KIND_BIT.biochemical };
const RIG_EFFECT_PATTERN = /^rigReaction(Hyb|Comp|Bio)(?:Time|Mat)Bonus$/;

const RIG_TIME_ATTR = 2713;
const RIG_MATERIAL_ATTR = 2714;
const RIG_SIZE_ATTR = 1547;
const TECH_LEVEL_ATTR = 422;
/** 物品对应的精炼技能 */
const REPROCESSING_SKILL_ATTR = 790;
/** 旧的 “Batch Compressed” 已淘汰，材料数量是 100 个的量，不收 */
const COMPRESSED_PATTERN = /^compressed /i;

/** 蓝图分类；反应配方组的名字都以 Reaction Formulas 结尾 */
export const BLUEPRINT_CATEGORY_ID = 9;
const FORMULA_GROUP_PATTERN = /^(Composite|Polymer|Hybrid|Biochemical|Molecular-Forged) .*Reaction Formulas$/i;
const FORMULA_KIND = { composite: 'composite', polymer: 'hybrid', hybrid: 'hybrid', biochemical: 'biochemical', 'molecular-forged': 'biochemical' };

const sortedNumbers = (values) => [...new Set(values)].sort((a, b) => a - b);

/**
 * @param {{ effects: Map<number, { name?: string, modifierInfo?: { modifyingAttributeID?: number, modifiedAttributeID?: number }[] }> }} options
 */
export function createListsCollector({ effects }) {
  /** @type {Map<number, number[]>} */
  const attrs = new Map(LIST_ATTRIBUTES.map((id) => [id, []]));
  /** @type {Map<string, number[]>} */
  const modifiers = new Map(LIST_MODIFIERS.map(([from, to]) => [`${from}:${to}`, []]));
  /** @type {[number, number][]} 小行星分类下的已发布物品 [groupID, marketGroupID] */
  const asteroidTypes = [];
  /** @type {Map<number, { portion: number, skill: number, materials: number[] }>} */
  const compressed = new Map();
  /** @type {number[][]} */
  const reactionRigs = [];
  /** @type {Record<number, string>} */
  const reactionFormulaKinds = {};

  return {
    /** 物品组（groups.jsonl 的一行）：只看蓝图分类里的反应配方组 */
    addGroup(groupID, categoryID, englishName) {
      const match = categoryID === BLUEPRINT_CATEGORY_ID ? FORMULA_GROUP_PATTERN.exec(englishName ?? '') : null;
      if (match) {
        reactionFormulaKinds[groupID] = FORMULA_KIND[match[1].toLowerCase()];
      }
    },

    /** 已发布物品：只记小行星分类的 [groupID, marketGroupID]，其余用不到 */
    addType(typeID, groupID, marketGroupID, categoryID, { name, portionSize } = {}) {
      if (categoryID === ASTEROID_CATEGORY_ID) {
        if (COMPRESSED_PATTERN.test(name ?? '')) {
          compressed.set(typeID, { portion: portionSize > 0 ? portionSize : 1, skill: 0, materials: [] });
        }
        asteroidTypes.push([groupID, typeof marketGroupID === 'number' ? marketGroupID : 0]);
      }
    },

    /** 精炼产出（typeMaterials.jsonl 的一行）；要在 addType 之后 */
    addMaterials(record) {
      const entry = compressed.get(record.typeID);
      if (entry) {
        entry.materials = (record.materials ?? []).flatMap((material) => [material.materialTypeID, material.quantity]);
      }
    },

    /** 已发布物品的 dogma 记录（typeDogma.jsonl 的一行） */
    addDogma(record) {
      const values = new Map((record.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]));
      for (const [attributeID, list] of attrs) {
        const value = values.get(attributeID);
        if (typeof value === 'number' && value !== 0) {
          list.push(record.typeID);
        }
      }

      const ore = compressed.get(record.typeID);
      if (ore) {
        ore.skill = values.get(REPROCESSING_SKILL_ATTR) ?? 0;
      }

      let rigKinds = 0;
      for (const { effectID } of record.dogmaEffects ?? []) {
        const effect = effects.get(effectID);
        if (!effect) {
          continue;
        }
        for (const info of effect.modifierInfo ?? []) {
          modifiers.get(`${info.modifyingAttributeID}:${info.modifiedAttributeID}`)?.push(record.typeID);
        }
        const match = RIG_EFFECT_PATTERN.exec(effect.name ?? '');
        if (match) {
          rigKinds |= RIG_EFFECT_KIND[match[1]];
        }
      }

      const time = values.get(RIG_TIME_ATTR) ?? 0;
      const material = values.get(RIG_MATERIAL_ATTR) ?? 0;
      if (time !== 0 || material !== 0) {
        reactionRigs.push([
          record.typeID,
          values.get(RIG_SIZE_ATTR) ?? 0,
          values.get(TECH_LEVEL_ATTR) ?? 0,
          // 读不出类型标记的按“全部类型”处理，和大型改装件一致
          rigKinds || ALL_KINDS,
          time,
          material,
        ]);
      }
    },

    /**
     * @param {{ marketGroupParent: Map<number, number | undefined> }} context 市场分组 id → 父分组 id
     */
    finish({ marketGroupParent }) {
      const ancestors = (marketGroupID) => {
        const seen = new Set();
        let current = marketGroupID;
        while (current && !seen.has(current)) {
          seen.add(current);
          current = marketGroupParent.get(current);
        }
        return seen;
      };

      /** @type {Map<number, { ice: boolean, moon: boolean }>} */
      const groups = new Map();
      for (const [groupID, marketGroupID] of asteroidTypes) {
        const entry = groups.get(groupID) ?? { ice: false, moon: false };
        const chain = ancestors(marketGroupID);
        entry.ice ||= chain.has(ICE_MARKET_GROUP_ID);
        entry.moon ||= chain.has(MOON_MARKET_GROUP_ID);
        groups.set(groupID, entry);
      }
      const asteroidKinds = Object.fromEntries(
        [...groups]
          .sort((a, b) => a[0] - b[0])
          .map(([groupID, entry]) => [groupID, entry.ice ? 'ice' : entry.moon ? 'moon' : 'ore']),
      );

      return {
        attrs: Object.fromEntries([...attrs].map(([id, list]) => [id, sortedNumbers(list)])),
        modifiers: Object.fromEntries([...modifiers].map(([key, list]) => [key, sortedNumbers(list)])),
        asteroidKinds,
        reactionRigs: reactionRigs.sort((a, b) => a[0] - b[0]),
        reactionFormulaKinds,
        compressedOres: [...compressed]
          .filter(([, entry]) => entry.materials.length > 0)
          .sort((a, b) => a[0] - b[0])
          .map(([typeID, entry]) => [typeID, entry.portion, entry.skill, ...entry.materials]),
      };
    },
  };
}
