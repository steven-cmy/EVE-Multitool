import { ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { db } from '@/api/db';
import { PLAN_ACTIVITIES, DEFAULT_REACTION_FACILITY_ID, defaultPlanState, parsePlanState, type PlanState } from '@/tools/industry/plan/state';
import type { NodeMethod, SelfSource, Activity, FacilityProfile } from '@/tools/industry/plan/types';
import { useProfileStore } from '@/stores/ProfileStore';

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
    state.value = parsePlanState(row?.data);
    ready.value = true;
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

  function setSelfSource(typeID: number, source: SelfSource | undefined) {
    const next = { ...state.value.selfSources };
    if (source) next[typeID] = { unitCost: Math.max(0, source.unitCost), perHour: Math.max(0, source.perHour) };
    else delete next[typeID];
    state.value.selfSources = next;
  }

  function setFacility(activity: Activity, id: string) {
    state.value.facilities = { ...state.value.facilities, [activity]: id };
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
    state.value = parsePlanState(JSON.parse(text));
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
    setSelfSource,
    setFacility,
    chooseCharacter,
    choosePrice,
    exportJson,
    importJson,
  };
});
