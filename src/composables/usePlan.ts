import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import { getReferencePrices, getMarketStatsBatch, type MarketStats } from '@/api/market';
import { getSkillBonus } from '@/api/industry';
import { getSearchRowMap, getTypeDogma, loadFittingIndexRows } from '@/api/sde';
import { loadFacility, type LoadedFacility } from '@/composables/planFacility';
import { loadBlueprintMap } from '@/composables/useBlueprintTable';
import { usePlanOwned } from '@/composables/usePlanOwned';
import { ensureReactionRigDefs } from '@/composables/useReactionRigDefs';
import { useTypeNames } from '@/composables/useTypeNames';
import { useCharacterStore } from '@/stores/CharacterStore';
import { usePlanStore } from '@/stores/PlanStore';
import { useProfileStore } from '@/stores/ProfileStore';
import { useTokenStore } from '@/stores/TokenStore';
import { combineRigs } from '@/tools/industry/rigs';
import {
  ADVANCED_INDUSTRY_SKILL_TYPE_ID,
  INDUSTRY_SKILL_TYPE_ID,
} from '@/tools/industry/constants';
import { buildEnv, type EnvParams, type PlanEnv } from '@/tools/industry/plan/env';
import { defaultCharacter, defaultFacility, defaultPrice } from '@/tools/industry/plan/profiles';
import { buildPriceTable, planUniverse } from '@/tools/industry/plan/pricing';
import {
  ACCOUNTING_SKILL_TYPE_ID,
  BROKER_RELATIONS_SKILL_TYPE_ID,
  compareNode,
  summarizePlan,
  tradeRates,
  type NodeCompare,
} from '@/tools/industry/plan/profit';
import { buildRecipeBook } from '@/tools/industry/plan/recipes';
import { resolvePlan } from '@/tools/industry/plan/resolve';
import { inventionResolvers, optimize, type PricedDecryptor } from '@/tools/industry/plan/optimize';
import { DECRYPTOR_GROUP_ID, parseDecryptor, type Decryptor } from '@/tools/invention/invention';
import { shoppingLines } from '@/tools/industry/plan/shopping';
import type { ResolvedPlan } from '@/tools/industry/plan/resolve';
import type {
  Activity,
  CharacterProfile,
  FacilityProfile,
  PriceProfile,
  RecipeBook,
} from '@/tools/industry/plan/types';
import { PLAN_ACTIVITIES } from '@/tools/industry/plan/state';
import { REACTION_ATTRIBUTE, REACTION_SKILL } from '@/tools/reaction/reaction';
import { INDUSTRY_TIME_ATTRIBUTE_ID, ADVANCED_INDUSTRY_TIME_ATTRIBUTE_ID } from '@/tools/industry/constants';
import { MANUAL_SOURCE_ID, resolveSkillSource } from '@/tools/reprocess/skills';

const clamp5 = (value: number) => Math.min(5, Math.max(0, Math.floor(value)));

/**
 * 角色档案里某技能的等级：预设全 V / 全 0；自定义 / ESI 查技能表。
 * 技能表里没有的：会计 / 经纪关系取档案里手填的等级；其余 ESI 档案按没学（0），手填档案按全 V（与各工具手填口径一致）。
 */
export const profileSkillLevel = (profile: CharacterProfile, skillID: number): number => {
  if (profile.preset === 'all5') return 5;
  if (profile.preset === 'all0') return 0;
  const value = profile.skills[skillID];
  if (typeof value === 'number') return clamp5(value);
  if (skillID === ACCOUNTING_SKILL_TYPE_ID) return clamp5(profile.accounting);
  if (skillID === BROKER_RELATIONS_SKILL_TYPE_ID) return clamp5(profile.brokerRelations);
  return profile.source === 'esi' ? 0 : 5;
};

/**
 * 生产计划页的全部数据：配方簿（SDE）、设施 / 角色 / 价格档案、市场价、计划展开、利润汇总。
 * 计算全在 tools/industry/plan 的纯函数里，这里只做取数和接线。
 */
export function usePlan() {
  const store = usePlanStore();
  const profiles = useProfileStore();
  const tokens = useTokenStore();
  const characters = useCharacterStore();
  const { nameOf, rowOf, ready: namesReady } = useTypeNames();
  const owned = usePlanOwned();

  onMounted(() => void store.load());

  // ---- 配方簿 ----
  const book = shallowRef<RecipeBook>(new Map());
  const bookReady = ref(false);
  const bookError = ref<string>();
  watch(
    namesReady,
    async (ready) => {
      if (!ready || bookReady.value) return;
      try {
        await ensureReactionRigDefs();
        const [table, fitting] = await Promise.all([loadBlueprintMap(), loadFittingIndexRows().catch(() => [])]);
        const fit = new Map(fitting.map((row) => [row[0], row] as const));
        book.value = buildRecipeBook({
          blueprints: table.values(),
          rigProductOf: (id) => {
            const row = fit.get(id);
            // 不在装配索引里的（组件等）只能按组判断改装件适用性
            return row
              ? { categoryID: row[1], groupID: row[2], metaGroupID: row[3] }
              : { categoryID: 0, groupID: rowOf(id)?.[3] ?? 0 };
          },
          groupOf: (id) => rowOf(id)?.[3],
          englishNameOf: (id) => rowOf(id)?.[1] ?? '',
        });
        bookReady.value = true;
      } catch (error) {
        bookError.value = error instanceof Error ? error.message : String(error);
      }
    },
    { immediate: true },
  );

  // ---- 解码器（SDE 解码器组，属性 1112 / 1113 / 1114 / 1124） ----
  const decryptors = shallowRef<Decryptor[]>([]);
  watch(
    namesReady,
    async (ready) => {
      if (!ready || decryptors.value.length) return;
      try {
        const rows = [...(await getSearchRowMap()).values()].filter((row) => row[3] === DECRYPTOR_GROUP_ID);
        const parsed = await Promise.all(
          rows.map(async (row) => {
            const dogma = await getTypeDogma(row[0]).catch(() => undefined);
            return parseDecryptor(row[0], row[1], dogma?.dogmaAttributes ?? []);
          }),
        );
        decryptors.value = parsed.sort((a, b) => a.typeID - b.typeID);
      } catch {
        decryptors.value = [];
      }
    },
    { immediate: true },
  );

  // ---- 档案 ----
  const facilityOf = (activity: Activity): FacilityProfile =>
    profiles.facilities.find((entry) => entry.id === store.state.facilities[activity]) ??
    profiles.facilities.find((entry) => entry.id === 'default-facility') ??
    defaultFacility();

  const esiSkills = computed(() => (tokens.activeId ? characters.data[tokens.activeId]?.skills : undefined));
  watch(
    () => tokens.activeId,
    (id) => {
      if (id) void characters.load(id);
    },
    { immediate: true },
  );
  const skillSource = computed(() =>
    resolveSkillSource({
      activeCharacterId: tokens.activeId ?? undefined,
      chosenId: store.state.characterChosen ? store.state.characterId : undefined,
      profileIds: profiles.characters.map((entry) => entry.id),
      hasEsiSkills: !!esiSkills.value,
    }),
  );
  watch(
    () => [skillSource.value.needsEsiProfile, esiSkills.value] as const,
    async ([needs, skills]) => {
      if (needs && skills && tokens.activeId && tokens.activeCharacter?.name) {
        await profiles.saveFromEsi(tokens.activeId, tokens.activeCharacter.name, skills);
      }
    },
    { immediate: true },
  );
  /** 实际使用的角色档案：未登录也没选过 → 默认档案（全 V，界面标「未登录，按全 V」） */
  const character = computed<CharacterProfile>(
    () =>
      (skillSource.value.id === MANUAL_SOURCE_ID
        ? profiles.characters.find((entry) => entry.id === store.state.characterId)
        : profiles.characters.find((entry) => entry.id === skillSource.value.id)) ??
      profiles.characters.find((entry) => entry.id === 'default-character') ??
      defaultCharacter(),
  );
  const priceProfile = computed<PriceProfile>(
    () => profiles.prices.find((entry) => entry.id === store.state.priceId) ?? profiles.prices[0] ?? defaultPrice(),
  );
  const skillLevel = (skillID: number | undefined) =>
    skillID === undefined ? 0 : profileSkillLevel(character.value, skillID);

  // ---- 设施数据 ----
  const loaded = shallowRef<Partial<Record<Activity, LoadedFacility>>>({});
  watch(
    () => [PLAN_ACTIVITIES.map((activity) => JSON.stringify(facilityOf(activity))), profiles.ready] as const,
    async () => {
      if (!profiles.ready) return;
      const entries = await Promise.all(
        PLAN_ACTIVITIES.map(async (activity) => {
          const data = await loadFacility(facilityOf(activity), activity).catch(() => undefined);
          return [activity, data] as const;
        }),
      );
      loaded.value = Object.fromEntries(entries.filter((entry) => entry[1]));
    },
    { immediate: true },
  );

  // ---- 技能每级加成、调整价 ----
  const perLevel = ref({ industry: -4, advanced: -3, reactions: -4 });
  const adjustedPrices = ref<Map<number, number>>(new Map());
  const referenceError = ref(false);
  onMounted(async () => {
    const [industry, advanced, reactions] = await Promise.all([
      getSkillBonus(INDUSTRY_SKILL_TYPE_ID, INDUSTRY_TIME_ATTRIBUTE_ID).catch(() => -4),
      getSkillBonus(ADVANCED_INDUSTRY_SKILL_TYPE_ID, ADVANCED_INDUSTRY_TIME_ATTRIBUTE_ID).catch(() => -3),
      getSkillBonus(REACTION_SKILL.reactions, REACTION_ATTRIBUTE.skillTimePerLevel).catch(() => 0),
    ]);
    perLevel.value = { industry, advanced, reactions: reactions || -4 };
    try {
      const refs = await getReferencePrices();
      adjustedPrices.value = new Map([...refs.entries()].map(([id, price]) => [id, price.adjustedPrice]));
    } catch {
      referenceError.value = true;
    }
  });

  // ---- 计算环境 ----
  const envParams = computed<EnvParams | undefined>(() => {
    const m = loaded.value.manufacturing;
    const r = loaded.value.reaction;
    const i = loaded.value.invention;
    const c = loaded.value.copying;
    if (!m || !r || !i || !c) return undefined;
    const alpha = character.value.alpha;
    return {
      level: skillLevel,
      adjustedPrices: adjustedPrices.value,
      manufacturing: {
        materialBonus: m.bonuses.material,
        costBonus: m.bonuses.cost,
        timeBonus: m.bonuses.time,
        industryPerLevel: perLevel.value.industry,
        advancedIndustryPerLevel: perLevel.value.advanced,
        rigFactors: (product) =>
          product ? combineRigs(m.manufacturingRigs, product, m.security) : { material: 1, time: 1, cost: 1 },
        costIndex: m.costIndex,
        facilityTax: m.tax,
        alpha,
      },
      reaction: {
        structureTime: r.reactionStructureTime,
        rigs: r.reactionRigs,
        security: r.security,
        costIndex: r.costIndex,
        facilityTax: r.tax,
        skillPercentPerLevel: perLevel.value.reactions,
        blocked: r.security === 'hi',
      },
      invention: { costIndex: i.costIndex, costBonus: i.bonuses.cost, facilityTax: i.tax, alpha, timeBonus: i.bonuses.time },
      copying: {
        costIndex: c.costIndex,
        costBonus: c.bonuses.cost,
        facilityTax: c.tax,
        alpha,
        timeBonus: c.bonuses.time,
        rigTimePercent: 0,
        security: c.security,
      },
    };
  });
  const env = computed<PlanEnv | undefined>(() => (envParams.value ? buildEnv(envParams.value) : undefined));

  // ---- 价格 ----
  const universe = computed(() =>
    bookReady.value
      ? planUniverse(store.state.targets.map((t) => t.typeID), book.value, undefined, decryptors.value.map((d) => d.typeID))
      : [],
  );
  const materialStats = shallowRef<Map<number, MarketStats>>(new Map());
  const productStats = shallowRef<Map<number, MarketStats>>(new Map());
  const priceProgress = ref<{ done: number; total: number }>();
  let priceToken = 0;
  watch(
    () => [universe.value.slice().sort((a, b) => a - b).join(','), JSON.stringify(priceProfile.value)] as const,
    async () => {
      const mine = ++priceToken;
      const ids = universe.value;
      if (ids.length === 0) {
        materialStats.value = new Map();
        productStats.value = new Map();
        priceProgress.value = undefined;
        return;
      }
      const profile = priceProfile.value;
      priceProgress.value = { done: 0, total: ids.length };
      const progress = (done: number, total: number) => {
        if (mine === priceToken) priceProgress.value = { done, total };
      };
      const [materials, products] = await Promise.all([
        getMarketStatsBatch(profile.materials.location, ids, progress).catch(() => new Map<number, MarketStats>()),
        getMarketStatsBatch(profile.products.location, ids).catch(() => new Map<number, MarketStats>()),
      ]);
      if (mine !== priceToken) return;
      materialStats.value = materials;
      productStats.value = products;
      priceProgress.value = undefined;
    },
    { immediate: true },
  );

  const materialPrices = computed(() =>
    buildPriceTable(
      universe.value,
      materialStats.value,
      priceProfile.value.materials,
      priceProfile.value.overrides,
    ),
  );
  const productPrices = computed(() =>
    buildPriceTable(universe.value, productStats.value, priceProfile.value.products, priceProfile.value.overrides),
  );

  const pricedDecryptors = computed<PricedDecryptor[]>(() =>
    decryptors.value.map((decryptor) => ({ decryptor, price: materialPrices.value.get(decryptor.typeID) })),
  );

  // ---- 当前计划：没固定的节点按 auto（有配方就造）；T2 的发明选择按偏好（解码器自动才挑最优） ----
  const resolvers = computed(() =>
    env.value && bookReady.value
      ? inventionResolvers({
          book: book.value,
          env: env.value,
          prices: materialPrices.value,
          invention: store.state.inventions,
          decryptors: pricedDecryptors.value,
          library: owned.libraryOf,
          slotHourValue: store.state.slotHourValue,
          objective: store.state.objective,
        })
      : undefined,
  );
  const plan = computed(() =>
    env.value && bookReady.value && store.ready && resolvers.value
      ? resolvePlan({
          targets: store.state.targets,
          overrides: store.state.overrides,
          book: book.value,
          env: env.value,
          selfSources: store.state.selfSources,
          library: owned.libraryOf,
          stock: owned.stock.value,
          inventionOption: resolvers.value.inventionOption,
          bpcPurchase: resolvers.value.bpcPurchase,
        })
      : undefined,
  );

  const rates = computed(() =>
    tradeRates(
      profileSkillLevel(character.value, ACCOUNTING_SKILL_TYPE_ID),
      profileSkillLevel(character.value, BROKER_RELATIONS_SKILL_TYPE_ID),
      { salesTax: priceProfile.value.products.salesTax, brokerFee: priceProfile.value.products.brokerFee },
    ),
  );
  const brokerApplies = computed(() => priceProfile.value.products.side === 'sell');
  const pricesLoading = computed(() => !!priceProgress.value);

  const summarize = (target: ResolvedPlan) =>
    summarizePlan(target, materialPrices.value, productPrices.value, rates.value, { brokerApplies: brokerApplies.value });
  const summary = computed(() => (plan.value ? summarize(plan.value) : undefined));

  // ---- 最优推荐：价格取完后才算（没有价格就没有比较） ----
  const optimal = computed(() => {
    if (!plan.value || !env.value || !bookReady.value || pricesLoading.value || store.state.targets.length === 0) return undefined;
    return optimize({
      targets: store.state.targets,
      overrides: store.state.overrides,
      book: book.value,
      env: env.value,
      prices: materialPrices.value,
      objective: store.state.objective,
      slotHourValue: store.state.slotHourValue,
      decryptors: pricedDecryptors.value,
      invention: store.state.inventions,
      selfSources: store.state.selfSources,
      library: owned.libraryOf,
      stock: owned.stock.value,
      score: (candidate) => {
        const s = summarize(candidate);
        return { profit: s.profit, seconds: candidate.totalSeconds };
      },
    });
  });
  const optimalSummary = computed(() => (optimal.value ? summarize(optimal.value.plan) : undefined));
  /** 当前计划里的买 / 造与最优不一致的物品（固定的不算：固定就是用户的选择） */
  const disagreements = computed(() => {
    const result = new Set<number>();
    if (!plan.value || !optimal.value) return result;
    for (const [typeID, evaluation] of optimal.value.evaluations) {
      const node = plan.value.nodes.get(typeID);
      if (node?.recipe && node.method !== evaluation.chosen && node.fromStock < node.demand) result.add(typeID);
    }
    return result;
  });
  const shopping = computed(() => (plan.value ? shoppingLines(plan.value, materialPrices.value) : []));

  /** 买造并排对比（一层：造的材料按直接买计价），只算有配方的节点 */
  const compares = computed(() => {
    const result = new Map<number, NodeCompare>();
    if (!plan.value || !env.value || pricesLoading.value) return result;
    for (const node of plan.value.nodes.values()) {
      const quantity = node.demand - node.fromStock;
      if (node.recipe && quantity > 0) {
        result.set(
          node.typeID,
          compareNode(env.value, node.recipe, quantity, materialPrices.value, {
            owned: node.recipe.kind === 'manufacturing' ? owned.libraryOf(node.recipe.blueprintTypeID) : undefined,
            invention: resolvers.value?.inventionOption(node.typeID, quantity),
            purchase: resolvers.value?.bpcPurchase(node.typeID, quantity),
          }),
        );
      }
    }
    return result;
  });

  return {
    store,
    owned,
    profiles,
    nameOf,
    rowOf,
    book,
    bookReady,
    bookError,
    facilityOf,
    loaded,
    character,
    skillSource,
    priceProfile,
    plan,
    env,
    summary,
    optimal,
    optimalSummary,
    disagreements,
    decryptors,
    pricedDecryptors,
    shopping,
    compares,
    materialPrices,
    productPrices,
    rates,
    brokerApplies,
    universe,
    priceProgress,
    pricesLoading,
    referenceError,
  };
}
