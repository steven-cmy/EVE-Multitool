<script setup lang="ts">
import { TabError } from '@/modules/items';
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { getBlueprint, type BlueprintActivity, type SdeBlueprint } from '@/core/industry';
import type { SdeType } from '@/core/sde';
import { industryImportLocation, importableActivity } from '@/modules/industry/domain/importLink';
import { copyingLocation, isCopyingActivity } from '@/modules/industry/domain/jobs/copying/entry';
import { researchActivityKind, researchLocation } from '@/modules/industry/domain/jobs/research/entry';
import { isInventionActivity } from '@/modules/industry/domain/jobs/invention/entry';
import { isReactionActivity, reactionLocation } from '@/modules/industry/domain/jobs/reaction/entry';
import { inventionOrReverseLocation, isRelicGroup } from '@/modules/industry/domain/jobs/reverse/entry';
import { inventionSourcesOf } from '@/modules/industry/domain/jobs/invention/invention';
import { loadBlueprintMap } from '@/modules/industry/store/useBlueprintTable';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useTypeNames } from '@/shared/type/useTypeNames';
import ActivityBlock from './ActivityBlock.vue';
import MarketOptions from '@/shared/market/MarketOptions.vue';
import { useItemPrices } from '@/shared/market/useItemPrices';
import { useMarketPageStore } from '@/shared/market/MarketPageStore';
import { usePriceBasis } from '@/shared/market/usePriceBasis';

/**
 * 流程标签：蓝图 / 反应配方的每个活动（制造、反应、发明、拷贝、研究）的输入、输出、技能和时间。
 * 活动有对应的计算工具（制造、发明进工业工具，材料 / 时间效率研究进研究工具，复制进复制工具）时显示“打开”按钮，其余显示暂无工具。
 */
const props = defineProps<{ type: SdeType }>();

const router = useRouter();

const ACTIVITY_ORDER: BlueprintActivity[] = [
  'manufacturing',
  'reaction',
  'invention',
  'copying',
  'research_material',
  'research_time',
];

const { nameOf, rowOf } = useTypeNames();
const blueprint = ref<SdeBlueprint>();
/** 这个蓝图本身可以由哪些 T1 蓝图发明出来（T2 蓝图页的入口） */
const inventionSources = ref<number[]>([]);
const loading = ref(true);
const error = ref<string>();

const load = async () => {
  loading.value = true;
  error.value = undefined;
  blueprint.value = undefined;
  inventionSources.value = [];
  const typeID = props.type.typeID;
  try {
    const record = await getBlueprint(typeID);
    if (typeID === props.type.typeID) {
      blueprint.value = record;
    }
    const table = await loadBlueprintMap().catch(() => undefined);
    if (table && typeID === props.type.typeID) {
      inventionSources.value = inventionSourcesOf(typeID, table.values());
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};

watch(() => props.type.typeID, load, { immediate: true });

/** 和工业标签一样：单流程、0 ME 的原始数值，材料表显示物品 / 数量 / 总价 + 总计，价格口径共用同一个选项 */
const basis = usePriceBasis('type-industry-price-basis', 'sellBest');
const priceIds = computed(() => [
  ...new Set(
    ACTIVITY_ORDER.flatMap((activity) =>
      (blueprint.value?.activities[activity]?.materials ?? []).map((entry) => entry.typeID),
    ),
  ),
]);
// 标签显示在市场页里，用市场页选的星系
const marketPage = useMarketPageStore();
const { prices } = useItemPrices(priceIds, basis, () => marketPage.location);

const activities = computed(() =>
  ACTIVITY_ORDER.filter((activity) => blueprint.value?.activities[activity]).map((activity) => ({
    activity,
    data: blueprint.value!.activities[activity]!,
  })),
);

/** 导入的“产物”：蓝图制造出的物品（发明也是从这个物品的蓝图出发） */
const importProduct = computed(
  () => blueprint.value?.activities.manufacturing?.products?.[0]?.typeID,
);

const canImport = (activity: BlueprintActivity) =>
  isInventionActivity(activity) ||
  (importableActivity(activity) && importProduct.value !== undefined) ||
  researchActivityKind(activity) !== undefined ||
  isCopyingActivity(activity) ||
  isReactionActivity(activity);

const importTo = (activity: BlueprintActivity) => {
  if (isInventionActivity(activity)) {
    void router.push(inventionOrReverseLocation(props.type.groupID, props.type.typeID));
    return;
  }
  if (isReactionActivity(activity)) {
    void router.push(reactionLocation(props.type.typeID));
    return;
  }
  if (isCopyingActivity(activity)) {
    void router.push(copyingLocation(props.type.typeID));
    return;
  }
  const researchKind = researchActivityKind(activity);
  if (researchKind) {
    void router.push(researchLocation(props.type.typeID, researchKind));
    return;
  }
  if (!importableActivity(activity) || importProduct.value === undefined) {
    return;
  }
  void router.push(industryImportLocation({ typeID: importProduct.value, activity }));
};
</script>

<template>
  <n-spin v-if="loading" size="small" />
  <TabError v-else-if="error" :message="error" @retry="load" />
  <n-empty v-else-if="activities.length === 0" :description="$t('types.process.none')" />
  <div v-else class="process-tab">
    <MarketOptions v-model="basis" />
    <section v-if="inventionSources.length" class="process-section">
      <header class="process-head">
        <h3>{{ $t('types.process.activity.invention') }}</h3>
        <span v-for="source in inventionSources" :key="source" class="process-invent-source">
          <TypeLabel :type-id="source" :name="nameOf(source)" :icon="false" />
          <n-button type="primary" size="small" @click="router.push(inventionOrReverseLocation(rowOf(source)?.[3], source, props.type.typeID))">
            {{ $t(isRelicGroup(rowOf(source)?.[3]) ? 'types.process.import.reverseOf' : 'types.process.import.inventionOf') }}
          </n-button>
        </span>
      </header>
    </section>
    <section v-for="entry in activities" :key="entry.activity" class="process-section">
      <header class="process-head">
        <h3>{{ $t(`types.process.activity.${entry.activity}`) }}</h3>
        <n-button v-if="canImport(entry.activity)" type="primary" size="small" @click="importTo(entry.activity)">
          {{ $t(entry.activity === 'invention' && isRelicGroup(props.type.groupID) ? 'types.process.import.reverse' : `types.process.import.${entry.activity}`) }}
        </n-button>
        <span v-else class="process-no-tool">{{ $t('types.process.noTool') }}</span>
      </header>
      <ActivityBlock :activity="entry.activity" :data="entry.data" :me="0" :runs="1" :prices="prices" />
    </section>
  </div>
</template>

<style scoped>
.process-tab {
  display: flex;
  flex-direction: column;
  gap: var(--s8, 2rem);
}

/* 不同活动之间用分隔线分区 */
.process-tab > .process-section + .process-section {
  padding-top: var(--s7, 1.5rem);
  border-top: 4px double var(--line);
}

.process-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--s3) var(--s6);
  margin-bottom: var(--s4);
}

.process-head h3 {
  margin: 0;
  font-size: var(--t-md);
  letter-spacing: 0.06em;
}

.process-invent-source {
  display: inline-flex;
  align-items: center;
  gap: var(--s3);
}

.process-no-tool {
  color: var(--dim);
  font-size: var(--t-xs);
}
</style>
