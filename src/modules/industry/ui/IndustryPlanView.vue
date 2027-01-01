<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { newSelfSource, parseSupplyOffer, supplyTotals } from '@/modules/industry/domain/plan/supply';
import type { PricedItem } from '@/modules/industry/domain/prices';
import type { BlueprintPrefs } from '@/modules/industry/domain/plan/types';
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { getSystemRow, systemRowName, type SdeSystemSearchRow } from '@/core/industry';
import type { SdeSearchRow } from '@/core/sde';
import FacilityDrawer from '@/modules/industry/ui/Plan/FacilityDrawer.vue';
import FacilityPanel from '@/modules/industry/ui/Plan/FacilityPanel.vue';
import JobTable from '@/modules/industry/ui/Plan/JobTable.vue';
import PlanBatches from '@/modules/industry/ui/Plan/PlanBatches.vue';
import PlanRefining from '@/modules/industry/ui/Plan/PlanRefining.vue';
import PlanPlanetary from '@/modules/industry/ui/Plan/PlanPlanetary.vue';
import PlanSupply from '@/modules/industry/ui/Plan/PlanSupply.vue';
import PlanConflicts from '@/modules/industry/ui/Plan/PlanConflicts.vue';
import PlanTargetGoal from '@/modules/industry/ui/Plan/PlanTargetGoal.vue';
import { usePlanTitle } from '@/modules/industry/ui/Plan/usePlanTitle';
import { useStepText } from '@/modules/industry/ui/Plan/useStepText';
import { usePlanConflicts } from '@/modules/industry/store/usePlanConflicts';
import type { TargetTiming } from '@/modules/industry/domain/plan/deadline';
import { jobItem } from '@/modules/industry/domain/plan/resolve';
import PlanCrew from '@/modules/industry/ui/Plan/PlanCrew.vue';
import PlanLibrary from '@/modules/industry/ui/Plan/PlanLibrary.vue';
import { iskPerHour, isTimedObjective, needsSalePrice } from '@/modules/industry/domain/plan/capitalSearch';
import PlanCapital from '@/modules/industry/ui/Plan/PlanCapital.vue';
import PlanCost from '@/modules/industry/ui/Plan/PlanCost.vue';
import PlanFreight from '@/modules/industry/ui/Plan/PlanFreight.vue';
import PlanGantt from '@/modules/industry/ui/Plan/PlanGantt.vue';
import PlanChainNav from '@/modules/industry/ui/Plan/PlanChainNav.vue';
import PlanSwitcher from '@/modules/industry/ui/Plan/PlanSwitcher.vue';
import PlanScale from '@/modules/industry/ui/Plan/PlanScale.vue';
import PlanStockpile from '@/modules/industry/ui/Plan/PlanStockpile.vue';
import PlanSummary from '@/modules/industry/ui/Plan/PlanSummary.vue';
import PlanResearch from '@/modules/industry/ui/Plan/PlanResearch.vue';
import PlanFlow from '@/modules/industry/ui/Plan/PlanFlow.vue';
import PlanTree from '@/modules/industry/ui/Plan/PlanTree.vue';
import ProfileDrawer from '@/modules/industry/ui/Plan/ProfileDrawer.vue';
import ProfilePanel from '@/modules/industry/ui/Plan/ProfilePanel.vue';
import PriceSettingsCard from '@/modules/industry/ui/price/PriceSettingsCard.vue';
import PlanBom from '@/modules/industry/ui/Plan/PlanBom.vue';
import PriceCell from '@/modules/industry/ui/price/PriceCell.vue';
import PriceText from '@/shared/price/PriceText.vue';
import BusyArea from '@/shared/settled/BusyArea.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { BLUEPRINT_ICON } from '@/shared/type/blueprintIcon';
import TypePicker from '@/shared/type/TypePicker.vue';
import { pileTotal } from '@/modules/industry/domain/plan/stockpile';
import { planetaryBelow } from '@/modules/industry/domain/plan/planetary';
import { surplusLasts } from '@/modules/industry/domain/plan/scale';
import { usePlan } from '@/modules/industry/store/usePlan';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import PlanRun from '@/modules/industry/ui/Plan/PlanRun.vue';
import { usePlanRun } from '@/modules/industry/store/usePlanRun';
import PlanProcesses from '@/modules/industry/ui/Plan/PlanProcesses.vue';
import type { ProcessChoice } from '@/modules/industry/domain/plan/process';
import PlanOptimizeBar from '@/modules/industry/ui/Plan/PlanOptimizeBar.vue';
import PlanSavings from '@/modules/industry/ui/Plan/PlanSavings.vue';
import { canJumpTo } from '@/shared/route/jump';
import { parseRouteOffer } from '@/shared/route/routePlan';
import { defaultLeg } from '@/modules/industry/domain/plan/freight';
import { applyOffer } from '@/modules/industry/domain/plan/freightRoute';
import { parseChoice } from '@/modules/industry/domain/plan/choice';
import { parsePlanQuery } from '@/modules/industry/domain/plan/entry';
import { DEFAULT_ASSUMED_BLUEPRINT } from '@/modules/industry/domain/plan/resolve';
import { PLAN_ACTIVITIES } from '@/modules/industry/domain/plan/state';
import { REFINERY } from '@/modules/industry/domain/plan/flow';
import { rowAmounts, type PlanSort } from '@/modules/industry/domain/plan/tableRow';
import { buildFlatRows, buildTreeRows, type RowScore } from '@/modules/industry/domain/plan/tree';
import '@/modules/industry/ui/blueprint/blueprint.css';
import { keepOnBack } from '@/shared/back/pageMemory';

const i18n = useI18n();
const route = useRoute();
const router = useRouter();
const lang = computed(() => useLanguageStore().getNameLang());
const data = usePlan();
provide(BLUEPRINT_ICON, data.blueprintIconOf);
const { store, profiles, nameOf, summary, run, busy } = data;
/** 换了一份计划、还没算完时，不拿上一份的结果顶着 */
const plan = computed(() => (data.planId.value === store.activeId ? data.plan.value : undefined));
const execution = usePlanRun(data);

// ---- 要求完工的时间，和别的计划抢槽位 ----
const conflicts = usePlanConflicts(data);
const { conflicts: slotConflicts } = conflicts;
const { titleOf: stepTitle, clock } = useStepText(data, nameOf);
const planTitle = usePlanTitle(nameOf);
const timingOf = (typeID: number) => (data.planId.value === store.activeId ? data.timings.value?.targets.find((entry) => entry.typeID === typeID) : undefined);
/** 卡住的步骤可能分成好几个任务，只写活动和物品 */
const blockedStep = ({ blocker }: TargetTiming) =>
  !blocker ? '' : blocker.step.job ? `${i18n.t(`plan.activity.${blocker.step.job.kind}`)} ${nameOf(jobItem(blocker.step.job))}` : stepTitle(blocker.step);
const firstConflict = computed(() => {
  const first = slotConflicts.value[0];
  return (
    first && {
      plans: store.plans.filter((entry) => first.planIds.includes(entry.id)).map(planTitle).join(', '),
      member: data.members.value.find((member) => member.id === first.memberId)?.name ?? '—',
      pool: i18n.t(`plan.crew.pool.${first.pool}`),
      from: clock(first.start),
      to: clock(first.end),
      n: first.short,
    }
  );
});
/** 排程图上标出要求完工的时间 */
const dues = computed(() =>
  (data.timings.value?.targets ?? []).flatMap((entry) =>
    entry.due === undefined || entry.done ? [] : [{ typeID: entry.typeID, at: Math.max(0, (entry.due - data.timings.value!.now) / 1000), label: `${nameOf(entry.typeID)} · ${i18n.t('plan.goal.due')} ${clock(entry.due)}`, late: !!entry.late }],
  ),
);

// ---- 加入目标 ----
const pending = ref<number | null>(null);
const quantity = ref(1);
const pickable = (row: SdeSearchRow) => data.book.value.has(row[0]);
const onPick = (row: SdeSearchRow) => {
  pending.value = row[0];
};
const pendingCopy = computed(() => !!pending.value && data.book.value.get(pending.value)?.kind === 'blueprint');
const addTarget = () => {
  if (!pending.value) return;
  store.addTarget(pending.value, quantity.value);
  pending.value = null;
};

/** 手填一张蓝图的 ME / TE；不给值就恢复成蓝图库或默认值 */
const setBlueprint = (blueprintTypeID: number, value: { me: number; te: number } | undefined) => {
  if (!value) return store.removeBlueprint(blueprintTypeID);
  const owned = data.owned.libraryOf(blueprintTypeID);
  store.upsertBlueprints([
    { blueprintTypeID, ...value, original: owned?.original ?? true, runs: owned && !owned.original ? owned.ownedRuns : 1 },
  ]);
};

/** 图纸来源；T2 选发明或买拷贝时，发明设置跟着改 */
const setSource = (typeID: number, patch: Partial<BlueprintPrefs>) => {
  store.setBlueprintPrefs(typeID, patch);
  if (patch.way === 'invent') store.setInventionPrefs(typeID, { t2: 'invent' });
  if (patch.way === 'buyCopy' && data.book.value.get(typeID)?.invention) store.setInventionPrefs(typeID, { t2: 'buy' });
};

// 从物品详情页或工业页带参数进来：?add=<typeID>&qty=<n>
const applyQuery = () => {
  if (!store.ready || !data.bookReady.value) return;
  const query = parsePlanQuery(route.query);
  if (!query.add) return;
  const recipe = data.book.value.get(query.add);
  if (recipe) store.addTarget(query.add, query.quantity ?? 1);
  if (recipe && query.carry) {
    store.useSiteFacilities();
    // 和计划现在用的不一样才记下来；T2 的蓝图由发明决定，不覆盖
    const { me, te } = query.carry;
    const owned = data.owned.libraryOf(recipe.blueprintTypeID);
    const current = owned ?? DEFAULT_ASSUMED_BLUEPRINT;
    if (recipe.kind === 'manufacturing' && !recipe.invention && me !== undefined && te !== undefined && (me !== current.me || te !== current.te)) {
      setBlueprint(recipe.blueprintTypeID, { me, te });
    }
  }
  void router.replace({ name: 'industry-plan' });
};
watch([() => store.ready, data.bookReady, () => route.query], applyQuery, { immediate: true });

// ---- 树 ----
// 默认收起：只展开目标，和用户点了「造」或自己展开过的物品
const EXPANDED_KEY = 'plan-expanded-v1';
const readExpanded = (): Set<number> => {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '[]');
    return new Set(Array.isArray(ids) ? ids.filter((id): id is number => Number.isInteger(id)) : []);
  } catch {
    return new Set();
  }
};
const expanded = ref(readExpanded());
const closedTargets = ref(new Set<number>());
keepOnBack('plan.closed', closedTargets);
watch(expanded, (ids) => {
  try {
    localStorage.setItem(EXPANDED_KEY, JSON.stringify([...ids]));
  } catch {
    // 忽略存储错误
  }
});
const targetIds = computed(() => new Set(store.state.targets.map((target) => target.typeID)));
const buildIds = computed(() => (plan.value ? [...plan.value.nodes.values()].filter((node) => node.method === 'build').map((node) => node.typeID) : []));
const collapsed = computed(
  () => new Set([...buildIds.value.filter((id) => (targetIds.value.has(id) ? closedTargets.value.has(id) : !expanded.value.has(id))), ...(closedTargets.value.has(REFINERY) ? [REFINERY] : [])]),
);
const withId = (ids: ReadonlySet<number>, typeID: number, on: boolean) => {
  const next = new Set(ids);
  if (on) next.add(typeID);
  else next.delete(typeID);
  return next;
};
const toggle = (typeID: number) => {
  if (typeID === REFINERY || targetIds.value.has(typeID)) closedTargets.value = withId(closedTargets.value, typeID, !closedTargets.value.has(typeID));
  else expanded.value = withId(expanded.value, typeID, !expanded.value.has(typeID));
};
const setMethod = (typeID: number, method: 'buy' | 'build') => {
  store.setMethod(typeID, method);
  const recipe = data.book.value.get(typeID);
  if (recipe?.kind === 'planetary') {
    store.setSelfSource(typeID, undefined);
    // 自己产 P1，原材料就是自己采的
    if (method === 'build') for (const { typeID: input } of recipe.materials) if (data.supplies.value.get(input) === 'pi' && !store.state.selfSources[input]) store.setSelfSource(input, newSelfSource('pi'));
  }
  expanded.value = withId(expanded.value, typeID, method === 'build');
};
const expandAll = () => {
  closedTargets.value = new Set();
  expanded.value = new Set(buildIds.value);
};
const collapseAll = () => {
  closedTargets.value = new Set([REFINERY]);
  expanded.value = new Set();
};
const onlyDisagree = ref(false);
// 同一份计划的几种看法，选中的物品和来源选择共用；偏好存在本机，窄屏放不下横向的树，改用表格
const VIEWS = ['flow', 'list', 'cost', 'gantt', 'capital'] as const;
type View = (typeof VIEWS)[number];
const VIEW_KEY = 'plan-view-v1';
const readView = (): View => {
  try {
    return VIEWS.find((name) => name === localStorage.getItem(VIEW_KEY)) ?? 'flow';
  } catch {
    return 'flow';
  }
};
const view = ref<View>(readView());
/** 各视图共用的选中物品 */
const focus = ref<number>();
watch(plan, (next) => {
  if (focus.value !== undefined && next && !next.nodes.has(focus.value)) focus.value = undefined;
});
watch(view, (value) => {
  // 精炼和矿只有树状图里能选中
  if (focus.value !== undefined && focus.value < 0) focus.value = undefined;
  try {
    localStorage.setItem(VIEW_KEY, value);
  } catch {
    // 忽略存储错误
  }
});
const sort = ref<PlanSort>();
const flat = ref(false);
keepOnBack('plan.onlyDisagree', onlyDisagree);
keepOnBack('plan.focus', focus);
keepOnBack('plan.sort', sort);
keepOnBack('plan.flat', flat);
const shareOf = (typeID: number, quantity: number): number | undefined => {
  const total = data.breakdown.value ? data.summary.value?.goodsCost : undefined;
  const share = total ? (data.breakdown.value!.unit(typeID) * quantity) / total : Number.NaN;
  return Number.isFinite(share) ? share : undefined;
};
/** 一件成品的成本；已经做完、不在计划里的没有 */
const unitCost = (typeID: number) => (plan.value?.nodes.has(typeID) ? (data.breakdown.value?.unit(typeID) ?? Number.NaN) : Number.NaN);
/** 不看自定义售价时，这个成品按多少钱卖 */
const listed = (typeID: number): PricedItem | undefined => {
  const contract = data.copyPrices.value.get(typeID);
  if (contract !== undefined) return { price: contract, origin: 'contract' };
  return data.copyGoals.value.has(typeID) ? undefined : data.industryPrices.items.products.value.get(typeID);
};
const score = computed<RowScore | undefined>(() => {
  if (sort.value === 'share') return shareOf;
  if (sort.value !== 'diff') return undefined;
  // 差额大的在前，不论哪一边更省
  return (typeID, quantity) => {
    const node = plan.value?.nodes.get(typeID);
    const diff = node && rowAmounts(node, quantity, data.compares.value.get(typeID), data.paidPrices.value.get(typeID)).diff;
    return diff === undefined ? undefined : Math.abs(diff);
  };
});
const allRows = computed(() => {
  if (!plan.value) return [];
  return flat.value ? buildFlatRows(plan.value, score.value) : buildTreeRows(plan.value, collapsed.value, score.value);
});
const rows = computed(() =>
  onlyDisagree.value
    ? allRows.value.filter((row) => !row.merged && data.disagreements.value.has(row.typeID))
    : allRows.value,
);
// 一次换掉所有组件的来源后，只留第一层，要看哪一支再展开
const adopt = () => {
  const optimal = data.optimal.value;
  // 还在算时手上的方案是按改之前的条件挑的
  if (!optimal || busy.value) return;
  store.adoptOptimum(optimal.methods, optimal.inventions);
  collapseAll();
};
/** 要看整份计划时间的目标，要先看过对比再采用 */
const byCapital = computed(() => isTimedObjective(store.state.objective));
const perHour = computed(() => data.summary.value && iskPerHour(data.summary.value.profit, data.gantt.value?.delivered));
const openTab = (name: (typeof TABS)[number]) => {
  tab.value = name;
  void nextTick(() => document.querySelector('.plan-tabs')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
};
/** 所有流程一起换 */
const setAll = (choice: ProcessChoice) => {
  void data.chooseSources(
    data.processes.value.map((entry) => entry.process),
    choice,
  );
  collapseAll();
};
const allAre = (choice: ProcessChoice) => data.processes.value.every((entry) => entry.status === choice);
/** 目标就是花钱最少时，按钮把所有流程都按省钱的来；别的目标只换推荐的组件 */
const simplyCheapest = computed(() => store.state.objective === 'minCost' && !store.state.jobHourValue);
const anyBuilt = computed(() => buildIds.value.some((typeID) => !targetIds.value.has(typeID)));
/** 用了库存抵扣：树上能看出哪些材料不够 */
const stockOn = computed(() => store.state.stock.enabled || store.state.crew.countRunning || !!data.pile.value);

// ---- 标签与抽屉 ----
const TABS = ['shopping', 'supply', 'refine', 'freight', 'jobs', 'crew', 'optimize', 'facilities', 'profiles', 'batches', 'stockpile', 'library'] as const;
const tab = ref<(typeof TABS)[number]>('shopping');
keepOnBack('plan.tab', tab);
/** 内容跟着计划重算的标签；优化自己有转圈，其余的是设置 */
const COMPUTED_TABS: readonly (typeof TABS)[number][] = ['shopping', 'supply', 'refine', 'freight', 'jobs', 'batches'];
const working = computed(() => busy.value || data.choosing.value);

// 从星图带回路线：?key=<哪一段路>&from=&to=&…，等星系数据下载好再采用
const routeNote = ref<{ ok: boolean; key: string }>();
watch(
  [() => store.ready, data.freightData.systems, data.freightData.legs, () => route.query],
  ([ready, systems, legs, query]) => {
    const offer = parseRouteOffer(query);
    if (!offer || !ready || !systems.size) return;
    const leg = legs.find((entry) => entry.key === offer.key);
    const goal = leg && systems.get(leg.to);
    const patch = leg && goal ? applyOffer(leg, store.state.freight.legs[leg.key] ?? defaultLeg(), offer, canJumpTo(goal)) : undefined;
    if (patch) store.setLeg(offer.key, patch);
    routeNote.value = { ok: !!patch, key: offer.key };
    tab.value = 'freight';
    void router.replace({ name: 'industry-plan' });
  },
  { immediate: true },
);

// 从行星开发等工具带回来的结果：?supply=<typeID>&via=&rate=…，先回到原来那份计划，算好了再采用
/** 地址要等一会儿才清掉，这期间计划重算不能再采用一次 */
let takenOffer: unknown;
const supplyNote = ref<{ ok: boolean; typeID: number; ore?: boolean; levels?: boolean }>();
watch(
  [() => store.ready, plan, () => route.query],
  async ([ready, current, query]) => {
    const offer = parseSupplyOffer(query);
    if (!offer || !ready || query === takenOffer || (!current && store.state.targets.length)) return;
    if (offer.plan && offer.plan !== store.activeId && store.plans.some((entry) => entry.id === offer.plan)) {
      await store.openPlan(offer.plan);
      return;
    }
    takenOffer = query;
    const here = !!current && (!offer.plan || offer.plan === store.activeId);
    const graph = data.planetary.graph.value;
    const levels = offer.make && graph?.byOutput.has(offer.typeID) ? offer.make : undefined;
    const ok = here && (offer.ore || (levels ? current.nodes.has(offer.typeID) : current.leaves.has(offer.typeID)));
    if (ok && offer.ore) {
      store.setMinedOre(offer.typeID, offer.perHour);
      // 只精炼选中的材料时，把这种矿能出的也加上，不然用不上它
      const { enabled, items } = store.state.refining;
      const gives = data.refinery.ores.value.find((ore) => ore.typeID === offer.typeID)?.materials.map((material) => material.materialTypeID) ?? [];
      store.setRefining({ enabled: true, items: enabled && items ? [...new Set([...items, ...gives.filter((id) => current.leaves.has(id))])] : undefined });
    } else if (ok && levels) {
      // 每一级都带回来了：在计划里展开，不当作一个整体
      const below = planetaryBelow(graph!, offer.typeID);
      const chosen = levels.filter((id) => below.has(id));
      store.setPlanetary(
        below,
        [...(targetIds.value.has(offer.typeID) ? [] : [offer.typeID]), ...chosen.filter((id) => graph!.byOutput.has(id))],
        chosen.filter((id) => !graph!.byOutput.has(id)),
      );
    } else if (ok) {
      const { via, perHour, spend, planets } = offer;
      store.setSelfSource(offer.typeID, { ...(store.state.selfSources[offer.typeID] ?? newSelfSource()), via, perHour, spend, planets });
    }
    supplyNote.value = { ok, typeID: offer.typeID, ore: ok && offer.ore, levels: !!levels };
    tab.value = ok && offer.ore ? 'refine' : 'supply';
    void router.replace({ name: 'industry-plan' });
  },
  { immediate: true },
);

// 从发明、复制、反应页带回来的选择：?choose=<typeID>[&plan=|&qty=]&t1=&decryptor=&build=
const choiceNote = ref<{ ok: boolean; typeID: number; levels?: { me: number; te: number } }>();
watch(
  [() => store.ready, data.bookReady, plan, () => route.query],
  async ([ready, bookReady, current, query]) => {
    const choice = parseChoice(query);
    if (!choice || !ready || !bookReady || query === takenOffer) return;
    if (choice.plan && choice.plan !== store.activeId && store.plans.some((entry) => entry.id === choice.plan)) {
      await store.openPlan(choice.plan);
      return;
    }
    // 加成新目标的不用等计划算好；改已有组件的要先看它还在不在
    if (!choice.quantity && !current && store.state.targets.length) return;
    takenOffer = query;
    const { typeID, quantity: count, invention, build, levels, runs } = choice;
    const recipe = data.book.value.get(typeID);
    const ok = !!recipe && (count ? true : choice.plan === store.activeId && !!current?.nodes.has(typeID));
    if (ok) {
      if (count) {
        store.addTarget(typeID, count);
        store.useSiteFacilities();
      }
      for (const id of build ?? []) if (data.book.value.has(id)) store.setMethod(id, 'build');
      if (invention && recipe.invention) store.setInventionPrefs(typeID, { t2: 'invent', ...invention });
      if (recipe.kind === 'blueprint' && !recipe.invention) store.setBlueprintPrefs(typeID, { ...levels, ...(runs ? { runs } : {}) });
      if (levels && recipe.kind === 'manufacturing') setBlueprint(recipe.blueprintTypeID, levels);
    }
    choiceNote.value = { ok, typeID, levels: recipe?.kind === 'manufacturing' ? levels : undefined };
    void router.replace({ name: 'industry-plan' });
  },
  { immediate: true },
);
const setSupply = (typeID: number, own: boolean) => store.setSelfSource(typeID, own ? newSelfSource(data.supplies.value.get(typeID)) : undefined);

// 配方要求的技能：自定义角色档案里可以单独设等级
const relevantSkills = computed(() => {
  const ids = new Set<number>();
  for (const recipe of data.book.value.values()) {
    for (const skill of recipe.requiredSkills ?? []) ids.add(skill.typeID);
    for (const skill of recipe.invention?.requiredSkills ?? []) ids.add(skill.typeID);
  }
  return ids;
});
const slotSkillIds = computed(() =>
  Object.values(data.crew.slotIds.value).filter((id): id is number => id !== undefined),
);

// 库存抵扣省下的钱（按材料价）和涉及的物品数
const stockUsed = computed(() =>
  plan.value ? [...plan.value.nodes.values()].filter((node) => node.fromStock > 0) : [],
);
const stockValue = computed(() => {
  if (data.unpriced.value) return undefined;
  let total = 0;
  for (const node of stockUsed.value)
    total += node.fromStock * (data.materialPrices.value.get(node.typeID) ?? Number.NaN);
  return Number.isFinite(total) ? total : undefined;
});
/** 用掉的囤货当初花了多少，不用它、现在卖掉能拿多少 */
const pileValue = computed(() => {
  const { pile } = data;
  if (!pile.value || data.unpriced.value) return undefined;
  const share = 1 - data.fees.rates.value.salesTax - (data.fees.brokerApplies.value ? data.fees.rates.value.brokerFee : 0);
  const total = { cost: 0, sell: 0 };
  for (const [typeID, quantity] of pileTotal(pile.value)) {
    total.cost += quantity * pile.value.unit.get(typeID)!;
    total.sell += quantity * (data.productPrices.value.get(typeID) ?? Number.NaN) * share;
  }
  return total;
});
const facilityDrawer = ref(false);
const profileDrawer = ref(false);
const profileTab = ref<'character' | 'price'>('character');

const systemNames = ref(new Map<number, SdeSystemSearchRow>());
watch(
  () => [...profiles.facilities.map((facility) => facility.systemID), ...PLAN_ACTIVITIES.map((activity) => data.facilityOf(activity).systemID)],
  async (ids) => {
    for (const id of new Set(ids)) {
      if (systemNames.value.has(id)) continue;
      const row = await getSystemRow(id).catch(() => undefined);
      if (row)
        systemNames.value = new Map(systemNames.value).set(id, row);
    }
  },
  { immediate: true },
);
const usedFacilities = computed(() => ({
  manufacturing: data.facilityOf('manufacturing'),
  reaction: data.facilityOf('reaction'),
  invention: data.facilityOf('invention'),
  copying: data.facilityOf('copying'),
}));
const systemName = (id: number) => {
  const row = systemNames.value.get(id);
  return row ? systemRowName(row, lang.value) : '';
};
// ---- 窄屏：汇总固定在底部 ----
const narrow = ref(false);
/** 执行到没有新任务要安排时，只剩资金可看 */
const nothingLeft = computed(() => !plan.value?.targets.length);
const shownView = computed<View>(() => (nothingLeft.value ? 'capital' : narrow.value && view.value === 'flow' ? 'list' : view.value));
const viewOptions = computed(() => VIEWS.filter((name) => (nothingLeft.value ? name === 'capital' : !narrow.value || name !== 'flow')));
const summaryDrawer = ref(false);
const views = ref<HTMLElement>();
const openCosts = () => {
  summaryDrawer.value = false;
  view.value = 'cost';
  views.value?.scrollIntoView({ block: 'start', behavior: 'smooth' });
};
const openRefining = () => {
  tab.value = 'refine';
  void nextTick(() => document.querySelector('.plan-tabs')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
};
let media: MediaQueryList | undefined;
const onMedia = () => (narrow.value = !!media?.matches);
onMounted(() => {
  media = window.matchMedia('(max-width: 900px)');
  onMedia();
  media.addEventListener('change', onMedia);
});
onBeforeUnmount(() => media?.removeEventListener('change', onMedia));
</script>

<template>
  <section class="panel plan-page">
    <header class="panel-head">
      <div class="bp-titles">
        <PlanChainNav />
        <span class="panel-kicker">{{ i18n.t('plan.kicker') }}</span>
        <h1>{{ i18n.t('plan.title') }}<HelpHint :label="$t('help.about')">{{ i18n.t('plan.subtitle') }}</HelpHint></h1>
      </div>
    </header>

    <div class="panel-body bp-body" :aria-busy="busy">
      <span class="sr-only" role="status">{{ working ? i18n.t('plan.busy') : '' }}</span>
      <n-alert v-if="data.bookError.value" type="error" :title="i18n.t('types.loadFailed')">{{
        data.bookError.value
      }}</n-alert>

      <PlanSwitcher v-if="store.ready" :name-of="nameOf" />
      <PlanRun v-if="run" :key="store.activeId" :data="data" :execution="execution" :name-of="nameOf" />

      <div class="bp-row plan-add">
        <label class="bp-field plan-picker">
          <span>{{ i18n.t('plan.add.product') }}</span>
          <TypePicker
            :value="pending"
            :placeholder="i18n.t('plan.add.placeholder')"
            :filter="pickable"
            :limit="400"
            @select="onPick"
          />
        </label>
        <label class="bp-field">
          <span>{{ i18n.t(pendingCopy ? 'plan.copy.count' : 'plan.add.quantity') }}</span>
          <n-input-number
            v-model:value="quantity"
            :min="1"
            :precision="0"
            size="small"
            style="width: 120px"
          />
        </label>
        <n-button type="primary" size="small" :disabled="!pending" @click="addTarget">{{
          i18n.t('plan.add.button')
        }}</n-button>
        <span class="plan-spacer" />
        <n-button size="small" quaternary :disabled="!store.state.targets.length" @click="store.clearTargets()">{{
          i18n.t('plan.tools.clear')
        }}</n-button>
      </div>

      <ul v-if="store.state.targets.length" class="plan-targets busy-values" :class="{ 'is-busy': working }">
        <li v-for="target in store.state.targets" :key="target.typeID">
          <TypeLabel :type-id="target.typeID" :name="nameOf(target.typeID)" />
          <span v-if="data.copyGoals.value.has(target.typeID)" class="plan-target-price" :title="i18n.t('plan.copy.saleNote')">{{ i18n.t('plan.copy.goal', data.copyGoals.value.get(target.typeID)!) }}</span>
          <n-input-number
            :value="target.quantity"
            :min="1"
            :precision="0"
            size="tiny"
            style="width: 100px"
            @update:value="(v: number | null) => store.setTargetQuantity(target.typeID, v ?? 1)"
          />
          <span class="plan-target-price">
            {{ i18n.t('plan.noSell.unit') }} <span class="busy-num plan-target-cost"><PriceText inline :value="unitCost(target.typeID)" /></span>
          </span>
          <span class="plan-target-price">
            {{ i18n.t('plan.cost.gross') }}
            <PriceCell
              :type-id="target.typeID"
              :name="nameOf(target.typeID)"
              :item="listed(target.typeID)"
              :loading="data.pricesLoading.value"
              sale
              :custom="store.state.salePrices[target.typeID]"
              @custom="(price) => store.setSalePrice(target.typeID, price)"
            />
            <small v-if="data.copyPrices.value.has(target.typeID) && store.state.salePrices[target.typeID] === undefined">{{ i18n.t('plan.copy.asked') }}</small>
            <template v-if="store.state.salePrices[target.typeID] !== undefined">
              <span v-if="listed(target.typeID)">{{ i18n.t(`prices.origin.${listed(target.typeID)!.origin}`) }} <PriceText inline :value="listed(target.typeID)!.price" /></span>
              <n-button size="tiny" quaternary @click="store.setSalePrice(target.typeID)">{{ i18n.t('prices.restore') }}</n-button>
            </template>
          </span>
          <n-button
            size="tiny"
            quaternary
            :aria-label="i18n.t('plan.add.remove')"
            @click="store.removeTarget(target.typeID)"
            >✕</n-button
          >
          <PlanTargetGoal
            :goal="store.state.goals[target.typeID]"
            :timing="timingOf(target.typeID)"
            :ranked="store.state.targets.length > 1"
            :name="nameOf(target.typeID)"
            :clock="clock"
            :step-name="blockedStep"
            @change="(patch) => store.setGoal(target.typeID, patch)"
          />
        </li>
      </ul>

      <p v-if="Object.keys(store.state.goals).length" class="bp-note">{{ $t('help.calc') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.goal.note') }}{{ run && !run.finishedAt ? i18n.t('plan.goal.running') : '' }}</HelpHint></p>
      <n-alert v-if="firstConflict" type="warning" :bordered="false">
        {{ i18n.t('plan.conflict.alert', firstConflict) }}
        <n-button size="tiny" @click="openTab('crew')">{{ i18n.t('plan.conflict.view', { n: slotConflicts.length }) }}</n-button>
      </n-alert>
      <n-alert v-if="choiceNote" :type="choiceNote.ok ? 'success' : 'warning'" :bordered="false" closable @close="choiceNote = undefined">{{
        i18n.t(!choiceNote.ok ? 'plan.choice.mismatch' : choiceNote.levels ? 'plan.choice.researched' : 'plan.choice.applied', { name: nameOf(choiceNote.typeID), ...choiceNote.levels })
      }}</n-alert>
      <n-skeleton v-if="!data.bookReady.value && !data.bookError.value" text :repeat="4" />
      <p v-else-if="!store.state.targets.length" class="bp-note plan-empty">
        {{ i18n.t('plan.empty') }}
      </p>

      <template v-else-if="plan && summary">
        <div v-if="!run" class="bp-row plan-start">
          <n-button type="primary" :disabled="!execution.canStart.value" @click="execution.start()">{{ i18n.t('plan.run.start') }}</n-button>
          <span class="bp-note">{{ i18n.t('plan.run.startNote') }}</span>
        </div>
        <p v-else-if="!run.finishedAt" class="bp-note">{{ i18n.t(plan.targets.length ? 'plan.run.rest' : 'plan.run.restNone') }}</p>
        <PlanSummary
          v-if="!narrow && !run"
          :plan="plan"
          :summary="summary"
          :name-of="nameOf"
          :prices-loading="data.unpriced.value"
          :busy="working"
          :schedule="data.assignment.value"
          :stock="pileValue"
          :own="supplyTotals(plan, data.refining.value)"
          :steps="data.steps.value"
          :margin="store.state.targetMargin"
          :delivered="data.gantt.value?.delivered"
          :gaps="data.skillGaps.value"
          @costs="openCosts"
          @margin="store.setTargetMargin"
          @skills="openTab('crew')"
        />
        <div v-if="plan.targets.length || run" ref="views" class="plan-left">
          <n-radio-group :value="shownView" size="small" class="plan-views" :aria-label="i18n.t('plan.views.label')" @update:value="(value: View) => (view = value)">
            <n-radio-button v-for="name in viewOptions" :key="name" :value="name">{{ i18n.t(`plan.views.${name}`) }}</n-radio-button>
          </n-radio-group>
          <div v-if="shownView !== 'capital'" class="bp-row plan-tools">
            <n-button v-if="simplyCheapest && data.processes.value.length" size="small" type="primary" :disabled="busy || data.choosing.value || data.pricesLoading.value || allAre('cheapest')" @click="setAll('cheapest')">{{ i18n.t('plan.tools.cheapest') }}</n-button>
            <n-button v-else-if="!simplyCheapest" size="small" type="primary" :disabled="!byCapital && (busy || !data.optimal.value || data.disagreements.value.size === 0)" @click="byCapital ? openTab('optimize') : adopt()">{{
              i18n.t(byCapital ? 'plan.opt.compare' : 'plan.opt.adopt')
            }}</n-button>
            <n-button v-if="data.processes.value.length" size="small" :disabled="data.choosing.value || allAre('buy')" @click="setAll('buy')">{{ i18n.t('plan.tools.allBuy') }}</n-button>
            <n-button v-if="data.processes.value.length" size="small" :disabled="data.choosing.value || allAre('build')" @click="setAll('build')">{{ i18n.t('plan.tools.allBuild') }}</n-button>
            <n-button v-if="store.previous" size="small" @click="store.undoMethods()">{{ i18n.t('plan.tools.undo') }}</n-button>
            <span class="plan-spacer" />
            <n-checkbox v-if="shownView === 'list'" v-model:checked="flat" size="small">{{ i18n.t('plan.table.flat') }}</n-checkbox>
            <template v-if="anyBuilt && (shownView === 'flow' || (shownView === 'list' && !flat))">
              <n-button size="small" quaternary @click="expandAll">{{ i18n.t('plan.tools.expandAll') }}</n-button>
              <n-button size="small" quaternary @click="collapseAll">{{ i18n.t('plan.tools.collapseAll') }}</n-button>
            </template>
          </div>
          <PlanProcesses v-if="shownView !== 'capital'" :data="data" :name-of="nameOf" />
          <BusyArea :busy="working">
          <PlanFlow
            v-if="shownView === 'flow'"
            v-model:focus="focus"
            :plan="plan"
            :collapsed="collapsed"
            :units="data.costs.value?.units"
            :prices="data.paidPrices.value"
            :refined="data.refining.value"
            :market="data.itemFreight.value?.size ? undefined : data.materialPrices.value"
            :refinable="data.refinery.refinable.value"
            :is-refined="data.isRefined"
            :name-of="nameOf"
            :prices-loading="data.unpriced.value"
            :compares="data.compares.value"
            :evaluations="data.optimal.value?.evaluations"
            :inventions="store.state.inventions"
            :priced="data.inventions.value"
            :blueprints="store.state.blueprints"
            :owned-of="data.owned.libraryOf"
            :decryptors="data.pricedDecryptors.value"
            :env="data.env.value"
            :stock-on="stockOn"
            :freight="data.itemFreight.value"
            :supplies="data.supplies.value"
            :leg-of="data.edgeLeg"
            :system-name="data.freightData.systemName"
            :only="onlyDisagree ? data.disagreements.value : undefined"
            @method="setMethod"
            @supply="setSupply"
            @refine="data.setRefined"
            @details="openRefining"
            @blueprint="setBlueprint"
            @invention="(typeID, patch) => store.setInventionPrefs(typeID, patch)"
            @source="setSource"
            @toggle="toggle"
          />
          <PlanTree
            v-else-if="shownView === 'list'"
            v-model:focus="focus"
            v-model:sort="sort"
            :supplies="data.supplies.value"
            :share-of="shareOf"
            :freight="data.itemFreight.value"
            :rows="rows"
            :compares="data.compares.value"
            :units="data.costs.value?.units"
            :prices="data.paidPrices.value"
            :refined="data.refining.value"
            :market="data.itemFreight.value?.size ? undefined : data.materialPrices.value"
            :refinable="data.refinery.refinable.value"
            :is-refined="data.isRefined"
            :name-of="nameOf"
            :prices-loading="data.unpriced.value"
            :evaluations="data.optimal.value?.evaluations"
            :inventions="store.state.inventions"
            :priced="data.inventions.value"
            :blueprints="store.state.blueprints"
            :owned-of="data.owned.libraryOf"
            :decryptors="data.pricedDecryptors.value"
            :env="data.env.value"
            @method="setMethod"
            @supply="setSupply"
            @refine="data.setRefined"
            @details="openRefining"
            @blueprint="setBlueprint"
            @invention="(typeID, patch) => store.setInventionPrefs(typeID, patch)"
            @source="setSource"
            @toggle="toggle"
          />
          <PlanCost
            v-else-if="shownView === 'cost'"
            v-model:focus="focus"
            :plan="plan"
            :breakdown="data.breakdown.value"
            :steps="data.steps.value"
            :name-of="nameOf"
          >
            <PlanSavings v-if="!run" :data="data" :name-of="nameOf" />
          </PlanCost>
          <PlanCapital
            v-else-if="shownView === 'capital'"
            :sell-days="store.state.sellDays"
            :buy-every="store.state.buyEvery"
            @update:buy-every="(days) => store.setBuyEvery(days)"
            :capital="data.capital.value"
            :loading="data.unpriced.value"
            :now="run && !run.finishedAt ? data.now.value : undefined"
            @update:sell-days="(days) => store.setSellDays(days)"
          />
          <PlanGantt v-else v-model:focus="focus" :dues="dues" :capital="data.capital.value" :now="run ? data.now.value : 0" :gantt="data.gantt.value" :members="data.members.value" :name-of="nameOf" :legs="data.freight.value?.legs ?? []" :planets="data.planetaryTime.value" :system-name="data.freightData.systemName" />
          </BusyArea>
          <p v-if="shownView === 'list'" class="bp-note">{{ $t('help.calc') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.tree.compareNote') }}</HelpHint></p>
        </div>
      </template>

      <div v-else-if="busy" class="plan-busy-first" aria-hidden="true"><i class="busy-ring" /></div>

      <template v-if="plan && summary">
        <div class="eve-tabs plan-tabs" role="tablist">
          <button
            v-for="name in TABS"
            :key="name"
            type="button"
            role="tab"
            class="eve-tab"
            :class="{ 'is-active': tab === name }"
            :aria-selected="tab === name"
            @click="tab = name"
          >
            {{ i18n.t(`plan.tabs.${name}`) }}
          </button>
        </div>
        <BusyArea :busy="working && COMPUTED_TABS.includes(tab)">
        <section v-if="tab === 'jobs'">
          <JobTable
            :plan="plan"
            :name-of="nameOf"
            :assignment="data.assignment.value"
            :members="data.members.value"
            :manual="store.state.crew.manual"
            @assign="(key, id) => store.setJobMember(key, id)"
            @clear="store.clearJobMembers()"
          />
        </section>
        <section v-show="tab === 'crew'">
          <PlanCrew :data="data" :name-of="nameOf" @manage="((profileTab = 'character'), (profileDrawer = true))" />
          <PlanConflicts :data="data" :found="conflicts" :name-of="nameOf" />
        </section>
        <section v-show="tab === 'optimize'">
          <PlanOptimizeBar
            :objective="store.state.objective"
            :job-hour-value="store.state.jobHourValue"
            :plan="plan"
            :summary="summary"
            :optimal="data.optimal.value"
            :optimal-summary="data.optimalSummary.value"
            :disagreements="data.disagreements.value.size"
            :only-disagree="onlyDisagree"
            :unpriced="data.unpriced.value"
            :loading="working || data.pricesLoading.value || (!byCapital && !data.optimal.value && !(data.unsold.value && needsSalePrice(store.state.objective)))"
            :current-capital="data.currentCapital.value?.found"
            :optimal-capital="data.optimalCapital.value"
            :running="!!run"
            :searching="data.capitalSearch.searching.value"
            :tried="data.capitalSearch.result.value?.tried ?? data.capitalSearch.tried.value"
            :best="data.capitalSearch.result.value?.trial.score"
            :stopped="!!data.capitalSearch.result.value?.stopped"
            :min-profit="store.state.minProfit"
            :budget="store.state.budget"
            :buy-every="store.state.buyEvery"
            :can-undo="!!store.previous"
            @undo="store.undoMethods()"
            @limits="(value) => store.setCapitalLimits(value)"
            @buy-every="(days) => store.setBuyEvery(days)"
            :name-of="nameOf"
            @objective="(value) => store.setObjective(value)"
            @slot="(value) => store.setJobHourValue(value)"
            @adopt="adopt"
            @filter="(value) => (onlyDisagree = value)"
          />
        </section>
        <section v-if="tab === 'batches'" class="bp-body">
          <PlanScale :data="data" />
          <PlanBatches
            :surplus="data.surplus.value"
            :costs="data.costs.value?.surplus"
            :lasts="surplusLasts(plan)"
            :rounds="store.state.crew.rounds"
            :carry="store.state.crew.carry"
            :preview="data.roundsPreview.value"
            :name-of="nameOf"
            :prices="data.materialPrices.value"
            :prices-loading="data.unpriced.value"
            @rounds="(value) => store.setRounds(value)"
            @carry="(value) => store.setCarry(value)"
          />
        </section>
        <section v-show="tab === 'shopping'">
          <PlanBom :data="data" :name-of="nameOf" />
        </section>
        <section v-if="tab === 'supply'">
          <n-alert v-if="supplyNote && !supplyNote.ore" :type="supplyNote.ok ? 'success' : 'warning'" :bordered="false" closable @close="supplyNote = undefined">{{
            i18n.t(supplyNote.ok ? (supplyNote.levels ? 'plan.supply.levels' : 'plan.supply.applied') : 'plan.supply.mismatch', { name: nameOf(supplyNote.typeID) })
          }}</n-alert>
          <PlanPlanetary :data="data" :name-of="nameOf" />
          <PlanSupply :data="data" :name-of="nameOf" />
        </section>
        <section v-if="tab === 'refine'">
          <n-alert v-if="supplyNote?.ore" type="success" :bordered="false" closable @close="supplyNote = undefined">{{
            i18n.t('plan.refine.mineApplied', { name: nameOf(supplyNote.typeID) })
          }}</n-alert>
          <PlanRefining :data="data" :name-of="nameOf" />
        </section>
        <section v-if="tab === 'freight'">
          <n-alert v-if="routeNote" :type="routeNote.ok ? 'success' : 'warning'" :bordered="false" closable @close="routeNote = undefined">{{
            i18n.t(routeNote.ok ? 'plan.freight.applied' : 'plan.freight.mismatch')
          }}</n-alert>
          <PlanFreight :data="data" :name-of="nameOf" :active="routeNote?.ok ? routeNote.key : undefined" />
        </section>
        <section v-show="tab === 'facilities'">
          <FacilityPanel
            :facilities="profiles.facilities"
            :selected="store.state.facilities"
            :used="usedFacilities"
            :loaded="data.loaded.value"
            :system-name="systemName"
            @select="(activity, id) => store.setFacility(activity, id)"
            @manage="facilityDrawer = true"
          />
        </section>
        <section v-show="tab === 'profiles'">
          <ProfilePanel
            :characters="profiles.characters"
            :prices="profiles.prices"
            :character-id="data.character.value.id"
            :price-id="data.priceProfile.value.id"
            :source-kind="data.skillSource.value.kind"
            @character="(id) => store.chooseCharacter(id)"
            @price="(id) => store.choosePrice(id)"
            @manage="profileDrawer = true"
          />
          <PriceSettingsCard
            :prices="data.industryPrices"
            :materials="data.shopping.value.filter((line) => !line.bpc).map((line) => line.typeID)"
            :products="store.state.targets.map((target) => target.typeID).filter((typeID) => !data.copyGoals.value.has(typeID))"
            :name-of="nameOf"
            :fees="data.fees"
            :contract="data.copyGoals.value.size > 0"
          />
        </section>
        <section v-if="tab === 'stockpile'">
          <PlanStockpile :data="data" :name-of="nameOf" />
        </section>
        <section v-show="tab === 'library'">
          <PlanResearch v-if="tab === 'library'" :plan="plan" :prices="data.materialPrices.value" :name-of="nameOf" />
          <PlanLibrary
            :owned="data.owned"
            :name-of="nameOf"
            :stock-value="stockValue"
            :stock-items="stockUsed.length"
          />
        </section>
        </BusyArea>
      </template>
    </div>

    <!-- 窄屏：汇总固定在底部，点开看全部 -->
    <div v-if="narrow && plan && summary && !run" class="plan-bar busy-values" :class="{ 'is-busy': working }" @click="summaryDrawer = true">
      <span
        >{{ i18n.t(data.unsold.value ? 'plan.opt.cost' : 'plan.summary.profit') }}
        <b class="busy-num" :class="{ 'is-negative': !data.unsold.value && summary.profit < 0 }"
          ><PriceText inline :value="data.unsold.value ? summary.goodsCost : summary.profit" /></b
      ></span>
      <span v-if="perHour !== undefined" class="plan-bar-hour"
        >{{ i18n.t('plan.summary.perHourShort') }}
        <span class="busy-num"><PriceText inline compact :value="perHour" /></span></span>
      <span class="plan-bar-more">▴</span>
    </div>
    <n-drawer v-if="plan && summary" v-model:show="summaryDrawer" placement="bottom" height="75%">
      <n-drawer-content :title="i18n.t('plan.summary.title')" closable>
        <PlanSummary
          :plan="plan"
          :summary="summary"
          :name-of="nameOf"
          :prices-loading="data.unpriced.value"
          :busy="working"
          :schedule="data.assignment.value"
          :stock="pileValue"
          :own="supplyTotals(plan, data.refining.value)"
          :steps="data.steps.value"
          :margin="store.state.targetMargin"
          :delivered="data.gantt.value?.delivered"
          :gaps="data.skillGaps.value"
          @costs="openCosts"
          @margin="store.setTargetMargin"
          @skills="openTab('crew')"
        />
      </n-drawer-content>
    </n-drawer>

    <FacilityDrawer v-model:show="facilityDrawer" :name-of="nameOf" :system-name="systemName" />
    <ProfileDrawer
      v-model:show="profileDrawer"
      v-model:tab="profileTab"
      :name-of="nameOf"
      :slot-skill-ids="slotSkillIds"
      :relevant-skills="relevantSkills"
    />
  </section>
</template>

<style scoped>
.plan-page {
  min-width: 0;
}
.plan-picker {
  flex: 1 1 320px;
  max-width: 480px;
}
.plan-targets {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 560px), 1fr));
  gap: var(--s2) var(--s3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.plan-busy-first {
  display: grid;
  place-content: center;
  min-height: 240px;
}
/* 留够位数，数字变长变短不推旁边的 */
.plan-target-cost {
  min-width: 17ch;
  text-align: end;
}
.plan-target-price {
  display: inline-flex;
  align-items: baseline;
  gap: var(--s1);
  font-size: var(--t-xs);
  color: var(--muted);
  white-space: nowrap;
}
.plan-targets li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
  padding: 2px var(--s2);
  border: 1px solid var(--line);
  border-radius: 4px;
}
.plan-tools {
  align-items: center;
}
.plan-start {
  align-items: center;
}
.plan-spacer {
  flex: 1;
}
.plan-empty {
  padding: var(--s6) 0;
  text-align: center;
}
.plan-left {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: var(--s2);
}
.plan-views {
  align-self: flex-start;
}
.plan-tabs {
  flex-wrap: wrap;
  margin-top: var(--s3);
}
.plan-tabs > button {
  flex: none;
  white-space: nowrap;
}
.plan-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 20;
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--s3);
  padding: var(--s3) var(--s4);
  background: var(--panel);
  border-top: 1px solid var(--line-strong);
  font-size: var(--t-sm);
  cursor: pointer;
}
.plan-bar .busy-num {
  display: inline-block;
}
.plan-bar b {
  color: var(--ok);
}
.plan-bar b.is-negative {
  color: var(--danger);
}
@media (max-width: 900px) {
  .plan-page {
    padding-bottom: 56px;
  }
}
</style>
