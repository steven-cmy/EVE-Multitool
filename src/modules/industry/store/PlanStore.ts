import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { db } from '@/core/db/db';
import { MAX_ROUNDS, PLAN_ACTIVITIES, DEFAULT_FACILITY_ID, DEFAULT_REACTION_FACILITY_ID, SITE_FACILITY_ID, defaultPlanState, parsePlanState, type PlanState } from '@/modules/industry/domain/plan/state';
import {
  DEFAULT_INVENTION_PREFS,
  type SelfSource,
  type Activity,
  type BlueprintPrefs,
  type FacilityProfile,
  type InventionPrefs,
  type Objective,
} from '@/modules/industry/domain/plan/types';
import { defaultFacility } from '@/modules/industry/domain/plan/profiles';
import { defaultLeg, type LegSettings } from '@/modules/industry/domain/plan/freight';
import { newSelfSource } from '@/modules/industry/domain/plan/supply';
import type { RefiningState } from '@/modules/industry/domain/plan/refining';
import { mergeStock, type ManualBlueprint, type Stock } from '@/modules/industry/domain/plan/library';
import { withDecisions, type Sources } from '@/modules/industry/domain/plan/process';
import type { SavedUse } from '@/modules/industry/domain/plan/conflicts';
import { parseGoals, type TargetGoal } from '@/modules/industry/domain/plan/deadline';
import type { PlanRun } from '@/modules/industry/domain/plan/run';
import { leftoversOf, unusedPile } from '@/modules/industry/domain/plan/runStock';
import type { InventionDecision } from '@/modules/industry/domain/plan/optimize';
import {
  LEGACY_PLAN_ID,
  SHARED_ID,
  STOCKPILE_ID,
  addBlueprints,
  blankLike,
  cleanName,
  mergePlans,
  newPlanId,
  parsePlanFile,
  parseSavedPlan,
  parseShared,
  serializePlans,
  sharedOf,
  type SavedPlan,
} from '@/modules/industry/domain/plan/plans';
import { useProfileStore } from '@/modules/industry/store/ProfileStore';
import { useStockpileStore } from '@/modules/industry/store/StockpileStore';

/** 第一份计划的 id 固定，两个标签页同时第一次打开也只会有一份 */
const FIRST_PLAN_ID = 'plan-first';
/** 这台设备上次打开的计划 */
const ACTIVE_KEY = 'plan-active-v1';
const readActive = (): string | null => {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
};
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** 默认反应设施：Oijanen 的 Athanor（低安，夹具 05 同款），税 2.5% */
const OIJANEN_SYSTEM_ID = 30000186;

const defaultReactionFacility = (): FacilityProfile => ({
  id: DEFAULT_REACTION_FACILITY_ID,
  name: 'Athanor · Oijanen',
  structure: 'athanor',
  systemID: OIJANEN_SYSTEM_ID,
  rigs: [],
  taxByActivity: { reaction: 0.025 },
});

/** 内容和自带的默认设施一样，也就是用户没改过 */
const untouched = (facility: FacilityProfile | undefined, original: FacilityProfile) =>
  !facility ||
  (facility.structure === original.structure &&
    facility.systemID === original.systemID &&
    facility.rigs.length === 0 &&
    JSON.stringify(facility.taxByActivity) === JSON.stringify(original.taxByActivity));

/**
 * 生产计划：可以存多份，`state` 是打开着的那一份（目标、买 / 造选择、自产原料、各活动用的设施档案）。
 * 蓝图库、技能来源和价格档案所有计划共用，换计划时不变。
 * 自动保存在 IndexedDB（`Plans` 表，一份一行）；设施 / 角色 / 价格档案本身在 ProfileStore。
 */
export const usePlanStore = defineStore('PlanStore', () => {
  const state = ref<PlanState>(defaultPlanState());
  const ready = ref(false);
  /** 全部计划；打开着的那份的内容以 state 为准 */
  const plans = ref<SavedPlan[]>([]);
  const activeId = ref('');
  /** 存不进本机（浏览器禁用或空间不够） */
  const saveFailed = ref(false);
  /** 没读出已有的计划时什么都不写，免得盖掉它们 */
  let readable = false;
  let saving: ReturnType<typeof setTimeout> | undefined;
  /** 上次存下的内容，没变就不写，也不改更新时间 */
  let savedState = '';
  let savedShared = '';

  const active = computed(() => plans.value.find((entry) => entry.id === activeId.value));

  /** 页面上几处会同时要求读取，合成一次 */
  let loading: Promise<void> | undefined;
  const load = (): Promise<void> => (loading ??= read().finally(() => (loading = undefined)));

  async function read() {
    await flush();
    const profiles = useProfileStore();
    if (!profiles.ready) await profiles.load();
    if (!profiles.facilities.some((facility) => facility.id === DEFAULT_REACTION_FACILITY_ID)) {
      await profiles.upsert('facility', defaultReactionFacility());
    }
    // 再次进来时页面已经能用，读取期间可能又有改动（如工具带回来的结果），先存下再读，不能盖掉
    let stored: { id: string; data: unknown }[] | undefined;
    do {
      await flush();
      stored = await db.Plans.toArray().catch(() => undefined);
    } while (stored && ready.value && !saveFailed.value && JSON.stringify(state.value) !== savedState);
    readable = stored !== undefined;
    saveFailed.value = !readable;
    const rows = stored ?? [];
    const legacy = rows.find((row) => row.id === LEGACY_PLAN_ID);
    const sharedRow = rows.find((row) => row.id === SHARED_ID);
    const list = rows.filter((row) => row.id !== LEGACY_PLAN_ID && row.id !== SHARED_ID && row.id !== STOCKPILE_ID).map((row) => parseSavedPlan(row.id, row.data));
    // 第一次用多份计划：以前那份搬成第一份
    if (!sharedRow && list.length === 0 && legacy) list.push({ ...record('', parsePlanState(legacy.data)), id: FIRST_PLAN_ID });
    const shared = sharedRow ? parseShared(sharedRow.data) : sharedOf(list[0]?.state ?? defaultPlanState());
    if (list.length === 0) list.push({ ...record('', { ...defaultPlanState(), ...shared }), id: FIRST_PLAN_ID });
    plans.value = list;
    const wanted = activeId.value || readActive();
    const first = list.find((entry) => entry.id === wanted) ?? list.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));
    savedShared = sharedRow ? JSON.stringify(shared) : '';
    show(first, shared, rows.some((row) => row.id === first.id));
    ready.value = true;
    if (!sharedRow) await flush();
  }

  function record(name: string, content: PlanState): SavedPlan {
    const now = Date.now();
    return { id: newPlanId(now), name, createdAt: now, updatedAt: now, state: content };
  }

  /** 打开一份计划；共用的选择沿用现在的 */
  function show(entry: SavedPlan, shared = sharedOf(state.value), stored = true) {
    const next = { ...plain(entry.state), ...plain(shared) };
    savedState = stored ? JSON.stringify(next) : '';
    followSite(next);
    previous.value = undefined;
    activeId.value = entry.id;
    state.value = next;
    try {
      localStorage.setItem(ACTIVE_KEY, entry.id);
    } catch {
      // 忽略存储错误
    }
  }

  /** 以前保存的计划：一直用自带默认设施、也没改过它的活动，改为跟随生产地点；自己选过或改过的不动 */
  function followSite(plan: PlanState): PlanState {
    if (plan.siteChecked) return plan;
    const { facilities } = useProfileStore();
    for (const activity of PLAN_ACTIVITIES) {
      const id = plan.facilities[activity];
      const original = id === DEFAULT_FACILITY_ID ? defaultFacility() : id === DEFAULT_REACTION_FACILITY_ID ? defaultReactionFacility() : undefined;
      if (original && untouched(facilities.find((facility) => facility.id === id), original)) plan.facilities[activity] = SITE_FACILITY_ID;
    }
    plan.siteChecked = true;
    return plan;
  }

  /** 把还没写进去的改动立刻存下 */
  async function flush() {
    clearTimeout(saving);
    const entry = active.value;
    if (!entry) return;
    const rows: { id: string; data: unknown }[] = [];
    const text = JSON.stringify(state.value);
    const shared = JSON.stringify(sharedOf(state.value));
    if (text !== savedState) {
      if (savedState) entry.updatedAt = Date.now();
      entry.state = JSON.parse(text) as PlanState;
      rows.push(rowOf(entry));
    }
    if (shared !== savedShared) rows.push({ id: SHARED_ID, data: JSON.parse(shared) });
    if (!rows.length) return;
    if (await write(rows)) {
      savedState = activeId.value === entry.id ? text : savedState;
      savedShared = shared;
    }
  }
  const rowOf = (entry: SavedPlan) => ({ id: entry.id, data: plain(entry) });
  const write = async (rows: { id: string; data: unknown }[]): Promise<boolean> => {
    if (!readable) return false;
    const done = await db.Plans.bulkPut(rows).then(
      () => true,
      () => false,
    );
    saveFailed.value = !done;
    return done;
  };
  watch(
    state,
    () => {
      if (!ready.value) return;
      clearTimeout(saving);
      saving = setTimeout(() => void flush(), 300);
    },
    { deep: true },
  );
  // 切到后台或关掉页面时不等那 300 毫秒
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && ready.value) void flush();
    });
  }

  // ---- 多份计划 ----
  async function openPlan(id: string) {
    if (id === activeId.value) return;
    await flush();
    const entry = plans.value.find((candidate) => candidate.id === id);
    if (entry) show(entry);
  }
  async function addPlan(name: string, content: PlanState) {
    await flush();
    const entry = record(cleanName(name), plain(content));
    plans.value.push(entry);
    show(entry, undefined, false);
    await flush();
  }
  const createPlan = () => addPlan('', blankLike(state.value));
  /** 复制出来的从规划开始，不带执行进度 */
  const duplicatePlan = (name: string) => addPlan(name, { ...state.value, run: undefined });
  /** 和别的计划并成一份新的，原来的都留着 */
  const mergeWith = (ids: readonly string[], name: string, primaryId: string) =>
    addPlan(
      name,
      mergePlans(
        plain(state.value),
        plans.value.filter((entry) => ids.includes(entry.id) && entry.id !== activeId.value).map((entry) => entry.state),
        primaryId,
      ),
    );
  /** 记下这份计划排出来的槽位占用；不算改动，不动更新时间 */
  async function setUses(id: string, uses: SavedUse[] | undefined) {
    const entry = plans.value.find((candidate) => candidate.id === id);
    if (!entry || JSON.stringify(entry.uses) === JSON.stringify(uses)) return;
    entry.uses = uses;
    // 打开着的那份内容有改动时，稍后会一起存
    if (id !== activeId.value || JSON.stringify(state.value) === savedState) await write([rowOf(entry)]);
  }
  async function renamePlan(name: string) {
    const entry = active.value;
    if (!entry) return;
    entry.name = cleanName(name);
    await write([rowOf({ ...entry, state: state.value })]);
  }
  /** 删掉打开着的计划，换到最近改过的另一份；删的是最后一份就新建一份空的 */
  async function deletePlan() {
    clearTimeout(saving);
    const id = activeId.value;
    const blank = blankLike(state.value);
    await returnPile();
    await db.Plans.delete(id).catch(() => (saveFailed.value = true));
    plans.value = plans.value.filter((entry) => entry.id !== id);
    if (plans.value.length === 0) return addPlan('', blank);
    show(plans.value.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a)));
    await flush();
  }

  function addTarget(typeID: number, quantity: number) {
    const q = Math.max(1, Math.floor(quantity));
    const existing = state.value.targets.find((target) => target.typeID === typeID);
    if (existing) existing.quantity += q;
    else state.value.targets.push({ typeID, quantity: q });
  }
  function setTargetQuantity(typeID: number, quantity: number) {
    const target = state.value.targets.find((entry) => entry.typeID === typeID);
    if (target) target.quantity = Math.max(1, Math.floor(quantity) || 1);
  }
  /** 成品的自定义单价；不给就用回市场价 */
  function setSalePrice(typeID: number, price?: number) {
    const rest = { ...state.value.salePrices };
    delete rest[typeID];
    state.value.salePrices = price !== undefined && Number.isFinite(price) && price > 0 ? { ...rest, [typeID]: price } : rest;
  }
  /** 成品的优先级或要求完工的时间；给 undefined 就去掉 */
  function setGoal(typeID: number, patch: Partial<TargetGoal>) {
    state.value.goals = parseGoals({ ...state.value.goals, [typeID]: { ...state.value.goals[typeID], ...patch } }, state.value.targets);
  }
  function removeTarget(typeID: number) {
    state.value.targets = state.value.targets.filter((target) => target.typeID !== typeID);
    setSalePrice(typeID);
    setGoal(typeID, {});
  }
  function clearTargets() {
    state.value.targets = [];
    state.value.goals = {};
    state.value.salePrices = {};
  }

  /** 一次改掉所有组件的来源之前的样子，用来撤销；单独改过任何一个就不再保留 */
  const previous = ref<Sources>();
  const sources = (): Sources => {
    const { overrides, inventions, selfSources, blueprints, refining, cheapest } = state.value;
    return { overrides, inventions, selfSources, blueprints, refining, cheapest };
  };
  const keepPrevious = () => {
    previous.value = plain(sources());
  };
  /** 几个流程一起换来源；分几步换时，撤销回到第一步之前 */
  function setSources(next: Sources, first = true) {
    if (first) keepPrevious();
    Object.assign(state.value, next);
  }
  function undoMethods() {
    if (!previous.value) return;
    Object.assign(state.value, previous.value);
    previous.value = undefined;
  }
  /** 组件的来源；买是默认，不用记 */
  function setMethod(typeID: number, method: 'buy' | 'build') {
    const next = { ...state.value.overrides };
    if (method === 'build') next[typeID] = method;
    else delete next[typeID];
    state.value.overrides = next;
    previous.value = undefined;
  }
  /** 所有组件一次选好：列出的自己造，其余买 */
  function buildOnly(typeIDs: readonly number[]) {
    keepPrevious();
    state.value.overrides = Object.fromEntries(typeIDs.map((typeID) => [typeID, 'build' as const]));
  }

  function setObjective(objective: Objective) {
    state.value.objective = objective;
  }
  function setJobHourValue(value: number) {
    state.value.jobHourValue = Math.max(0, Number.isFinite(value) ? value : 0);
  }
  /** 改某个 T2 产物的发明偏好（部分字段） */
  function setInventionPrefs(typeID: number, patch: Partial<InventionPrefs>) {
    const current = state.value.inventions[typeID] ?? { ...DEFAULT_INVENTION_PREFS };
    state.value.inventions = { ...state.value.inventions, [typeID]: { ...current, ...patch } };
    previous.value = undefined;
  }
  /** 改某个组件的图纸来源（部分字段） */
  function setBlueprintPrefs(typeID: number, patch: Partial<BlueprintPrefs>) {
    const current = state.value.blueprints[typeID] ?? { way: 'own' as const };
    state.value.blueprints = { ...state.value.blueprints, [typeID]: { ...current, ...patch } };
    previous.value = undefined;
  }
  /** 按最优方案选：组件的来源全部换掉；发明偏好里选「自动」的，把最优里选的买 / 发明、T1 来源、解码器写进去，指定过的不动 */
  function adoptOptimum(methods: ReadonlyMap<number, 'buy' | 'build'>, inventions: ReadonlyMap<number, InventionDecision>) {
    buildOnly([...methods].filter(([, method]) => method === 'build').map(([typeID]) => typeID));
    state.value.inventions = withDecisions(sources(), inventions).inventions;
  }
  /** 行星开发的各级一次选好：列出的自己产、自己采，scope 里其余的买 */
  function setPlanetary(scope: Iterable<number>, make: readonly number[], mine: readonly number[]) {
    keepPrevious();
    const overrides = { ...state.value.overrides };
    const sources = { ...state.value.selfSources };
    for (const typeID of scope) {
      delete overrides[typeID];
      if (!mine.includes(typeID)) delete sources[typeID];
    }
    for (const typeID of make) overrides[typeID] = 'build';
    for (const typeID of mine) sources[typeID] ??= newSelfSource('pi');
    state.value.overrides = overrides;
    state.value.selfSources = sources;
  }
  function setPlanetaryDays(days: number) {
    if (days > 0) state.value.planetaryDays = days;
  }
  function setSelfSource(typeID: number, source: SelfSource | undefined) {
    const next = { ...state.value.selfSources };
    if (source) next[typeID] = { ...source, unitCost: Math.max(0, source.unitCost), perHour: Math.max(0, source.perHour) };
    else delete next[typeID];
    state.value.selfSources = next;
    previous.value = undefined;
  }

  // ---- 蓝图库与库存 ----
  function setOwnedCharacters(ids: readonly number[]) {
    state.value.ownedCharacterIds = [...new Set(ids)];
  }
  function setLibraryEsi(use: boolean) {
    state.value.library.useEsi = use;
  }
  /** 手填 / 导入蓝图：同一张蓝图（typeID）只留最后一条 */
  function upsertBlueprints(entries: readonly ManualBlueprint[]) {
    const map = new Map(state.value.library.manual.map((entry) => [entry.blueprintTypeID, entry] as const));
    for (const entry of entries) map.set(entry.blueprintTypeID, { ...entry });
    state.value.library.manual = [...map.values()];
  }
  function removeBlueprint(blueprintTypeID: number) {
    state.value.library.manual = state.value.library.manual.filter((entry) => entry.blueprintTypeID !== blueprintTypeID);
  }
  function clearBlueprints() {
    state.value.library.manual = [];
  }
  function setStockEnabled(enabled: boolean) {
    state.value.stock.enabled = enabled;
  }
  /** 这种矿自己采，每小时采多少；undefined = 还是买 */
  function setMinedOre(typeID: number, perHour: number | undefined) {
    const { mine, exclude } = state.value.refining;
    const next = { ...mine };
    if (perHour === undefined) delete next[typeID];
    else next[typeID] = Math.max(0, perHour);
    setRefining({ mine: next, exclude: exclude.filter((id) => id !== typeID) });
  }
  function setRefining(patch: Partial<RefiningState>) {
    state.value.refining = { ...state.value.refining, ...patch };
    previous.value = undefined;
  }
  function setBuyEvery(days: number) {
    state.value.buyEvery = days;
  }
  function setCapitalLimits(patch: Pick<PlanState, 'minProfit' | 'budget'>) {
    Object.assign(state.value, patch);
  }
  function setTargetMargin(percent: number | undefined) {
    state.value.targetMargin = percent;
  }
  function setSellDays(days: number | undefined) {
    state.value.sellDays = days;
  }
  function setUsePile(use: boolean) {
    state.value.stock.usePile = use;
  }
  function setPilePlace(systemId: number | undefined) {
    state.value.stock.pilePlace = systemId;
  }
  function setStockEsi(use: boolean) {
    state.value.stock.useEsi = use;
  }
  function setStockLocations(ids: readonly number[]) {
    state.value.stock.locationIds = [...new Set(ids)];
  }
  /** 粘贴库存：add = 与已有相加，否则整体替换 */
  function setPastedStock(stock: Stock, add = false) {
    state.value.stock.pasted = add ? mergeStock(state.value.stock.pasted, stock) : { ...stock };
  }
  function setPastedStockItem(typeID: number, quantity: number) {
    const next = { ...state.value.stock.pasted };
    if (quantity > 0) next[typeID] = Math.floor(quantity);
    else delete next[typeID];
    state.value.stock.pasted = next;
  }

  // ---- 多角色 ----
  /** 参与计划的角色档案；第一个是基准角色。已不参与的角色，手动指定也一并清掉 */
  function setCrewMembers(ids: readonly string[]) {
    const members = [...new Set(ids)];
    const manual: Record<string, string> = {};
    for (const [key, id] of Object.entries(state.value.crew.manual)) {
      if (members.length === 0 || members.includes(id)) manual[key] = id;
    }
    state.value.crew.memberIds = members;
    state.value.crew.manual = manual;
  }
  /** 手动指定任务的角色；不传 = 回到自动分配 */
  function setJobMember(jobKey: string, memberId: string | undefined) {
    const next = { ...state.value.crew.manual };
    if (memberId) next[jobKey] = memberId;
    else delete next[jobKey];
    state.value.crew.manual = next;
  }
  function clearJobMembers() {
    state.value.crew.manual = {};
  }
  function setMaxJobHours(hours: number) {
    state.value.crew.maxJobHours = Math.max(0, Number.isFinite(hours) ? hours : 0);
  }
  function setCountRunning(value: boolean) {
    state.value.crew.countRunning = value;
  }
  function setRounds(rounds: number) {
    state.value.crew.rounds = Math.min(MAX_ROUNDS, Math.max(1, Math.floor(rounds) || 1));
  }
  function setCarry(value: boolean) {
    state.value.crew.carry = value;
  }

  // ---- 执行 ----
  /** 更新执行进度；全部做完就记下完成的时间。不传 = 回到规划 */
  function setRun(run: PlanRun | undefined) {
    const last = run?.steps.every((step) => step.status === 'done') ? Math.max(...run.steps.map((step) => step.doneAt ?? 0)) : undefined;
    state.value.run = run && { ...run, finishedAt: last };
  }

  /** 开始执行：用到的囤货这时才拿走 */
  function beginRun(run: PlanRun) {
    setRun(run);
    const taken = run.opening.filter((flow) => flow.pile);
    if (taken.length) void useStockpileStore().take(taken);
  }
  /** 从囤货里拿的、还没用掉的放回去；剩下的已经入库就不用再放 */
  async function returnPile() {
    const { run } = state.value;
    const back = run && !run.stored ? unusedPile(run) : [];
    if (back.length) await useStockpileStore().put(back);
  }
  /** 回到规划，执行进度不留 */
  async function endRun() {
    await returnPile();
    setRun(undefined);
  }
  /** 做完以后剩下的放进囤货 */
  async function storeLeftovers(place: number) {
    const { run } = state.value;
    if (!run || run.stored) return;
    const items = leftoversOf(run).map((item) => ({ ...item, place }));
    if (await useStockpileStore().put(items)) state.value.run = { ...run, stored: { at: Date.now(), place } };
  }

  // ---- 物流 ----
  function setLeg(key: string, patch: Partial<LegSettings>) {
    const { legs } = state.value.freight;
    state.value.freight.legs = { ...legs, [key]: { ...(legs[key] ?? defaultLeg()), ...patch } };
  }
  /** 材料从哪个星系运来、成品运到哪里；不传就跟着取价地点 */
  function setFreightEnd(end: 'originSystemId' | 'destinationSystemId' | 'planetSystemId', systemId: number | undefined) {
    state.value.freight[end] = systemId;
  }

  function setFacility(activity: Activity, id: string) {
    state.value.facilities = { ...state.value.facilities, [activity]: id };
  }
  /** 从工业页带任务过来：这个计划的设施全部跟随生产地点 */
  function useSiteFacilities() {
    for (const activity of PLAN_ACTIVITIES) setFacility(activity, SITE_FACILITY_ID);
  }
  function chooseCharacter(id: string) {
    state.value.characterId = id;
    state.value.characterChosen = true;
  }
  function choosePrice(id: string) {
    state.value.priceId = id;
  }

  /** 导出：打开着的一份，或全部 */
  async function exportPlans(all = false): Promise<string> {
    await flush();
    const list = all ? plans.value : plans.value.filter((entry) => entry.id === activeId.value);
    // 蓝图库是共用的，每份都写现在的
    return serializePlans(
      list.map((entry) => ({ ...entry, state: { ...entry.state, ...sharedOf(state.value) } })),
      useProfileStore().facilities,
    );
  }
  /** 导入：都加成新的计划，不动已有的；打开第一份，返回份数。不是计划文件会抛错 */
  async function importPlans(text: string): Promise<number> {
    const file = parsePlanFile(text);
    await flush();
    const profiles = useProfileStore();
    for (const facility of file.facilities) {
      if (!profiles.facilities.some((entry) => entry.id === facility.id)) await profiles.upsert('facility', facility);
    }
    const added = file.plans.map((entry) => record(entry.name, entry.state));
    plans.value.push(...added);
    await write(added.map(rowOf));
    show(added[0]!, { ...sharedOf(state.value), library: addBlueprints(state.value.library, file.plans.map((entry) => entry.state)) }, false);
    await flush();
    return added.length;
  }

  return {
    state,
    ready,
    plans,
    activeId,
    active,
    saveFailed,
    flush,
    openPlan,
    createPlan,
    duplicatePlan,
    mergeWith,
    setUses,
    setGoal,
    renamePlan,
    deletePlan,
    activities: PLAN_ACTIVITIES,
    load,
    addTarget,
    setTargetQuantity,
    setSalePrice,
    removeTarget,
    clearTargets,
    setMethod,
    buildOnly,
    previous,
    undoMethods,
    setPlanetary,
    sources,
    setSources,
    setPlanetaryDays,
    setObjective,
    setJobHourValue,
    setInventionPrefs,
    setBlueprintPrefs,
    adoptOptimum,
    setSelfSource,
    setOwnedCharacters,
    setLibraryEsi,
    upsertBlueprints,
    removeBlueprint,
    clearBlueprints,
    setStockEnabled,
    setStockEsi,
    setSellDays,
    setBuyEvery,
    setCapitalLimits,
    setTargetMargin,
    setRefining,
    setMinedOre,
    setUsePile,
    setPilePlace,
    beginRun,
    endRun,
    storeLeftovers,
    setStockLocations,
    setPastedStock,
    setPastedStockItem,
    setCrewMembers,
    setJobMember,
    clearJobMembers,
    setMaxJobHours,
    setCountRunning,
    setRounds,
    setCarry,
    setRun,
    setLeg,
    setFreightEnd,
    setFacility,
    useSiteFacilities,
    chooseCharacter,
    choosePrice,
    exportPlans,
    importPlans,
  };
});
