<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { getSystemRow, systemRowName } from '@/core/industry';
import type { SdeSearchRow } from '@/core/sde';
import FacilityDrawer from '@/modules/industry/ui/Plan/FacilityDrawer.vue';
import FacilityPanel from '@/modules/industry/ui/Plan/FacilityPanel.vue';
import JobTable from '@/modules/industry/ui/Plan/JobTable.vue';
import PlanBatches from '@/modules/industry/ui/Plan/PlanBatches.vue';
import PlanCrew from '@/modules/industry/ui/Plan/PlanCrew.vue';
import PlanLibrary from '@/modules/industry/ui/Plan/PlanLibrary.vue';
import PlanChainNav from '@/modules/industry/ui/Plan/PlanChainNav.vue';
import PlanSummary from '@/modules/industry/ui/Plan/PlanSummary.vue';
import PlanFlow from '@/modules/industry/ui/Plan/PlanFlow.vue';
import PlanTree from '@/modules/industry/ui/Plan/PlanTree.vue';
import ProfileDrawer from '@/modules/industry/ui/Plan/ProfileDrawer.vue';
import ProfilePanel from '@/modules/industry/ui/Plan/ProfilePanel.vue';
import ShoppingList from '@/modules/industry/ui/Plan/ShoppingList.vue';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import TypePicker from '@/shared/type/TypePicker.vue';
import { TRADE_HUBS } from '@/core/capabilities/prices/hubs';
import { copyText } from '@/modules/industry/store/copyText';
import { usePlan } from '@/modules/industry/store/usePlan';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import PlanOptimizeBar from '@/modules/industry/ui/Plan/PlanOptimizeBar.vue';
import { parsePlanQuery } from '@/modules/industry/domain/plan/entry';
import { buildTreeRows } from '@/modules/industry/domain/plan/tree';
import type { NodeMethod, PriceProfile } from '@/modules/industry/domain/plan/types';
import '@/modules/industry/ui/blueprint/blueprint.css';

const i18n = useI18n();
const route = useRoute();
const router = useRouter();
const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
const data = usePlan();
const { store, profiles, nameOf, plan, summary } = data;

// ---- 加入目标 ----
const pending = ref<number | null>(null);
const quantity = ref(1);
const pickable = (row: SdeSearchRow) => data.book.value.has(row[0]);
const onPick = (row: SdeSearchRow) => {
  pending.value = row[0];
};
const addTarget = () => {
  if (!pending.value) return;
  store.addTarget(pending.value, quantity.value);
  pending.value = null;
};

// 从物品详情页带参数进来：?add=<typeID>&qty=<n>
const applyQuery = () => {
  if (!store.ready || !data.bookReady.value) return;
  const query = parsePlanQuery(route.query);
  if (!query.add) return;
  if (data.book.value.has(query.add)) store.addTarget(query.add, query.quantity ?? 1);
  void router.replace({ name: 'industry-plan' });
};
watch([() => store.ready, data.bookReady, () => route.query], applyQuery, { immediate: true });

// ---- 树 ----
const collapsed = ref(new Set<number>());
const toggle = (typeID: number) => {
  const next = new Set(collapsed.value);
  if (next.has(typeID)) next.delete(typeID);
  else next.add(typeID);
  collapsed.value = next;
};
const onlyDisagree = ref(false);
// 流程图（原材料在左、成品在右）或缩进列表；偏好存在本机
const VIEW_KEY = 'plan-view-v1';
const readView = (): 'flow' | 'list' => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'flow';
  } catch {
    return 'flow';
  }
};
const view = ref<'flow' | 'list'>(readView());
watch(view, (value) => {
  try {
    localStorage.setItem(VIEW_KEY, value);
  } catch {
    // 忽略存储错误
  }
});
const allRows = computed(() => (plan.value ? buildTreeRows(plan.value, collapsed.value) : []));
const rows = computed(() =>
  onlyDisagree.value
    ? allRows.value.filter((row) => !row.merged && data.disagreements.value.has(row.typeID))
    : allRows.value,
);
const canReset = computed(
  () =>
    Object.keys(store.state.overrides).length > 0 ||
    Object.values(store.state.inventions).some(
      (prefs) => prefs.t2 !== 'auto' || prefs.t1 !== 'auto' || prefs.decryptor !== 'none',
    ),
);
const adopt = () => {
  const optimal = data.optimal.value;
  if (optimal) store.adoptOptimum(optimal.methods, optimal.inventions);
};
const recipeTypes = computed(() =>
  data.universe.value.filter((typeID) => data.book.value.has(typeID)),
);
const setAll = (method: NodeMethod) => store.setMethods(recipeTypes.value, method);

// ---- 标签与抽屉 ----
const tab = ref<'jobs' | 'batches' | 'shopping' | 'facilities' | 'profiles' | 'library'>('jobs');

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
  if (data.pricesLoading.value) return undefined;
  let total = 0;
  for (const node of stockUsed.value)
    total += node.fromStock * (data.materialPrices.value.get(node.typeID) ?? 0);
  return total;
});
const facilityDrawer = ref(false);
const profileDrawer = ref(false);
const profileTab = ref<'character' | 'price'>('character');

const systemNames = ref(new Map<number, string>());
watch(
  () => profiles.facilities.map((facility) => facility.systemID),
  async (ids) => {
    for (const id of new Set(ids)) {
      if (systemNames.value.has(id)) continue;
      const row = await getSystemRow(id).catch(() => undefined);
      if (row)
        systemNames.value = new Map(systemNames.value).set(id, systemRowName(row, lang.value));
    }
  },
  { immediate: true },
);
const systemName = (id: number) => systemNames.value.get(id) ?? '';
const hubKeyOf = (profile: PriceProfile, side: 'materials' | 'products') => {
  const location = profile[side].location;
  return TRADE_HUBS.find(
    (hub) => hub.regionId === location.regionId && hub.stationId === location.stationId,
  )?.key;
};

// ---- 手动价格：写进当前价格档案的 overrides ----
const setOverride = async (typeID: number, value: number | undefined) => {
  const profile = data.priceProfile.value;
  const overrides = { ...profile.overrides };
  if (value && value > 0) overrides[typeID] = value;
  else delete overrides[typeID];
  await profiles.upsert('price', { ...profile, overrides });
};

// ---- 导出 / 导入 ----
const importing = ref(false);
const importText = ref('');
const importError = ref(false);
const exportPlan = async () => {
  await copyText(store.exportJson());
};
const importPlan = () => {
  try {
    store.importJson(importText.value);
    importing.value = false;
    importText.value = '';
    importError.value = false;
  } catch {
    importError.value = true;
  }
};

// ---- 窄屏：汇总固定在底部 ----
const narrow = ref(false);
const summaryDrawer = ref(false);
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
        <h1>{{ i18n.t('plan.title') }}</h1>
        <p class="panel-sub">{{ i18n.t('plan.subtitle') }}</p>
      </div>
    </header>

    <div class="panel-body bp-body">
      <n-alert v-if="data.bookError.value" type="error" :title="i18n.t('types.loadFailed')">{{
        data.bookError.value
      }}</n-alert>

      <PlanCrew
        :data="data"
        :name-of="nameOf"
        @manage="((profileTab = 'character'), (profileDrawer = true))"
      />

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
          <span>{{ i18n.t('plan.add.quantity') }}</span>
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
      </div>

      <ul v-if="store.state.targets.length" class="plan-targets">
        <li v-for="target in store.state.targets" :key="target.typeID">
          <TypeLabel :type-id="target.typeID" :name="nameOf(target.typeID)" />
          <n-input-number
            :value="target.quantity"
            :min="1"
            :precision="0"
            size="tiny"
            style="width: 100px"
            @update:value="(v: number | null) => store.setTargetQuantity(target.typeID, v ?? 1)"
          />
          <n-button
            size="tiny"
            quaternary
            :aria-label="i18n.t('plan.add.remove')"
            @click="store.removeTarget(target.typeID)"
            >✕</n-button
          >
        </li>
      </ul>

      <PlanOptimizeBar
        v-if="plan && summary && store.state.targets.length"
        :objective="store.state.objective"
        :slot-hour-value="store.state.slotHourValue"
        :plan="plan"
        :summary="summary"
        :optimal="data.optimal.value"
        :optimal-summary="data.optimalSummary.value"
        :disagreements="data.disagreements.value.size"
        :only-disagree="onlyDisagree"
        :can-reset="canReset"
        :loading="data.pricesLoading.value || !data.optimal.value"
        :name-of="nameOf"
        @objective="(value) => store.setObjective(value)"
        @slot="(value) => store.setSlotHourValue(value)"
        @adopt="adopt"
        @reset="store.resetAuto()"
        @filter="(value) => (onlyDisagree = value)"
      />

      <div class="bp-row plan-tools">
        <n-button size="small" :disabled="!store.state.targets.length" @click="setAll('buy')">{{
          i18n.t('plan.tools.allBuy')
        }}</n-button>
        <n-button size="small" :disabled="!store.state.targets.length" @click="setAll('build')">{{
          i18n.t('plan.tools.allBuild')
        }}</n-button>
        <n-button size="small" :disabled="!canReset" @click="store.resetAuto()">{{
          i18n.t('plan.tools.reset')
        }}</n-button>
        <n-button size="small" quaternary @click="collapsed = new Set()">{{
          i18n.t('plan.tools.expandAll')
        }}</n-button>
        <n-button
          size="small"
          quaternary
          @click="collapsed = new Set(rows.filter((r) => r.expandable).map((r) => r.typeID))"
          >{{ i18n.t('plan.tools.collapseAll') }}</n-button
        >
        <span class="plan-spacer" />
        <n-button size="small" quaternary @click="exportPlan">{{
          i18n.t('plan.tools.export')
        }}</n-button>
        <n-button size="small" quaternary @click="importing = !importing">{{
          i18n.t('plan.tools.import')
        }}</n-button>
        <n-button
          size="small"
          quaternary
          :disabled="!store.state.targets.length"
          @click="store.clearTargets()"
          >{{ i18n.t('plan.tools.clear') }}</n-button
        >
      </div>
      <div v-if="importing" class="bp-row">
        <n-input
          v-model:value="importText"
          type="textarea"
          :rows="3"
          :placeholder="i18n.t('plan.tools.importHint')"
          style="flex: 1 1 320px"
        />
        <n-button size="small" type="primary" @click="importPlan">{{
          i18n.t('plan.tools.importApply')
        }}</n-button>
        <span v-if="importError" class="bp-warn">{{ i18n.t('plan.tools.importError') }}</span>
      </div>

      <n-skeleton v-if="!data.bookReady.value && !data.bookError.value" text :repeat="4" />
      <p v-else-if="!store.state.targets.length" class="bp-note plan-empty">
        {{ i18n.t('plan.empty') }}
      </p>

      <div v-else-if="plan && summary" class="plan-main">
        <div class="plan-left">
          <n-radio-group v-model:value="view" size="small" class="plan-view">
            <n-radio-button value="flow">{{ i18n.t('plan.flow.viewFlow') }}</n-radio-button>
            <n-radio-button value="list">{{ i18n.t('plan.flow.viewList') }}</n-radio-button>
          </n-radio-group>
          <PlanFlow
            v-if="view === 'flow'"
            :plan="plan"
            :collapsed="collapsed"
            :compares="data.compares.value"
            :prices="data.materialPrices.value"
            :name-of="nameOf"
            :prices-loading="data.pricesLoading.value"
            :evaluations="data.optimal.value?.evaluations"
            :inventions="store.state.inventions"
            :decryptors="data.pricedDecryptors.value"
            :env="data.env.value"
            :only="onlyDisagree ? data.disagreements.value : undefined"
            @method="(typeID, method) => store.setMethod(typeID, method)"
            @invention="(typeID, patch) => store.setInventionPrefs(typeID, patch)"
            @toggle="toggle"
          />
          <div v-if="view === 'list'" class="plan-tree-head" aria-hidden="true">
            <span>{{ i18n.t('plan.tree.colItem') }}</span>
            <span class="num">{{ i18n.t('plan.tree.colQty') }}</span>
            <span>{{ i18n.t('plan.tree.colCompare') }}</span>
            <span>{{ i18n.t('plan.tree.colMethod') }}</span>
          </div>
          <PlanTree
            v-if="view === 'list'"
            :rows="rows"
            :compares="data.compares.value"
            :prices="data.materialPrices.value"
            :name-of="nameOf"
            :prices-loading="data.pricesLoading.value"
            :evaluations="data.optimal.value?.evaluations"
            :inventions="store.state.inventions"
            :decryptors="data.pricedDecryptors.value"
            :env="data.env.value"
            @method="(typeID, method) => store.setMethod(typeID, method)"
            @invention="(typeID, patch) => store.setInventionPrefs(typeID, patch)"
            @toggle="toggle"
          />
          <p class="bp-note">{{ i18n.t('plan.tree.compareNote') }}</p>
        </div>
        <PlanSummary
          v-if="!narrow"
          class="plan-right"
          :plan="plan"
          :summary="summary"
          :name-of="nameOf"
          :prices-loading="data.pricesLoading.value"
          :progress="data.priceProgress.value"
          :schedule="data.assignment.value"
        />
      </div>

      <template v-if="plan && summary">
        <div class="eve-tabs plan-tabs" role="tablist">
          <button
            v-for="name in [
              'jobs',
              'batches',
              'shopping',
              'facilities',
              'profiles',
              'library',
            ] as const"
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
        <section v-show="tab === 'jobs'">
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
        <section v-show="tab === 'batches'">
          <PlanBatches
            :surplus="data.surplus.value"
            :rounds="store.state.crew.rounds"
            :carry="store.state.crew.carry"
            :preview="data.roundsPreview.value"
            :name-of="nameOf"
            :prices="data.materialPrices.value"
            :prices-loading="data.pricesLoading.value"
            @rounds="(value) => store.setRounds(value)"
            @carry="(value) => store.setCarry(value)"
          />
        </section>
        <section v-show="tab === 'shopping'">
          <ShoppingList
            :lines="data.shopping.value"
            :plan="plan"
            :name-of="nameOf"
            :self-sources="store.state.selfSources"
            :overrides="data.priceProfile.value.overrides"
            @self="(typeID, source) => store.setSelfSource(typeID, source)"
            @override="setOverride"
          />
        </section>
        <section v-show="tab === 'facilities'">
          <FacilityPanel
            :facilities="profiles.facilities"
            :selected="store.state.facilities"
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
            :hub-key-of="hubKeyOf"
            @character="(id) => store.chooseCharacter(id)"
            @price="(id) => store.choosePrice(id)"
            @manage="profileDrawer = true"
          />
        </section>
        <section v-show="tab === 'library'">
          <PlanLibrary
            :owned="data.owned"
            :name-of="nameOf"
            :stock-value="stockValue"
            :stock-items="stockUsed.length"
          />
        </section>
      </template>
    </div>

    <!-- 窄屏：汇总固定在底部，点开看全部 -->
    <div v-if="narrow && plan && summary" class="plan-bar" @click="summaryDrawer = true">
      <span
        >{{ i18n.t('plan.summary.profit') }}
        <b :class="{ 'is-negative': summary.profit < 0 }"
          ><PriceText inline :value="summary.profit" /></b
      ></span>
      <span v-if="summary.perCriticalHour !== undefined" class="plan-bar-hour"
        >{{ i18n.t('plan.summary.perCriticalHourShort') }}
        <PriceText inline compact :value="summary.perCriticalHour"
      /></span>
      <span class="plan-bar-more">▴</span>
    </div>
    <n-drawer v-if="plan && summary" v-model:show="summaryDrawer" placement="bottom" height="75%">
      <n-drawer-content :title="i18n.t('plan.summary.title')" closable>
        <PlanSummary
          :plan="plan"
          :summary="summary"
          :name-of="nameOf"
          :prices-loading="data.pricesLoading.value"
          :progress="data.priceProgress.value"
          :schedule="data.assignment.value"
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
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.plan-targets li {
  display: flex;
  align-items: center;
  gap: var(--s2);
  padding: 2px var(--s2);
  border: 1px solid var(--line);
  border-radius: 4px;
}
.plan-tools {
  align-items: center;
}
.plan-spacer {
  flex: 1;
}
.plan-empty {
  padding: var(--s6) 0;
  text-align: center;
}
.plan-main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: var(--s4);
  align-items: start;
}
.plan-left {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: var(--s2);
}
.plan-right {
  position: sticky;
  top: calc(var(--topbar-h, 48px) + var(--s3));
}
.plan-view {
  margin-bottom: var(--s2);
}
.plan-tree-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 84px minmax(150px, 220px) auto;
  gap: var(--s3);
  padding: var(--s1) var(--s2);
  font-size: var(--t-xs);
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.plan-tabs {
  margin-top: var(--s3);
}
.plan-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  padding: var(--s3) var(--s4);
  background: var(--panel);
  border-top: 1px solid var(--line-strong);
  font-size: var(--t-sm);
  cursor: pointer;
}
.plan-bar b {
  color: var(--ok);
}
.plan-bar b.is-negative {
  color: var(--danger);
}
@media (max-width: 900px) {
  .plan-main {
    grid-template-columns: minmax(0, 1fr);
  }
  .plan-tree-head {
    display: none;
  }
  .plan-page {
    padding-bottom: 56px;
  }
}
</style>
