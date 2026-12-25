import { computed, nextTick, onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { backendState } from '@/core/backend';
import { contractKey, getContractPrices, type ContractPrice, type ContractPriceRequest } from '@/core/backend/contracts';
import { getReferencePrices } from '@/core/capabilities/prices';
import { getSkillBonus } from '@/core/industry';
import { getSearchRowMap, getTypeDogma, loadFittingIndexRows } from '@/core/sde';
import { loadFacility, type LoadedFacility } from '@/modules/industry/store/planFacility';
import { loadBlueprintMap } from '@/modules/industry/store/useBlueprintTable';
import { usePlanCrew } from '@/modules/industry/store/usePlanCrew';
import { ISOTOPES, systemOfLocation, usePlanFreight } from '@/modules/industry/store/usePlanFreight';
import { usePlanRefining } from '@/modules/industry/store/usePlanRefining';
import { usePlanOwned } from '@/modules/industry/store/usePlanOwned';
import { ensureReactionRigDefs } from '@/modules/industry/store/useReactionRigDefs';
import { useTypeNames } from '@/shared/type/useTypeNames';
import { useCharacterStore } from '@/modules/character';
import { usePlanStore } from '@/modules/industry/store/PlanStore';
import { useProfileStore } from '@/modules/industry/store/ProfileStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import { combineRigs } from '@/modules/industry/domain/rigs';
import {
  ADVANCED_INDUSTRY_SKILL_TYPE_ID,
  INDUSTRY_SKILL_TYPE_ID,
} from '@/modules/industry/domain/constants';
import { blueprintChoice, pricedInvention, type BlueprintPrices } from '@/modules/industry/domain/plan/blueprints';
import { assignJobs, type AssignResult, type CrewMember } from '@/modules/industry/domain/plan/assign';
import { projectRounds, surplusOf } from '@/modules/industry/domain/plan/carry';
import { buildEnv, type EnvParams, type PlanEnv } from '@/modules/industry/domain/plan/env';
import { mergeStock } from '@/modules/industry/domain/plan/library';
import { findDuplicates, inProgressOutputs, occupied } from '@/modules/industry/domain/plan/running';
import { SLOT_POOLS, slotCounts, type SlotPool } from '@/modules/industry/domain/plan/slots';
import { defaultCharacter, defaultFacility } from '@/modules/industry/domain/plan/profiles';
import { planUniverse } from '@/modules/industry/domain/plan/pricing';
import {
  compareNode,
  saleFees,
  summarizePlan,
  type NodeCompare,
} from '@/modules/industry/domain/plan/profit';
import { buildRecipeBook } from '@/modules/industry/domain/plan/recipes';
import { calcBuild, resolvePlan } from '@/modules/industry/domain/plan/resolve';
import { inventionResolvers, optimize, type OptimizeResult, type PricedDecryptor } from '@/modules/industry/domain/plan/optimize';
import { DECRYPTOR_GROUP_ID, parseDecryptor, type Decryptor } from '@/modules/industry/domain/jobs/invention/invention';
import { usePriceStore } from '@/modules/industry/store/PriceStore';
import { DEFAULT_CHARACTER_ID, useSkillChoiceStore } from '@/modules/industry/store/SkillChoiceStore';
import { useTradeFees } from '@/modules/industry/store/useTradeFees';
import { useIndustryPrices } from '@/modules/industry/store/useIndustryPrices';
import { costBreakdown, priceSteps, partsTotal, type CostParts } from '@/modules/industry/domain/plan/breakdown';
import { freightByItem, freightRates, legBetween, planFreight, planetaryWindow, planTransport, type FreightInput, type FreightSites, type PlanFreight } from '@/modules/industry/domain/plan/freight';
import { chooseRefined, isRefined as isRefinedIn, refinedPrices, refinedShare, type RefiningMix } from '@/modules/industry/domain/plan/refining';
import { listTypeIdsByGroup } from '@/core/sde';
import { cheapestPlanetary, planetaryBelow, planetaryChoice, planetaryKey, planetaryNodes, planetaryScope, PLANETARY_WAYS, withTaxes, type PlanetaryChoice } from '@/modules/industry/domain/plan/planetary';
import { REPROCESSING_EFFICIENCY_SKILL_ID, REPROCESSING_SKILL_ID } from '@/shared/refining/yield';
import { rawMaterials } from '@/shared/planetary/graph';
import { usePlanPlanetary } from '@/modules/industry/store/usePlanPlanetary';
import { DEFAULT_INVENTION_PREFS, type BlueprintPrefs, type InventionPrefs, type Objective, type SupplyTool } from '@/modules/industry/domain/plan/types';
import { newSelfSource, pricedSources } from '@/modules/industry/domain/plan/supply';
import { planCosts } from '@/modules/industry/domain/plan/costs';
import { skillGaps as skillGapsOf } from '@/modules/industry/domain/plan/skillGaps';
import { targetTimings } from '@/modules/industry/domain/plan/deadline';
import { slotUses } from '@/modules/industry/domain/plan/conflicts';
import { buildGantt } from '@/modules/industry/domain/plan/gantt';
import { useSiteStore } from '@/modules/industry/store/SiteStore';
import { DEFAULT_TAX_PERCENT, engineeringKind, isPlayerSite, reactionKind } from '@/modules/industry/domain/site';
import { ledgerOf, usable } from '@/modules/industry/domain/plan/run';
import { capitalOf, type CapitalResult } from '@/modules/industry/domain/plan/capital';
import { iskPerHour, isTimedObjective, needsSalePrice, shortfall, type SearchInput, type Trial } from '@/modules/industry/domain/plan/capitalSearch';
import { chooseProcess, markCheapest, withDecisions, processesOf, processScope, processStatus, withBuilt, withMinedGas, withMinedOres, type Process, type ProcessChoice } from '@/modules/industry/domain/plan/process';
import { useSettled } from '@/shared/settled/useSettled';
import { findSavings, withSavings, type SavingChange, type SavingsInput } from '@/modules/industry/domain/plan/savings';
import { useCapitalSearch, useSearch } from '@/modules/industry/store/useCapitalSearch';
import { buildSteps, openLinks, pileLedger, remainingTargets, startRun, stockCargo, withArrivals, withoutGoalCopies } from '@/modules/industry/domain/plan/runSteps';
import { pileUse, stockWithPile, withPileFreight } from '@/modules/industry/domain/plan/stockpile';
import { SCALE_FACTORS, enoughFactor, scaleRow } from '@/modules/industry/domain/plan/scale';
import { useStockpileStore } from '@/modules/industry/store/StockpileStore';
import { doingJobs } from '@/modules/industry/domain/plan/runMatch';
import { bomOf } from '@/modules/industry/domain/plan/bom';
import { blueprintIcons } from '@/modules/industry/domain/plan/blueprintIcons';
import { shoppingLines, type ShoppingLine } from '@/modules/industry/domain/plan/shopping';
import type { PlanNode, ResolvedPlan } from '@/modules/industry/domain/plan/resolve';
import type {
  Activity,
  CharacterProfile,
  FacilityProfile,
  PriceProfile,
  RecipeBook,
} from '@/modules/industry/domain/plan/types';
import { PLAN_ACTIVITIES, SITE_FACILITY_ID, type PlanState } from '@/modules/industry/domain/plan/state';
import { REACTION_ATTRIBUTE, REACTION_SKILL } from '@/modules/industry/domain/jobs/reaction/reaction';
import { INDUSTRY_TIME_ATTRIBUTE_ID, ADVANCED_INDUSTRY_TIME_ATTRIBUTE_ID } from '@/modules/industry/domain/constants';
import { profileSkillLevel } from '@/modules/industry/domain/plan/skills';
import { MANUAL_SOURCE_ID, resolveSkillSource } from '@/shared/skillLevels';

export { profileSkillLevel };

/**
 * 生产计划页的全部数据：配方簿（SDE）、设施 / 角色 / 价格档案、市场价、计划展开、利润汇总。
 * 计算全在 tools/industry/plan 的纯函数里，这里只做取数和接线。
 */
/** 气云：不精炼，直接当反应的材料 */
const GAS_CLOUD_GROUP_ID = 711;

export function usePlan() {
  const store = usePlanStore();
  const profiles = useProfileStore();
  const tokens = useTokenStore();
  const characters = useCharacterStore();
  const { nameOf, rowOf, ready: namesReady } = useTypeNames();
  const owned = usePlanOwned();
  const { industry: sharedSkills } = useSkillChoiceStore();

  const stockpile = useStockpileStore();
  onMounted(() => {
    void store.load();
    void stockpile.load();
  });

  // ---- 执行中：下面全部计算只算剩下还没开始的部分 ----
  const run = computed(() => store.state.run);
  /** 现在的时间，执行中每半分钟走一次 */
  const now = ref(Date.now());
  let ticking: ReturnType<typeof setInterval> | undefined;
  watch(
    () => !!run.value && !run.value.finishedAt,
    (active) => {
      clearInterval(ticking);
      now.value = Date.now();
      if (active) ticking = setInterval(() => (now.value = Date.now()), 30_000);
    },
    { immediate: true },
  );
  onScopeDispose(() => clearInterval(ticking));
  const ledger = computed(() => (run.value ? ledgerOf(run.value) : undefined));
  /** 成品是图纸拷贝（只发明或只拷贝，不制造） */
  const isCopy = (typeID: number) => baseBook.value.get(typeID)?.kind === 'blueprint';
  /** 手上和快到手的全部东西；要拿去卖的图纸拷贝不算在内 */
  const onHand = computed(() => (ledger.value ? withoutGoalCopies(usable(ledger.value), store.state.targets, ledger.value, isCopy) : undefined));
  const goals = computed(() => (ledger.value ? remainingTargets(store.state.targets, ledger.value) : store.state.targets));

  // ---- 配方簿 ----
  const industryBook = shallowRef<RecipeBook>(new Map());
  const bookReady = ref(false);
  const bookError = ref<string>();
  watch(
    namesReady,
    async (ready) => {
      if (!ready || bookReady.value) return;
      try {
        await Promise.all([ensureReactionRigDefs(), planetary.load()]);
        const [table, fitting] = await Promise.all([loadBlueprintMap(), loadFittingIndexRows().catch(() => [])]);
        const fit = new Map(fitting.map((row) => [row[0], row] as const));
        industryBook.value = buildRecipeBook({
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

  /** 加上行星开发的配方，还没有算海关税 */
  const baseBook = computed<RecipeBook>(() => new Map([...planetary.recipes.value, ...industryBook.value]));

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
  const sites = useSiteStore();
  const siteFacility = (activity: Activity): FacilityProfile => {
    const site = sites.siteOf(activity === 'reaction' ? 'reaction' : 'engineering');
    const manual = sites.manualOf(site);
    return {
      id: SITE_FACILITY_ID,
      name: site.name ?? '',
      structure: activity === 'reaction' ? (reactionKind(site.typeId) ?? 'athanor') : engineeringKind(site.typeId),
      systemID: site.systemId,
      rigs: isPlayerSite(site) ? [...(manual.rigs ?? [])] : [],
      taxByActivity: { [activity]: (manual.taxPercent ?? DEFAULT_TAX_PERCENT) / 100 },
    };
  };
  const facilityOf = (activity: Activity): FacilityProfile =>
    (store.state.facilities[activity] === SITE_FACILITY_ID ? siteFacility(activity) : undefined) ??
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
  /** 参与计划的第一个角色档案（多角色时作为基准：税费技能与基准耗时） */
  const firstMember = computed(() =>
    store.state.crew.memberIds.map((id) => profiles.characters.find((entry) => entry.id === id)).find((entry) => !!entry),
  );
  /** 实际使用的角色档案：多角色时取第一个参与的角色；选「手动输入」或未登录时，等级和工业页手填的一样，没填的按 V */
  const character = computed<CharacterProfile>(() => {
    if (firstMember.value) return firstMember.value;
    const { id } = skillSource.value;
    const wanted = id === MANUAL_SOURCE_ID ? store.state.characterId : id;
    const found =
      profiles.characters.find((entry) => entry.id === wanted) ??
      profiles.characters.find((entry) => entry.id === DEFAULT_CHARACTER_ID) ??
      defaultCharacter();
    const alpha = found.alpha || sharedSkills.alpha;
    if (found.id !== DEFAULT_CHARACTER_ID || sharedSkills.profileId !== MANUAL_SOURCE_ID) return { ...found, alpha };
    return { ...found, alpha, preset: 'custom', base: 5, skills: { ...sharedSkills.manualLevels }, accounting: 5, brokerRelations: 5 };
  });
  const priceProfile = computed<PriceProfile>(() => usePriceStore().profile);
  const skillLevel = (skillID: number | undefined) =>
    skillID === undefined ? 0 : profileSkillLevel(character.value, skillID);

  const planetary = usePlanPlanetary({ level: (skillID) => profileSkillLevel(character.value, skillID), days: computed(() => store.state.planetaryDays) });
  /** 有没有选在行星上生产的 */
  const usesPlanets = computed(() => {
    const made = [...store.state.targets.map((target) => target.typeID), ...Object.keys(store.state.overrides).map(Number).filter((typeID) => store.state.overrides[typeID] === 'build')];
    return made.some((typeID) => planetary.graph.value?.byOutput.has(typeID));
  });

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
  /** 设施 / 价格数据对所有角色共用，只有技能与 Alpha 因角色而异 */
  const paramsFor = (level: (skillID: number | undefined) => number, alpha: boolean): EnvParams | undefined => {
    const m = loaded.value.manufacturing;
    const r = loaded.value.reaction;
    const i = loaded.value.invention;
    const c = loaded.value.copying;
    if (!m || !r || !i || !c) return undefined;
    return {
      maxJobSeconds: store.state.crew.maxJobHours * 3600,
      level,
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
  };
  const envParams = computed<EnvParams | undefined>(() => paramsFor(skillLevel, character.value.alpha));
  const env = computed<PlanEnv | undefined>(() => (envParams.value ? buildEnv(envParams.value) : undefined));

  // ---- 多角色：每个角色自己的技能 → 自己的环境与槽位 ----
  const crew = usePlanCrew(character);
  const members = computed<CrewMember[]>(() =>
    crew.memberProfiles.value.flatMap((profile) => {
      const level = (skillID: number | undefined) => (skillID === undefined ? 0 : profileSkillLevel(profile, skillID));
      const params = paramsFor(level, profile.alpha);
      if (!params) return [];
      return [
        {
          id: profile.id,
          name: profile.name,
          level: (skillID: number) => level(skillID),
          env: buildEnv(params),
          slots: slotCounts((skillID) => level(skillID), crew.slotIds.value),
          running: crew.runningOf(profile),
        },
      ];
    }).map((member, index) => ({
      ...member,
      // 手动标成进行中的任务也占着槽位
      running: [...member.running, ...(run.value ? doingJobs(run.value, now.value, (id) => id === member.id || (index === 0 && !crew.memberProfiles.value.some((profile) => profile.id === id))) : [])],
    })),
  );
  /** 各槽位池里所有参与角色的空闲槽位（总槽位 − 在跑任务） */
  const freeSlots = computed(() => {
    const free: Record<SlotPool, number> = { manufacturing: 0, science: 0, reaction: 0 };
    for (const member of members.value) {
      const busy = occupied(member.running);
      for (const pool of SLOT_POOLS) free[pool] += Math.max(0, member.slots[pool] - busy[pool]);
    }
    return free;
  });

  // ---- 囤货：执行中不再另外拿，开始时用到的已经记在流水里 ----
  const pilePlace = computed(() => store.state.stock.pilePlace ?? facilityOf('manufacturing').systemID);
  const pileStock = computed(() =>
    run.value || !store.state.stock.usePile ? new Map<number, number>() : new Map(stockpile.items.filter((item) => item.place === pilePlace.value).map((item) => [item.typeID, item.quantity])),
  );

  // ---- 价格 ----
  const universe = computed(() =>
    bookReady.value
      ? planUniverse(store.state.targets.map((t) => t.typeID), baseBook.value, undefined, decryptors.value.map((d) => d.typeID))
      : [],
  );
  /** 生产地点和买卖地点不在同一个星系时才有运输 */
  const freightSites = computed<FreightSites>(() => {
    const { originSystemId, destinationSystemId, planetSystemId } = store.state.freight;
    return {
      materials: originSystemId ?? systemOfLocation(priceProfile.value.materials.location),
      engineering: facilityOf('manufacturing').systemID,
      reaction: facilityOf('reaction').systemID,
      planet: planetSystemId ?? (usesPlanets.value ? facilityOf('manufacturing').systemID : undefined),
      products: destinationSystemId ?? systemOfLocation(priceProfile.value.products.location),
      stockpile: run.value ? run.value.sites.stockpile : pileStock.value.size ? pilePlace.value : undefined,
    };
  });
  const refinery = usePlanRefining({ state: computed(() => store.state.refining), sites: freightSites, level: (skillID) => profileSkillLevel(character.value, skillID), sellPrice: (typeID) => sellPrice(typeID) });
  const relicIds = computed(() => [...new Set(universe.value.flatMap((typeID) => baseBook.value.get(typeID)?.invention?.relics?.map((entry) => entry.t1BlueprintTypeID) ?? []))]);
  /** 选了买原版、市场上有卖的图纸 */
  const marketOriginals = computed(() =>
    Object.entries(store.state.blueprints).flatMap(([typeID, prefs]) => {
      const blueprintTypeID = prefs.way === 'buyOriginal' ? baseBook.value.get(Number(typeID))?.blueprintTypeID : undefined;
      return blueprintTypeID && rowOf(blueprintTypeID)?.[4] ? [blueprintTypeID] : [];
    }),
  );
  const industryPrices = useIndustryPrices(
    computed(() => [...new Set([...universe.value, ...marketOriginals.value, ...(universe.value.length ? refinery.typeIDs.value : []), ...(universe.value.length ? ISOTOPES : []), ...stockpile.items.map((item) => item.typeID)])].filter((typeID) => !relicIds.value.includes(typeID) && (!isCopy(typeID) || marketOriginals.value.includes(typeID)))),
    relicIds,
  );
  const materialPrices = industryPrices.prices.materials;
  const productPrices = industryPrices.prices.products;
  /** 成品按多少钱卖：自定义的先用，图纸拷贝看合同（市场上同一个编号卖的是原版）。囤货和自产按卖掉算的价值仍看 productPrices */
  const salePrices = computed<ReadonlyMap<number, number>>(
    () => new Map([...[...productPrices.value].filter(([typeID]) => !copyGoals.value.has(typeID)), ...copyPrices.value, ...Object.entries(store.state.salePrices).map(([typeID, price]) => [Number(typeID), price] as const)]),
  );

  // ---- 物流 ----
  const freightData = usePlanFreight({
    sites: freightSites,
    state: computed(() => store.state.freight),
    typeIDs: computed(() => [...new Set([...universe.value, ...relicIds.value, ...refinery.typeIDs.value])]),
    level: (skillID) => profileSkillLevel(character.value, skillID),
    prices: materialPrices,
  });
  const freightInput = computed<FreightInput>(() => ({
    sites: freightSites.value,
    state: store.state.freight,
    volumes: freightData.volumes.value,
    materialPrices: materialPrices.value,
    productPrices: salePrices.value,
    contexts: freightData.contexts.value,
  }));
  const usedPile = (target: ResolvedPlan) => (pileStock.value.size ? pileUse(target, pilePlace.value, stockpile.items, materialPrices.value) : undefined);
  /** 手上的货：执行中看流水，规划时是要用的囤货 */
  const ledgerFor = (target: ResolvedPlan) => {
    if (ledger.value) return ledger.value;
    const used = usedPile(target);
    return used && pileLedger(target, used);
  };
  /** 手上的货不在要用的地方，也要运 */
  const cargoOf = (target: ResolvedPlan, mix?: RefiningMix) => {
    const have = ledgerFor(target);
    return have && stockCargo(target, freightSites.value, have, ledger.value ? store.state.targets : [], mix);
  };
  const freightOf = (target: ResolvedPlan, mix?: RefiningMix) => planFreight(target, { ...freightInput.value, extra: cargoOf(target, mix), refining: mix });
  /** 每种材料在这份计划里可能用在哪几类生产上 */
  const usedBy = computed(() => {
    const used = new Map<number, Set<string>>();
    for (const typeID of universe.value) {
      const recipe = baseBook.value.get(typeID);
      for (const material of recipe?.materials ?? []) used.set(material.typeID, (used.get(material.typeID) ?? new Set()).add(recipe!.kind));
    }
    return used;
  });
  const reactionOnly = (typeID: number) => {
    const kinds = usedBy.value.get(typeID);
    return !!kinds?.has('reaction') && !kinds.has('manufacturing');
  };
  const planetOnly = (typeID: number) => {
    const kinds = usedBy.value.get(typeID);
    return kinds?.size === 1 && kinds.has('planetary');
  };

  // ---- 图纸：合同里的参考价和选定的来源 ----
  /** 每种图纸要查的合同：拷贝按 1 个流程问，价格随流程数成正比 */
  const contractRequests = computed(() => {
    const list: { use: 'copy' | 'input' | 'original'; request: ContractPriceRequest }[] = [];
    for (const typeID of universe.value) {
      const recipe = baseBook.value.get(typeID);
      if (!recipe || recipe.kind === 'planetary' || (recipe.kind === 'blueprint' && !recipe.invention)) continue;
      const prefs = store.state.blueprints[typeID];
      const typeId = recipe.blueprintTypeID;
      if (recipe.invention) {
        if (recipe.kind !== 'blueprint') list.push({ use: 'copy', request: { typeId, copy: true, runs: 1, me: 2, te: 4 } });
        if (!recipe.invention.relic) list.push({ use: 'input', request: { typeId: recipe.invention.t1BlueprintTypeID, copy: true, runs: 1 } });
        continue;
      }
      if (recipe.kind === 'manufacturing') list.push({ use: 'copy', request: { typeId, copy: true, runs: 1, me: prefs?.me ?? 10, te: prefs?.te ?? 20 } });
      list.push({ use: 'original', request: { typeId, copy: false, me: prefs?.me ?? 0, te: prefs?.te ?? 0 } });
    }
    return list;
  });
  const contracts = shallowRef<ReadonlyMap<string, ContractPrice>>(new Map());
  const blueprintPrices = computed<BlueprintPrices>(() => {
    const prices = { copy: new Map<number, number>(), input: new Map<number, number>(), original: new Map<number, number>() };
    for (const { use, request } of contractRequests.value) {
      // 取较低的四分之一处：不会被个别标错的低价带偏
      const found = contracts.value.get(contractKey(request))?.low;
      const market = use === 'original' && !request.me && !request.te ? materialPrices.value.get(request.typeId) : undefined;
      const price = market ?? found;
      if (price !== undefined) prices[use].set(request.typeId, price);
    }
    return prices;
  });
  /** 执行中已经买了的原版 */
  const boughtOriginals = computed(() => new Set((run.value?.steps ?? []).filter((step) => step.asset && step.status !== 'todo').flatMap((step) => step.gives.map((flow) => flow.typeID))));
  const blueprintFrom = (prefs: Readonly<Record<number, BlueprintPrefs>>) => (typeID: number) => {
    const recipe = baseBook.value.get(typeID);
    return recipe && blueprintChoice(recipe, prefs[typeID], owned.libraryOf(recipe.blueprintTypeID), blueprintPrices.value, boughtOriginals.value.has(recipe.blueprintTypeID));
  };
  const blueprintOf = (typeID: number) => blueprintFrom(store.state.blueprints)(typeID);
  /** 选了另外发明或买拷贝的 T2，不用库里现成的 */
  const notFromLibrary = computed(
    () =>
      new Set(
        Object.entries(store.state.blueprints).flatMap(([typeID, prefs]) => {
          const recipe = baseBook.value.get(Number(typeID));
          return recipe?.invention && prefs.way !== 'own' ? [recipe.blueprintTypeID] : [];
        }),
      ),
  );
  const libraryOf = (blueprintTypeID: number) => (notFromLibrary.value.has(blueprintTypeID) ? undefined : owned.libraryOf(blueprintTypeID));
  /** 发明设置，没手填的价格用合同里的补上 */
  const inventionsFrom = (prefs: Readonly<Record<number, InventionPrefs>>) => {
    const result = { ...prefs };
    for (const typeID of universe.value) {
      const recipe = baseBook.value.get(typeID);
      if (recipe?.invention) result[typeID] = pricedInvention(recipe, result[typeID] ?? DEFAULT_INVENTION_PREFS, blueprintPrices.value);
    }
    return result;
  };
  const inventions = computed(() => inventionsFrom(store.state.inventions));

  const pricedDecryptors = computed<PricedDecryptor[]>(() =>
    decryptors.value.map((decryptor) => ({ decryptor, price: materialPrices.value.get(decryptor.typeID) })),
  );

  // ---- 当前计划：目标自己造，组件没选过的按买；T2 的发明选择按偏好（解码器自动才挑最优） ----
  const resolversFor = (invention: Readonly<Record<number, InventionPrefs>>) =>
    env.value && bookReady.value
      ? inventionResolvers({
          book: baseBook.value,
          env: env.value,
          prices: materialPrices.value,
          invention,
          decryptors: pricedDecryptors.value,
          library: libraryOf,
          slotHourValue: store.state.jobHourValue,
          objective: store.state.objective,
        })
      : undefined;
  const resolvers = computed(() => resolversFor(inventions.value));
  /** 成品是图纸拷贝的：做出来的每张几个流程、ME 和 TE。和做几张没有关系 */
  const copyGoals = computed(() => {
    const goals = new Map<number, { runs: number; me: number; te: number }>();
    if (!env.value || !resolvers.value) return goals;
    for (const { typeID } of store.state.targets) {
      const recipe = baseBook.value.get(typeID);
      if (recipe?.kind !== 'blueprint') continue;
      const made = calcBuild(env.value, recipe, 1, undefined, resolvers.value.inventionOption(typeID, 1), undefined, undefined, 0, blueprintOf(typeID));
      goals.set(typeID, { runs: made.invention?.bpcRuns ?? made.copying!.runs, me: made.me, te: made.te });
    }
    return goals;
  });
  const goalRequest = (typeId: number, { runs, me, te }: { runs: number; me: number; te: number }): ContractPriceRequest => ({ typeId, copy: true, runs, me, te });
  const wantedContracts = computed(() => [...contractRequests.value.map((entry) => entry.request), ...[...copyGoals.value].map(([typeID, copy]) => goalRequest(typeID, copy))]);
  watch(
    [() => wantedContracts.value.map(contractKey).join(), backendState],
    async (_, __, onCleanup) => {
      let stale = false;
      onCleanup(() => (stale = true));
      const missing = wantedContracts.value.filter((request) => !contracts.value.has(contractKey(request)));
      const found = missing.length ? await getContractPrices(missing) : undefined;
      if (!stale && found?.size) contracts.value = new Map([...contracts.value, ...found]);
    },
    { immediate: true },
  );
  /** 这样的一张拷贝在公开合同里的挂价，取较低的四分之一处 */
  const copyPrices = computed(
    () =>
      new Map(
        [...copyGoals.value].flatMap(([typeID, copy]) => {
          const price = contracts.value.get(contractKey(goalRequest(typeID, copy)))?.low;
          return price === undefined ? [] : [[typeID, price] as const];
        }),
      ),
  );
  /** 库存：库存抵扣 +（可选）ESI 在制品的产出 */
  const stock = computed(() => {
    // 开始执行时用到的库存已经记在流水里，不再另外扣一次
    if (onHand.value) return Object.fromEntries([...onHand.value].map(([typeID, quantity]) => [typeID, Math.floor(quantity + 1e-6)]));
    const have = stockWithPile(owned.stock.value, store.state.stock.enabled ? owned.esiStock.value : {}, pileStock.value);
    if (!store.state.crew.countRunning || !bookReady.value) return have;
    const inProgress = Object.fromEntries(inProgressOutputs(crew.allRunning.value, baseBook.value));
    return mergeStock(have ?? {}, inProgress);
  });
  /** 没有配方、但能自己采的物品，和算它的工具：行星原材料、气云 */
  const gases = shallowRef<number[]>([]);
  void listTypeIdsByGroup(GAS_CLOUD_GROUP_ID, false).then((ids) => (gases.value = ids), () => undefined);
  const supplies = computed<ReadonlyMap<number, SupplyTool>>(
    () =>
      new Map([
        ...(planetary.graph.value ? rawMaterials(planetary.graph.value) : []).map((typeID): [number, SupplyTool] => [typeID, 'pi']),
        ...gases.value.map((typeID): [number, SupplyTool] => [typeID, 'mining']),
      ]),
  );
  /** 卖掉一个能拿到多少，已扣税费 */
  const sellPrice = (typeID: number): number | undefined => {
    const price = productPrices.value.get(typeID);
    return price === undefined ? undefined : price * (1 - rates.value.salesTax - (brokerApplies.value ? rates.value.brokerFee : 0));
  };
  /** 卖掉这份计划的一种成品：总价和税费；图纸拷贝按挂合同算 */
  const saleOf = (typeID: number) => {
    const quantity = store.state.targets.find((target) => target.typeID === typeID)?.quantity ?? 0;
    const price = salePrices.value.get(typeID);
    if (price === undefined || !(quantity > 0)) return undefined;
    const gross = price * quantity;
    const sale = saleFees(gross, quantity, isCopy(typeID), rates.value, { brokerApplies: brokerApplies.value, contract: contract.value });
    return { quantity, brokerFee: sale.brokerFee, net: gross - sale.salesTax - sale.brokerFee };
  };
  /** 自产的按卖掉能拿多少算时，用产物价格扣掉税费 */
  const selfSources = computed(() => pricedSources(store.state.selfSources, sellPrice));
  /** 目标一定要造，组件默认买，选了「自己造」才展开下一层 */
  const targetIds = computed(() => new Set(store.state.targets.map((target) => target.typeID)));
  const methodsFrom = (overrides: PlanState['overrides']) => Object.fromEntries(Object.entries(overrides).filter(([typeID]) => !targetIds.value.has(Number(typeID))));
  const methods = computed(() => methodsFrom(store.state.overrides));
  const autoMethod = (typeID: number): 'buy' | 'build' => (targetIds.value.has(typeID) ? 'build' : 'buy');
  const planetarySeconds = computed(() => store.state.planetaryDays * 86_400);
  const resolveWith = (recipes: RecipeBook, overrides = methods.value, sources = selfSources.value, ways = { resolvers: resolvers.value, blueprint: blueprintOf }) =>
    env.value && bookReady.value && store.ready && ways.resolvers
      ? resolvePlan({
          targets: goals.value,
          onHand: onHand.value ?? (pileStock.value.size ? pileStock.value : undefined),
          overrides,
          autoMethod,
          book: recipes,
          env: env.value,
          planetarySeconds: planetarySeconds.value,
          selfSources: sources,
          library: libraryOf,
          blueprint: ways.blueprint,
          stock: stock.value,
          inventionOption: ways.resolvers.inventionOption,
          bpcPurchase: ways.resolvers.bpcPurchase,
        })
      : undefined;
  // 海关税要看每种东西有多少运出行星，所以先算一遍数量
  const quantities = computed(() => resolveWith(baseBook.value));
  const taxes = computed(() => quantities.value && planetary.taxesOf(quantities.value));
  const book = computed(() => (taxes.value ? withTaxes(baseBook.value, taxes.value) : baseBook.value));
  const plan = computed(() => (quantities.value && planetaryNodes(quantities.value).length ? resolveWith(book.value) : quantities.value));

  const fees = useTradeFees((skillID) => profileSkillLevel(character.value, skillID));
  const { rates, brokerApplies, contract } = fees;
  const pricesLoading = industryPrices.loading;

  // ---- 精炼：买压缩矿代替一部分矿物。先按没有精炼时的运费挑矿，不会互相等 ----
  const baseFreight = computed(() => (plan.value ? freightOf(plan.value) : undefined));
  const mixOf = (target: ResolvedPlan) =>
    pricesLoading.value ? undefined : refinery.mixOf(target, materialPrices.value, rateOf.value.inbound, onHand.value);
  const mixFor = (target: ResolvedPlan) => {
    const mix = store.state.refining.enabled ? mixOf(target) : undefined;
    return mix?.ores.length ? mix : undefined;
  };
  /** 现在这份计划最省钱的搭配，没启用时也算给人看 */
  const refiningOffer = computed(() => (plan.value && (refinery.open.value || store.state.refining.enabled) ? mixOf(plan.value) : undefined));
  const refining = computed(() => (store.state.refining.enabled && refiningOffer.value?.ores.length ? refiningOffer.value : undefined));
  const isRefined = (typeID: number) => isRefinedIn(store.state.refining, refining.value, typeID);
  const setRefined = (typeID: number, on: boolean) => store.setRefining(chooseRefined(store.state.refining, refining.value, typeID, on));
  /** 材料实际的单价：精炼来的按摊到的矿钱 */
  const paidPrices = computed(() => (plan.value ? refinedPrices(plan.value, materialPrices.value, refining.value) : materialPrices.value));

  const summarize = (target: ResolvedPlan) => {
    const mix = mixFor(target);
    const moved = freightOf(target, mix);
    return summarizePlan(target, refinedPrices(target, materialPrices.value, mix), salePrices.value, rates.value, { brokerApplies: brokerApplies.value, contract: contract.value, freight: moved, pile: withPileFreight(usedPile(target), moved.stock), refining: mix });
  };
  const freight = computed(() => (plan.value && refining.value ? freightOf(plan.value, refining.value) : baseFreight.value));
  /** 这份计划用掉的囤货 */
  const pile = computed(() => (plan.value ? withPileFreight(usedPile(plan.value), freight.value?.stock) : undefined));
  /** 图上标运输用：每种物品的运费和时间，两个物品之间走哪一段路 */
  const itemFreight = computed(() => (freight.value ? freightByItem(freight.value, freightInput.value) : undefined));
  const edgeLeg = (from: number, to: number) => {
    const [target, moved] = [shown.plan.value, shown.freight.value];
    if (!target || !moved) return undefined;
    // 矿：从买材料的地方运到精炼的地方
    if (from < 0) return moved.legs.find((leg) => leg.kind === 'in' && leg.estimate.mode !== 'none' && leg.to === shown.refining.value?.place && leg.items.has(-from));
    return legBetween(target, moved, freightSites.value, from, to);
  };
  /** 比较买和造用的到手价：市场价加运费，运费按装满算 */
  const rateOf = computed(() =>
    freightRates({
      ...freightInput.value,
      loads: new Map(baseFreight.value?.legs.map((leg) => [leg.key, leg.load])),
      reactionOnly,
      planetOnly,
      recipeKind: (typeID) => baseBook.value.get(typeID)?.kind,
    }),
  );
  const landedPrices = computed(() => {
    const landed = new Map<number, number>();
    for (const [typeID, price] of materialPrices.value) {
      // 精炼来的那部分：摊到的矿钱和税，运费按在哪里精炼算
      const mineral = refining.value?.minerals.get(typeID);
      const share = refinedShare(refining.value, typeID);
      const own = refining.value?.place === (freightSites.value.materials ?? 0);
      const inbound = rateOf.value.inbound(typeID);
      const cost = share > 0 ? price + inbound + share * (mineral!.unitCost - price + (own ? 0 : mineral!.unitFreight - inbound)) : price + inbound;
      if (Number.isFinite(cost)) landed.set(typeID, cost);
    }
    return landed;
  });
  const summary = computed(() => (plan.value ? summarize(plan.value) : undefined));

  // ---- 行星开发：几种做法各花多少 ----
  const planetaryUse = computed(() => {
    const graph = planetary.graph.value;
    if (!graph || !plan.value) return undefined;
    const { roots, all } = planetaryScope(graph, plan.value);
    return all.size ? { roots, all, colonies: planetary.coloniesOf(plan.value) } : undefined;
  });
  /** 换一套来源会是什么样的计划，海关税按它自己的数量算 */
  const planFor = (overrides: Readonly<Record<number, 'buy' | 'build'>>, sources = selfSources.value, ways?: Parameters<typeof resolveWith>[3]) => {
    const counted = resolveWith(baseBook.value, overrides, sources, ways);
    if (!counted || !planetaryNodes(counted).length) return counted && { plan: counted, book: baseBook.value };
    const rates = planetary.taxesOf(counted);
    const taxed = rates ? withTaxes(baseBook.value, rates) : baseBook.value;
    const target = resolveWith(taxed, overrides, sources, ways);
    return target && { plan: target, book: taxed };
  };
  const planetaryWays = computed(() => {
    const graph = planetary.graph.value;
    const use = planetaryUse.value;
    if (!graph || !use || pricesLoading.value) return undefined;
    const rest = <T>(record: Readonly<Record<number, T>>) => Object.fromEntries(Object.entries(record).filter(([typeID]) => !use.all.has(Number(typeID))));
    const planOf = ({ make, mine }: PlanetaryChoice) => {
      const overrides = { ...rest(methods.value), ...Object.fromEntries(make.map((typeID) => [typeID, 'build' as const])) };
      const sources = pricedSources({ ...rest(store.state.selfSources), ...Object.fromEntries(mine.map((typeID) => [typeID, store.state.selfSources[typeID] ?? newSelfSource('pi')])) }, sellPrice);
      return planFor(overrides, sources)?.plan;
    };
    const now = planetaryKey(graph, plan.value!);
    const choices = PLANETARY_WAYS.map((way) => ({ way, choice: planetaryChoice(graph, use.all, way) }));
    const mined = [...use.all].filter((typeID) => !graph.byOutput.has(typeID) && plan.value!.nodes.get(typeID)?.self);
    const built = [...use.all].filter((typeID) => store.state.overrides[typeID] === 'build');
    const cheapest = cheapestPlanetary(graph, use.all, mined, [built, ...choices.map((entry) => entry.choice.make)], (choice) => {
      const target = planOf(choice);
      return target ? summarize(target).totalCost : Number.NaN;
    });
    // 结果一样的做法只列一次，比如只用到 P1 时，买 P1 进来加工就是直接买
    const seen = new Set<string>();
    // 目标本身就是行星产物时没有“全部买”，叫成从哪一级买进来：同样的结果留级别最低的那个名字
    if ([...targetIds.value].some((typeID) => graph.byOutput.has(typeID))) choices.reverse();
    const listed = [...choices, { way: 'cheapest' as const, choice: cheapest }].flatMap(({ way, choice }) => {
      const target = planOf(choice);
      const key = target && planetaryKey(graph, target);
      if (!target || key === undefined || seen.has(key)) return [];
      seen.add(key);
      return [{ way, choice, current: key === now, summary: summarize(target), colonies: planetary.coloniesOf(target) }];
    });
    const order = [...PLANETARY_WAYS, 'cheapest' as const];
    return listed.sort((a, b) => order.indexOf(a.way) - order.indexOf(b.way));
  });
  /** 这种产物往下各级里，现在选了自己产和自己采的 */
  const planetaryMade = (typeID: number) =>
    [...planetaryBelow(planetary.graph.value!, typeID)].filter((id) => {
      const node = plan.value?.nodes.get(id);
      return id !== typeID && (!!node?.self || (node?.recipe?.kind === 'planetary' && node.method === 'build'));
    });
  const planetaryTime = computed(() => (plan.value && freight.value ? planetaryWindow(plan.value, freight.value, freightSites.value) : undefined));
  const usePlanetary = ({ make, mine }: PlanetaryChoice) => {
    const all = planetaryUse.value?.all;
    if (!all) return;
    store.setPlanetary(all, make.filter((typeID) => !targetIds.value.has(typeID)), mine);
  };

  /** 有成品没有售价：利润算不出来，只算成本 */
  const unsold = computed(() => !pricesLoading.value && !!summary.value?.missingProducts.length);

  // ---- 最优推荐：价格取完后才算（没有价格就没有比较） ----
  /** 行星开发由用户自己选，推荐不替他改：选了自己产的照旧，没选的只比买价 */
  const chosenPlanets = computed(() => new Set(planetaryNodes(plan.value!).map((node) => node.typeID)));
  const bySpend = computed(() => {
    if (!plan.value || !env.value || !bookReady.value || pricesLoading.value || store.state.targets.length === 0) return undefined;
    if (unsold.value && needsSalePrice(store.state.objective)) return undefined;
    // 要看整份计划的时间时，从最省钱的方案开始找
    const byTime = isTimedObjective(store.state.objective);
    return optimizeWith({ objective: byTime ? 'minCost' : store.state.objective, slotHourValue: byTime ? 0 : store.state.jobHourValue, planets: chosenPlanets.value, book: book.value });
  });
  /** 每个组件都重新比较，不管现在选的是什么；pinned 里的不换 */
  const optimizeWith = (input: { objective: Objective; slotHourValue: number; planets: ReadonlySet<number>; book: RecipeBook; pinned?: Readonly<Record<number, 'buy' | 'build'>>; invention?: Readonly<Record<number, InventionPrefs>> }) =>
    optimize({
      targets: goals.value,
      overrides: { ...input.pinned, ...Object.fromEntries([...input.planets].map((typeID) => [typeID, 'build' as const])) },
      book: new Map([...input.book].filter(([typeID, recipe]) => recipe.kind !== 'planetary' || input.planets.has(typeID))),
      env: env.value!,
      planetarySeconds: planetarySeconds.value,
      prices: landedPrices.value,
      transfer: rateOf.value.transfer,
      objective: input.objective,
      slotHourValue: input.slotHourValue,
      decryptors: pricedDecryptors.value,
      invention: input.invention ?? inventions.value,
      selfSources: selfSources.value,
      library: libraryOf,
      blueprint: blueprintOf,
      stock: stock.value,
    });

  // ---- 按流程一次选好来源 ----
  const sourceScope = computed(() =>
    processScope({
      targets: [...targetIds.value],
      universe: universe.value,
      book: baseBook.value,
      supplies: supplies.value,
      ores: refinery.ores.value,
      priced: (typeID) => {
        const recipe = baseBook.value.get(typeID)!;
        const own = recipe.invention ? inventions.value[typeID]?.t2Price : store.state.blueprints[typeID]?.copyPrice;
        return (own ?? blueprintPrices.value.copy.get(recipe.blueprintTypeID)) !== undefined;
      },
    }),
  );
  /** 这份计划会用到的流程、现在各选的是哪一种 */
  const processes = computed(() => processesOf(sourceScope.value).map((process) => ({ process, status: processStatus(store.state, sourceScope.value, process) })));
  const choosing = ref(false);
  const settledPrices = async () => {
    await nextTick();
    while (pricesLoading.value) await new Promise((resolve) => setTimeout(resolve, 50));
  };
  /**
   * 几个流程一起换来源。按省钱的来：正在按省钱选的那几个流程一起重新比，所以先点哪个结果都一样；
   * 选了买或自己造的流程照现在的，不替用户改。行星上的原材料采不采由用户定，也照现在的。
   */
  async function chooseSources(list: readonly Process[], choice: ProcessChoice) {
    const scope = sourceScope.value;
    const kept = (process: Process) => choice === 'cheapest' && (process === 'planetary' || process === 'mining');
    const free = new Set([...list, ...processes.value.filter((entry) => entry.status === 'cheapest').map((entry) => entry.process)]);
    store.setSources([...(choice === 'cheapest' ? free : list)].filter((process) => !kept(process)).reduce((sources, process) => chooseProcess(sources, scope, process, choice), store.sources()));
    if (choice !== 'cheapest') return;
    const before = store.previous;
    /** 中途换了计划，或者用户又改了别的 */
    const stale = () => store.previous !== before;
    choosing.value = true;
    refinery.comparing.value = free.has('mining');
    try {
      await settledPrices();
      if (stale()) return;
      if (free.has('mining')) {
        const own = pricedSources(Object.fromEntries(scope.items.mining.map((typeID) => [typeID, store.state.selfSources[typeID] ?? newSelfSource('mining')])), sellPrice);
        const better = (typeID: number, cost: number | undefined) => cost !== undefined && Number.isFinite(cost) && !(landedPrices.value.get(typeID)! <= cost);
        const gas = scope.items.mining.filter((typeID) => better(typeID, own[typeID]!.unitCost));
        store.setSources(withMinedOres(withMinedGas(store.sources(), scope, gas), scope, scope.ores.filter((typeID) => better(typeID, sellPrice(typeID)))), false);
        await settledPrices();
        if (stale()) return;
      }
      const found = await cheapestMethods(free, stale);
      if (stale()) return;
      if (found) {
        const kinds = (['manufacturing', 'reaction', 'planetary'] as const).filter((process) => free.has(process));
        const built = kinds.reduce((sources, process) => withBuilt(sources, scope, process, scope.items[process].filter((typeID) => found.overrides[typeID] === 'build')), store.sources());
        store.setSources(free.has('blueprint') ? withDecisions(built, found.inventions) : built, false);
      }
      store.setSources(markCheapest(store.sources(), scope, [...free]), false);
    } finally {
      choosing.value = false;
      refinery.comparing.value = false;
    }
  }
  /** 制造、反应和行星开发互相影响：轮流比，直到都不再变。行星开发从全部买和买 P1 加工各开始一次，取便宜的 */
  async function cheapestMethods(free: ReadonlySet<Process>, stale: () => boolean) {
    const { items, raw } = sourceScope.value;
    const parts = (['manufacturing', 'reaction'] as const).filter((process) => free.has(process));
    const graph = planetary.graph.value;
    const planets = free.has('planetary') && graph ? items.planetary : [];
    const inventing = free.has('blueprint');
    if ((!parts.length && !planets.length && !inventing) || !env.value || !resolvers.value) return undefined;
    const current = (typeID: number) => methods.value[typeID] ?? 'buy';
    const fixed = Object.fromEntries((['manufacturing', 'reaction'] as const).flatMap((process) => (free.has(process) ? [] : items[process].map((typeID) => [typeID, current(typeID)] as const))));
    const goalPlanets = [...targetIds.value].filter((typeID) => baseBook.value.get(typeID)?.kind === 'planetary');
    const mined = raw.filter((typeID) => store.state.selfSources[typeID]);
    const seeds = planets.length ? [[], planetaryChoice(graph!, planets, 'import').make] : [items.planetary.filter((typeID) => current(typeID) === 'build')];
    /** 图纸不一起比时，照计划现在的算：没选过的就是发明加拷贝 */
    const prefs = inventing
      ? inventions.value
      : Object.fromEntries(Object.entries(inventions.value).map(([typeID, entry]) => [typeID, { ...entry, t2: entry.t2 === 'auto' ? ('invent' as const) : entry.t2, t1: entry.t1 === 'auto' ? ('copy' as const) : entry.t1 }]));
    let best: { cost: number; overrides: Record<number, 'buy' | 'build'>; inventions: OptimizeResult['inventions'] } | undefined;
    for (const seed of seeds) {
      let made: number[] = seed;
      let recipes = book.value;
      let overrides: Record<number, 'buy' | 'build'> = {};
      let decisions: OptimizeResult['inventions'] = new Map();
      let cost = Number.POSITIVE_INFINITY;
      for (let round = 0; round < 3; round++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (stale()) return undefined;
        const result = parts.length || inventing ? optimizeWith({ objective: 'minCost', slotHourValue: 0, planets: new Set([...made, ...goalPlanets]), book: recipes, pinned: fixed, invention: prefs }) : undefined;
        const chosen = result?.methods ?? new Map<number, 'buy' | 'build'>();
        decisions = result?.inventions ?? decisions;
        const picked = Object.fromEntries(parts.flatMap((process) => items[process].map((typeID) => [typeID, chosen.get(typeID) ?? 'buy'] as const)));
        const withPlanets = (make: readonly number[]) => ({ ...fixed, ...picked, ...Object.fromEntries(make.map((typeID) => [typeID, 'build' as const])) });
        overrides = withPlanets(made);
        let target = planFor(overrides);
        if (!target) break;
        const used = planets.length ? planetaryScope(graph!, target.plan).all : new Set<number>();
        const before = made.filter((typeID) => used.has(typeID));
        if (used.size) {
          made = cheapestPlanetary(graph!, used, mined, [before, planetaryChoice(graph!, used, 'import').make], ({ make }) => {
            const next = planFor(withPlanets(make));
            return next ? summarize(next.plan).totalCost : Number.NaN;
          }).make;
          overrides = withPlanets(made);
          target = planFor(overrides) ?? target;
        }
        recipes = target.book;
        cost = summarize(target.plan).totalCost;
        if (!parts.length || before.join() === made.join()) break;
      }
      if (!best || cost < best.cost) best = { cost, overrides, inventions: decisions };
    }
    return best;
  }
  /** 能换的组件：目标一定要造，行星开发由用户自己选 */
  const swappable = (typeID: number) => !targetIds.value.has(typeID) && !!baseBook.value.get(typeID) && baseBook.value.get(typeID)!.kind !== 'planetary';
  /** 没有售价时，最低利润这个条件不算 */
  const capitalGoal = computed(() => {
    const { objective, minProfit, budget } = store.state;
    return { objective, minProfit: unsold.value ? undefined : minProfit, budget };
  });
  const optimal = computed((): OptimizeResult | undefined => {
    const base = bySpend.value;
    const { objective, minProfit, budget } = capitalGoal.value;
    if (!base || !isTimedObjective(objective)) return base;
    const found = capitalSearch.found.value === searchInput.value ? capitalSearch.result.value : undefined;
    if (!found?.trial.score || shortfall(found.trial.score, { objective, minProfit, budget }) > 0) return undefined;
    const methodOf = (typeID: number, method: 'buy' | 'build') => (!swappable(typeID) ? method : found.build.has(typeID) && found.trial.open.has(typeID) ? 'build' : 'buy');
    return {
      ...base,
      plan: found.trial.value,
      methods: new Map([...base.methods].map(([typeID, method]) => [typeID, methodOf(typeID, method)])),
      evaluations: new Map([...base.evaluations].map(([typeID, entry]) => [typeID, { ...entry, chosen: methodOf(typeID, entry.chosen) }])),
      // 发明照现在的设置算的，采用时也不改
      inventions: new Map(),
    };
  });
  const optimalSummary = computed(() => (optimal.value ? summarize(optimal.value.plan) : undefined));
  /** 当前计划里的来源与最优不一致的物品 */
  const blueprintKey = ({ origin, invention }: PlanNode) => (invention ? `${origin}:${invention.option.t1}:${invention.option.decryptor?.typeID ?? 0}` : origin);
  const disagreements = computed(() => {
    const result = new Set<number>();
    if (!plan.value || !optimal.value) return result;
    // 推荐按装满算运费，实际没装满时现在的选法可能反而更好
    // 售价和成品运费两边一样，比成本就行，没有售价时也能比
    const [now, best] = [summary.value?.goodsCost, optimalSummary.value?.goodsCost];
    if (store.state.objective === 'minCost' && !store.state.jobHourValue && freight.value?.legs.some((leg) => leg.estimate.cost > 0) && now !== undefined && best !== undefined && now <= best) return result;
    for (const [typeID, evaluation] of optimal.value.evaluations) {
      const node = plan.value.nodes.get(typeID);
      if (!node?.recipe || node.fromStock >= node.demand) continue;
      // 都是自己造，但 T2 蓝图一个买一个发明，或者解码器不同，也算不一致
      const best = optimal.value.plan.nodes.get(typeID);
      if (node.method !== evaluation.chosen || (best && node.method === 'build' && blueprintKey(node) !== blueprintKey(best))) result.add(typeID);
    }
    return result;
  });
  const shopping = computed(() => (plan.value ? shoppingLines(plan.value, materialPrices.value, onHand.value, refining.value) : []));

  /** 每个物品的单价：买的是市场价，自己造的是单位造价 */
  const costs = computed(() => (plan.value && !pricesLoading.value ? planCosts(plan.value, paidPrices.value, freight.value, pile.value) : undefined));
  /** 成本构成，和从售价到利润依次扣掉的各项 */
  const breakdown = computed(() => (plan.value && !pricesLoading.value ? costBreakdown(plan.value, paidPrices.value, freight.value, pile.value) : undefined));
  const steps = computed(() =>
    summary.value && breakdown.value ? priceSteps(summary.value, breakdown.value.of().parts) : undefined,
  );
  const compares = computed(() => {
    const result = new Map<number, NodeCompare>();
    if (!plan.value || !env.value || pricesLoading.value) return result;
    const unit = new Map([...plan.value.nodes.values()].filter((node) => node.runs > 0).map((node) => [node.typeID, rateOf.value.transfer(node.typeID)]));
    const { landed } = planCosts(plan.value, landedPrices.value, { unit, science: new Map() });
    const unitOf = (typeID: number) => landed.get(typeID) ?? landedPrices.value.get(typeID);
    for (const node of plan.value.nodes.values()) {
      const quantity = node.demand - node.fromStock;
      const recipe = book.value.get(node.typeID);
      if (recipe && quantity > 0) {
        const compared =
          compareNode(env.value, recipe, quantity, landedPrices.value, {
            transfer: targetIds.value.has(node.typeID) ? 0 : rateOf.value.transfer(node.typeID),
            owned: recipe.kind === 'manufacturing' ? libraryOf(recipe.blueprintTypeID) : undefined,
            blueprint: blueprintOf(node.typeID),
            invention: resolvers.value?.inventionOption(node.typeID, quantity),
            purchase: resolvers.value?.bpcPurchase(node.typeID, quantity),
            unitOf,
          });
        // 给别的行星加工用的，买进来和跨行星运都要付进口税
        const customs = taxes.value?.imports.get(node.typeID);
        const plus = (cost: number | undefined, each = 0) => (cost === undefined ? undefined : cost + each * quantity);
        result.set(node.typeID, { ...compared, buy: plus(compared.buy, customs?.buy), build: plus(compared.build, customs?.make) });
      }
    }
    return result;
  });

  // ---- 分配与排程（按各角色自己的技能重算每个任务） ----
  const transportOf = (target: ResolvedPlan, moved: PlanFreight, mix?: RefiningMix) => {
    const base = planTransport(target, moved, freightSites.value, mix);
    const extra = cargoOf(target, mix);
    const have = ledgerFor(target);
    return have && extra ? withArrivals(base, target, moved, freightSites.value, have, extra, now.value) : base;
  };
  const transport = computed(() => (plan.value && freight.value ? transportOf(plan.value, freight.value, refining.value) : undefined));
  const assignment = computed(() =>
    plan.value && bookReady.value && members.value.length > 0
      ? assignJobs({ plan: plan.value, book: book.value, members: members.value, manual: store.state.crew.manual, goals: store.state.goals, transport: transport.value })
      : undefined,
  );
  /** 技能不够的提示；精炼要看总的两个技能和每种矿自己的 */
  const skillGaps = computed(() => {
    if (!plan.value || !bookReady.value || !members.value.length) return undefined;
    const ores = new Set(refining.value?.ores.map((ore) => ore.typeID));
    const skills = ores.size ? [REPROCESSING_SKILL_ID, REPROCESSING_EFFICIENCY_SKILL_ID, ...refinery.ores.value.filter((ore) => ores.has(ore.typeID)).map((ore) => ore.skillID)] : [];
    return skillGapsOf(plan.value, book.value, members.value, skills);
  });
  const gantt = computed(() => (plan.value && assignment.value ? buildGantt(plan.value, assignment.value, members.value, transport.value) : undefined));
  interface Scheduled {
    plan: ResolvedPlan;
    freight: PlanFreight;
    assignment: AssignResult;
    shopping: readonly ShoppingLine[];
    refining?: RefiningMix;
  }
  const stepsFor = (scheduled: Scheduled) => {
    const at = Date.now();
    const outbound = Math.max(0, ...scheduled.freight.legs.filter((leg) => leg.kind === 'out').map((leg) => leg.estimate.seconds ?? 0));
    const coming = (ledger.value?.coming ?? []).filter((flow) => targetIds.value.has(flow.typeID)).map((flow) => Math.max(0, flow.at - at) / 1000 + outbound);
    const modes = new Map(freightData.legs.value.map((leg) => [leg.key, store.state.freight.legs[leg.key]?.mode ?? 'none']));
    const links = openLinks(freightSites.value, (key) => modes.get(key) ?? 'none');
    const delivered = Math.max(scheduled.assignment.makespan + outbound, ...coming);
    return {
      now: at,
      sites: freightSites.value,
      links,
      delivered,
      steps: buildSteps({
        ...scheduled,
        sites: freightSites.value,
        freightInput: freightInput.value,
        targets: store.state.targets,
        delivered,
        buyEvery: store.state.buyEvery,
        links,
        netPrice: (typeID) => {
          const sale = saleOf(typeID);
          return sale && sale.net / sale.quantity;
        },
        now: at,
        sold: ledger.value?.sold,
        revision: run.value ? run.value.revision + 1 : 0,
      }),
    };
  };
  /** 现在这份计划要做的步骤；价格、角色没准备好时没有 */
  const freshSteps = () =>
    plan.value && freight.value && assignment.value && !pricesLoading.value
      ? stepsFor({ plan: plan.value, freight: freight.value, assignment: assignment.value, shopping: shopping.value, refining: refining.value })
      : undefined;
  /** 规划时当作现在就开始执行 */
  const draft = computed(() => {
    if (pricesLoading.value || run.value) return undefined;
    const fresh = freshSteps();
    return fresh && plan.value ? { now: fresh.now, run: startRun(fresh.steps, plan.value, fresh.sites, fresh.links, fresh.now, pile.value) } : undefined;
  });
  /** 各成品什么时候完工、赶不赶得上，和这份计划要占用的槽位 */
  const timings = computed(() => {
    const current = run.value ?? draft.value?.run;
    if (!current) return undefined;
    const at = run.value ? now.value : draft.value!.now;
    return {
      now: at,
      targets: targetTimings(current, store.state.targets, store.state.goals, at),
      // 进行中的已经算在角色正在进行的任务里
      uses: slotUses(current, at, (step) => step.status !== 'doing'),
    };
  });
  /** 每个地点要备齐什么；执行中跟着进度变 */
  const bom = computed(() => {
    const current = run.value ?? draft.value?.run;
    return current && bomOf(current);
  });
  /** 蓝图用原版还是拷贝的图标 */
  const icons = computed(() => blueprintIcons(plan.value, baseBook.value, run.value));
  const blueprintIconOf = (typeID: number) => icons.value.get(typeID);
  const sellOptions = computed(() => ({
    sellDays: store.state.sellDays,
    listingShare: (typeID: number) => {
      const sale = saleOf(typeID);
      return sale?.net ? sale.brokerFee / sale.net : 0;
    },
  }));
  /** 每个时间点压了多少钱：执行中看实际进度，规划时当作现在就开始 */
  const capital = computed(() => {
    if (pricesLoading.value) return undefined;
    if (run.value) return capitalOf({ run: run.value, now: now.value, ...sellOptions.value });
    return draft.value && capitalOf({ ...draft.value, ...sellOptions.value });
  });
  /** 换一种选法，把整份计划按时间走一遍：多久做完、每个时间点压多少钱 */
  const simulate = (target: ResolvedPlan): { capital: CapitalResult; seconds: number } | undefined => {
    if (!bookReady.value || !members.value.length || pricesLoading.value) return undefined;
    const mix = mixFor(target);
    const moved = freightOf(target, mix);
    const assigned = assignJobs({ plan: target, book: book.value, members: members.value, manual: store.state.crew.manual, goals: store.state.goals, transport: transportOf(target, moved, mix) });
    const fresh = stepsFor({ plan: target, freight: moved, assignment: assigned, shopping: shoppingLines(target, materialPrices.value, onHand.value, mix), refining: mix });
    const pileUsed = withPileFreight(usedPile(target), moved.stock);
    const found = capitalOf({ run: startRun(fresh.steps, target, fresh.sites, fresh.links, fresh.now, pileUsed), now: fresh.now, ...sellOptions.value });
    return found && { capital: found, seconds: fresh.delivered };
  };
  /** 现在的方案和推荐的方案，资金上怎么样；执行中不比 */
  const currentCapital = computed(() => (plan.value && !run.value ? { plan: plan.value, found: simulate(plan.value) } : undefined));
  const optimalCapital = computed(() => (optimal.value && !run.value ? simulate(optimal.value.plan) : undefined));
  const searchInput = computed((): SearchInput<ResolvedPlan> | undefined => {
    const { objective, minProfit, budget } = capitalGoal.value;
    // 计划或任何条件一变，模拟的结果就会重算，从而重新找
    if (!isTimedObjective(objective) || run.value || !members.value.length || !bySpend.value || !currentCapital.value) return undefined;
    const kept = Object.fromEntries(Object.entries(methods.value).filter(([typeID]) => !swappable(Number(typeID))));
    const chosen = (list: Iterable<readonly [number, 'buy' | 'build']>) => new Set([...list].flatMap(([typeID, method]) => (method === 'build' && swappable(typeID) ? [typeID] : [])));
    const items = universe.value.filter(swappable);
    const cheapest = chosen(bySpend.value.methods);
    return {
      goal: { objective, minProfit, budget },
      items,
      seeds: [chosen(Object.entries(methods.value).map(([typeID, method]) => [Number(typeID), method] as const)), cheapest, new Set(), new Set(items)],
      hint: cheapest,
      evaluate: (build): Trial<ResolvedPlan> => {
        const target = resolveWith(book.value, { ...kept, ...Object.fromEntries([...build].map((typeID) => [typeID, 'build' as const])) })!;
        const found = simulate(target);
        const capital = found?.capital;
        // 每小时 ISK 用汇总里的利润，和对比表、汇总写的一样
        const { profit } = objective === 'maxIskPerHour' ? summarize(target) : (capital ?? { profit: Number.NaN });
        return {
          score: capital && { peak: capital.peak.total, profit, perDay: capital.yieldPerDay ?? Number.NaN, perHour: iskPerHour(profit, found?.seconds) ?? Number.NaN },
          open: new Set([...target.nodes.values()].flatMap((node) => (swappable(node.typeID) && !node.self && node.fromStock < node.demand ? [node.typeID] : []))),
          value: target,
        };
      },
    };
  });
  // ---- 怎么省：每次换一处，整份计划重算 ----
  /** 自己造的组件，下面几层照最省钱的方案选 */
  const cheapestBuilt = computed(() => {
    if (!bySpend.value) return new Set<number>();
    const found = store.state.objective === 'minCost' && !store.state.jobHourValue ? bySpend.value : optimizeWith({ objective: 'minCost', slotHourValue: 0, planets: chosenPlanets.value, book: book.value });
    return new Set([...found.methods].flatMap(([typeID, method]) => (method === 'build' && swappable(typeID) ? [typeID] : [])));
  });
  const savingChanges = (target: ResolvedPlan): SavingChange[] => {
    const list: SavingChange[] = [];
    const below = (typeID: number, seen = new Set<number>()): Set<number> => {
      for (const material of book.value.get(typeID)?.materials ?? []) {
        if (seen.has(material.typeID) || !cheapestBuilt.value.has(material.typeID)) continue;
        seen.add(material.typeID);
        below(material.typeID, seen);
      }
      return seen;
    };
    for (const node of target.nodes.values()) {
      const { typeID, recipe } = node;
      if (node.self || !recipe || node.fromStock >= node.demand) continue;
      if (swappable(typeID)) {
        list.push({ kind: 'method', typeID, method: node.method === 'buy' ? 'build' : 'buy', also: [] });
        const also = node.method === 'buy' ? [...below(typeID)].filter((id) => methods.value[id] !== 'build') : [];
        if (also.length) list.push({ kind: 'method', typeID, method: 'build', also });
      }
      if (node.method !== 'build') continue;
      const way = store.state.blueprints[typeID]?.way;
      if (!recipe.invention && (way === 'copy' || way === 'buyCopy')) list.push({ kind: 'copy', typeID, way: way === 'copy' ? 'buyCopy' : 'copy' });
      const prefs = inventions.value[typeID];
      if (node.invention) {
        const { decryptor, t1 } = node.invention.option;
        if (!recipe.invention?.relic) list.push({ kind: 't1', typeID, t1: t1 === 'buy' ? 'copy' : 'buy' });
        // 成品就是图纸拷贝时，换解码器做出来的不是同一种东西，不能比
        if (recipe.kind === 'blueprint') continue;
        if (decryptor) list.push({ kind: 'decryptor', typeID, decryptor: 'none' });
        for (const entry of pricedDecryptors.value) if (entry.price !== undefined && entry.decryptor.typeID !== decryptor?.typeID) list.push({ kind: 'decryptor', typeID, decryptor: entry.decryptor.typeID });
        list.push({ kind: 't2', typeID, t2: 'buy' });
      } else if (recipe.invention && node.origin === 'bought' && prefs?.t2 === 'buy') list.push({ kind: 't2', typeID, t2: 'invent' });
    }
    if (!store.state.refining.enabled) list.push({ kind: 'refining' });
    return list;
  };
  const partsWith = (changes: readonly SavingChange[]): CostParts | undefined => {
    const next = withSavings(store.sources(), changes);
    const touched = (kind: SavingChange['kind'][]) => changes.some((change) => kind.includes(change.kind));
    const target = planFor(methodsFrom(next.overrides), selfSources.value, {
      resolvers: touched(['decryptor', 't1', 't2']) ? resolversFor(inventionsFrom(next.inventions)) : resolvers.value,
      blueprint: touched(['copy']) ? blueprintFrom(next.blueprints) : blueprintOf,
    })?.plan;
    if (!target) return undefined;
    const mix = next.refining.enabled ? mixOf(target) : undefined;
    const used = mix?.ores.length ? mix : undefined;
    const moved = freightOf(target, used);
    return costBreakdown(target, refinedPrices(target, materialPrices.value, used), moved, withPileFreight(usedPile(target), moved.stock)).of().parts;
  };
  /** 打开成本页才算；执行中不算 */
  const savingsInput = computed((): SavingsInput | undefined => {
    if (run.value || !plan.value || !breakdown.value || !refinery.ready.value) return undefined;
    const now = breakdown.value.of().parts;
    if (!Number.isFinite(partsTotal(now))) return undefined;
    return { now, changes: savingChanges(plan.value), evaluate: partsWith };
  });
  const adoptSavings = (changes: readonly SavingChange[]) => store.setSources(withSavings(store.sources(), changes));
  const planId = computed(() => store.activeId);
  const duplicates = computed(() => (plan.value ? findDuplicates(plan.value, crew.allRunning.value) : []));
  const surplus = computed(() => (plan.value ? surplusOf(plan.value) : []));
  /** 多批次预览（结转 vs 不结转）；只有 1 轮时不算 */
  const roundsPreview = computed(() => {
    if (!plan.value || !env.value || !bookReady.value || store.state.crew.rounds < 2 || resolvers.value === undefined) return undefined;
    const base = {
      targets: goals.value,
      planetarySeconds: planetarySeconds.value,
      overrides: methods.value,
      autoMethod,
      book: book.value,
      env: env.value,
      selfSources: selfSources.value,
      library: libraryOf,
      blueprint: blueprintOf,
      stock: stock.value,
      inventionOption: resolvers.value.inventionOption,
      bpcPurchase: resolvers.value.bpcPurchase,
    };
    return {
      carry: projectRounds(base, store.state.crew.rounds, true),
      independent: projectRounds(base, store.state.crew.rounds, false),
    };
  });

  /** 一次多做几份会怎样；不算库存和囤货，免得头几份因为有现成的显得便宜。只在打开那一页时才算 */
  const scaling = computed(() => {
    const [current, resolve] = [env.value, resolvers.value];
    if (run.value || !current || !resolve || !bookReady.value || pricesLoading.value || !store.state.targets.length) return undefined;
    const rows = SCALE_FACTORS.map((factor) => {
      const target = resolvePlan({
        targets: store.state.targets.map(({ typeID, quantity }) => ({ typeID, quantity: quantity * factor })),
        planetarySeconds: planetarySeconds.value,
        overrides: methods.value,
        autoMethod,
        book: book.value,
        env: current,
        selfSources: selfSources.value,
        library: libraryOf,
        blueprint: blueprintOf,
        inventionOption: resolve.inventionOption,
        bpcPurchase: resolve.bpcPurchase,
      });
      const mix = mixFor(target);
      const moved = planFreight(target, { ...freightInput.value, refining: mix });
      const total = summarizePlan(target, refinedPrices(target, materialPrices.value, mix), salePrices.value, rates.value, { brokerApplies: brokerApplies.value, contract: contract.value, freight: moved, refining: mix });
      const placed = members.value.length
        ? assignJobs({ plan: target, book: book.value, members: members.value, manual: {}, goals: store.state.goals, transport: planTransport(target, moved, freightSites.value, mix) })
        : undefined;
      return scaleRow(factor, target, total, placed?.makespan);
    });
    return { rows, enough: enoughFactor(rows) };
  });

  // ---- 分段算，算完一起给页面看 ----
  const { shown, busy, need } = useSettled(
    { planId, unpriced: pricesLoading, plan, summary, unsold, refiningOffer, refining, paidPrices, freight, itemFreight, pile, supplies, inventions, shopping, costs, breakdown, steps, compares, optimal, optimalSummary, disagreements, assignment, skillGaps, gantt, timings, bom, capital, currentCapital, optimalCapital, duplicates, surplus, planetaryUse, planetaryTime, planetaryWays, roundsPreview, scaling, searchInput, savingsInput },
    {
      initial: { planId: '', unpriced: true, unsold: false, paidPrices: new Map(), supplies: new Map(), inventions: {}, shopping: [], compares: new Map(), disagreements: new Set(), duplicates: [], surplus: [] },
      steps: [transport, draft, bySpend],
      lazy: ['planetaryWays', 'roundsPreview', 'scaling', 'savingsInput'],
      // 同一份计划再取价格时，接着看上一次的，不让各处先空掉再填回来
      hold: (last) => pricesLoading.value && last.unpriced === false && !!last.plan && last.planId === planId.value,
    },
  );
  const capitalSearch = useCapitalSearch<ResolvedPlan>(shown.searchInput);
  const savings = useSearch(shown.savingsInput, findSavings);

  return {
    ...shown,
    busy,
    need,
    store,
    stockpile,
    pilePlace,
    owned,
    crew,
    members,
    freeSlots,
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
    run,
    now,
    ledger,
    freshSteps,
    planetary,
    usePlanetary,
    processes,
    sourceScope,
    choosing,
    chooseSources,
    planetaryMade,
    refinery,
    isRefined,
    setRefined,
    edgeLeg,
    freightSites,
    freightData,
    env,
    capitalSearch,
    savings,
    adoptSavings,
    decryptors,
    pricedDecryptors,
    industryPrices,
    materialPrices,
    productPrices,
    salePrices,
    copyGoals,
    copyPrices,
    blueprintIconOf,
    fees,
    universe,
    pricesLoading,
    referenceError,
  };
}
