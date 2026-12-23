import { ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { db } from '@/core/db/db';
import { MAX_ROUNDS, PLAN_ACTIVITIES, DEFAULT_FACILITY_ID, DEFAULT_REACTION_FACILITY_ID, SITE_FACILITY_ID, defaultPlanState, parsePlanState, type PlanState } from '@/modules/industry/domain/plan/state';
import {
  DEFAULT_INVENTION_PREFS,
  type NodeMethod,
  type SelfSource,
  type Activity,
  type FacilityProfile,
  type InventionPrefs,
  type Objective,
} from '@/modules/industry/domain/plan/types';
import { defaultFacility } from '@/modules/industry/domain/plan/profiles';
import { mergeStock, type ManualBlueprint, type Stock } from '@/modules/industry/domain/plan/library';
import type { InventionDecision } from '@/modules/industry/domain/plan/optimize';
import { useProfileStore } from '@/modules/industry/store/ProfileStore';

const PLAN_ID = 'current';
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
 * 当前生产计划：目标、买 / 造选择、自产原料、各活动用的设施档案、角色与价格档案。
 * 自动保存在 IndexedDB（`Plans` 表）；设施 / 角色 / 价格档案本身在 ProfileStore。
 */
export const usePlanStore = defineStore('PlanStore', () => {
  const state = ref<PlanState>(defaultPlanState());
  const ready = ref(false);
  let saving: ReturnType<typeof setTimeout> | undefined;

  async function load() {
    const profiles = useProfileStore();
    if (!profiles.ready) await profiles.load();
    if (!profiles.facilities.some((facility) => facility.id === DEFAULT_REACTION_FACILITY_ID)) {
      await profiles.upsert('facility', defaultReactionFacility());
    }
    const row = await db.Plans.get(PLAN_ID).catch(() => undefined);
    state.value = followSite(row ? parsePlanState(row.data) : defaultPlanState());
    ready.value = true;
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

  const persist = () => {
    clearTimeout(saving);
    saving = setTimeout(() => {
      void db.Plans.put({ id: PLAN_ID, data: JSON.parse(JSON.stringify(state.value)) }).catch(() => undefined);
    }, 300);
  };
  watch(state, () => ready.value && persist(), { deep: true });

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
  function removeTarget(typeID: number) {
    state.value.targets = state.value.targets.filter((target) => target.typeID !== typeID);
  }
  function clearTargets() {
    state.value.targets = [];
  }

  /** 点选即固定（pinned）；选回自动就清掉这一项 */
  function setMethod(typeID: number, method: NodeMethod) {
    const next = { ...state.value.overrides };
    if (method === 'auto') delete next[typeID];
    else next[typeID] = method;
    state.value.overrides = next;
  }
  /** 全买 / 全造：给指定物品全部设同一个选择 */
  function setMethods(typeIDs: readonly number[], method: NodeMethod) {
    const next = { ...state.value.overrides };
    for (const typeID of typeIDs) {
      if (method === 'auto') delete next[typeID];
      else next[typeID] = method;
    }
    state.value.overrides = next;
  }
  function resetMethods() {
    state.value.overrides = {};
  }

  function setObjective(objective: Objective) {
    state.value.objective = objective;
  }
  function setSlotHourValue(value: number) {
    state.value.slotHourValue = Math.max(0, Number.isFinite(value) ? value : 0);
  }
  /** 改某个 T2 产物的发明偏好（部分字段） */
  function setInventionPrefs(typeID: number, patch: Partial<InventionPrefs>) {
    const current = state.value.inventions[typeID] ?? { ...DEFAULT_INVENTION_PREFS };
    state.value.inventions = { ...state.value.inventions, [typeID]: { ...current, ...patch } };
  }
  /**
   * 采用最优：只改没固定的节点（把推荐写成固定值）；发明偏好里选「自动」的，把最优里选的买 / 发明、T1 来源、解码器写进去。
   * 已经固定的（买 / 造、T2 买 / 发明、T1 买 / 拷贝、解码器指定）保持不动。
   */
  function adoptOptimum(methods: ReadonlyMap<number, 'buy' | 'build'>, inventions: ReadonlyMap<number, InventionDecision>) {
    const next = { ...state.value.overrides };
    for (const [typeID, method] of methods) {
      if (state.value.overrides[typeID] === undefined) next[typeID] = method;
    }
    state.value.overrides = next;
    const prefs = { ...state.value.inventions };
    for (const [typeID, decision] of inventions) {
      const current = prefs[typeID] ?? { ...DEFAULT_INVENTION_PREFS };
      prefs[typeID] = {
        ...current,
        t2: current.t2 === 'auto' ? decision.t2 : current.t2,
        t1: current.t1 === 'auto' && decision.t2 === 'invent' ? decision.t1 : current.t1,
        decryptor:
          current.decryptor === 'auto' && decision.t2 === 'invent' ? (decision.decryptorTypeID ?? 'none') : current.decryptor,
      };
    }
    state.value.inventions = prefs;
  }
  /** 全部回到自动：买 / 造选择和发明选择（保留手填的买价） */
  function resetAuto() {
    state.value.overrides = {};
    const prefs: typeof state.value.inventions = {};
    for (const [key, value] of Object.entries(state.value.inventions)) {
      prefs[Number(key)] = { ...DEFAULT_INVENTION_PREFS, t2Price: value.t2Price, t1Price: value.t1Price };
    }
    state.value.inventions = prefs;
  }

  function setSelfSource(typeID: number, source: SelfSource | undefined) {
    const next = { ...state.value.selfSources };
    if (source) next[typeID] = { unitCost: Math.max(0, source.unitCost), perHour: Math.max(0, source.perHour) };
    else delete next[typeID];
    state.value.selfSources = next;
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
  function setWindowHours(hours: number) {
    state.value.crew.windowHours = Math.max(0, Number.isFinite(hours) ? hours : 0);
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

  /** 导出 / 导入计划 JSON */
  const exportJson = () => JSON.stringify(state.value, null, 2);
  function importJson(text: string) {
    state.value = followSite(parsePlanState(JSON.parse(text)));
  }

  return {
    state,
    ready,
    activities: PLAN_ACTIVITIES,
    load,
    addTarget,
    setTargetQuantity,
    removeTarget,
    clearTargets,
    setMethod,
    setMethods,
    resetMethods,
    setObjective,
    setSlotHourValue,
    setInventionPrefs,
    adoptOptimum,
    resetAuto,
    setSelfSource,
    setOwnedCharacters,
    setLibraryEsi,
    upsertBlueprints,
    removeBlueprint,
    clearBlueprints,
    setStockEnabled,
    setStockEsi,
    setStockLocations,
    setPastedStock,
    setPastedStockItem,
    setCrewMembers,
    setJobMember,
    clearJobMembers,
    setMaxJobHours,
    setWindowHours,
    setCountRunning,
    setRounds,
    setCarry,
    setFacility,
    useSiteFacilities,
    chooseCharacter,
    choosePrice,
    exportJson,
    importJson,
  };
});
