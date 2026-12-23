<script setup lang="ts">
import { TabError } from '@/modules/items';
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  getBlueprint,
  getBlueprintByProduct,
  type BlueprintActivity,
  type SdeBlueprint,
} from '@/core/industry';
import { getType, pickLocale, type SdeType } from '@/core/sde';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { industryImportLocation, importableActivity } from '@/modules/industry/domain/importLink';
import { reactionLocation } from '@/modules/industry/domain/jobs/reaction/entry';
import { planLocation } from '@/modules/industry/domain/plan/entry';
import { loadBlueprintMap } from '@/modules/industry/store/useBlueprintTable';
import { useTypeNames } from '@/shared/type/useTypeNames';
import { inventionOrReverseLocation, isRelicGroup } from '@/modules/industry/domain/jobs/reverse/entry';
import { inventionSourcesOf } from '@/modules/industry/domain/jobs/invention/invention';
import ActivityBlock from './ActivityBlock.vue';
import MarketOptions from '@/shared/market/MarketOptions.vue';
import { useItemPrices } from '@/shared/market/useItemPrices';
import { useMarketPageStore } from '@/shared/market/MarketPageStore';
import { usePriceBasis } from '@/shared/market/usePriceBasis';

/**
 * 工业标签：制造 / 反应这个物品需要的材料和技能。
 * 这里只展示单流程、0 ME 的结果；要调 ME、流程数等更多计算，点“导入”进工业工具。
 */
const props = defineProps<{ type: SdeType }>();

const router = useRouter();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

interface Source {
  activity: Extract<BlueprintActivity, 'manufacturing' | 'reaction'>;
  blueprint: SdeBlueprint;
  name: string;
}

const { nameOf, rowOf } = useTypeNames();
const sources = ref<Source[]>([]);
/** 蓝图 typeID → 能发明它的 T1 蓝图（T2 物品页的入口） */
const inventedFrom = ref<Map<number, number[]>>(new Map());
const loading = ref(true);
const error = ref<string>();
/** 详情页固定按单流程、0 ME 展示 */
const ME = 0;
const RUNS = 1;
const basis = usePriceBasis('type-industry-price-basis', 'sellBest');
const priceIds = computed(() => [
  ...new Set(
    sources.value.flatMap((source) =>
      (source.blueprint.activities[source.activity]?.materials ?? []).map((entry) => entry.typeID),
    ),
  ),
]);
// 标签显示在市场页里，用市场页选的星系
const marketPage = useMarketPageStore();
const { prices } = useItemPrices(priceIds, basis, () => marketPage.location);

const load = async () => {
  loading.value = true;
  error.value = undefined;
  sources.value = [];
  inventedFrom.value = new Map();
  const typeID = props.type.typeID;
  try {
    const result: Source[] = [];
    for (const activity of ['manufacturing', 'reaction'] as const) {
      const refs = await getBlueprintByProduct(typeID, activity);
      for (const bpRef of refs) {
        const [blueprint, blueprintType] = await Promise.all([
          getBlueprint(bpRef.blueprintTypeID),
          getType(bpRef.blueprintTypeID),
        ]);
        if (blueprint?.activities[activity]) {
          result.push({
            activity,
            blueprint,
            name: blueprintType ? pickLocale(blueprintType.name, lang.value) : String(bpRef.blueprintTypeID),
          });
        }
      }
    }
    if (typeID === props.type.typeID) {
      sources.value = result;
    }
    const table = await loadBlueprintMap().catch(() => undefined);
    if (table && typeID === props.type.typeID) {
      inventedFrom.value = new Map(
        result.map((source) => [source.blueprint.blueprintTypeID, inventionSourcesOf(source.blueprint.blueprintTypeID, table.values())]),
      );
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};

watch(() => props.type.typeID, load, { immediate: true });

const openReaction = (blueprintTypeID: number) => {
  void router.push(reactionLocation(blueprintTypeID, RUNS));
};

const addToPlan = () => {
  void router.push(planLocation(props.type.typeID));
};

const importToTool = () => {
  void router.push(
    industryImportLocation({
      typeID: props.type.typeID,
      activity: 'manufacturing',
      me: ME,
      runs: RUNS,
    }),
  );
};
</script>

<template>
  <n-spin v-if="loading" size="small" />
  <TabError v-else-if="error" :message="error" @retry="load" />
  <n-empty v-else-if="sources.length === 0" :description="$t('types.industry.none')" />
  <div v-else class="industry-tab">
    <MarketOptions v-model="basis" />
    <section v-for="(source, index) in sources" :key="source.blueprint.blueprintTypeID" class="industry-source">
      <header class="industry-source-head">
        <h3>{{ $t(`types.process.activity.${source.activity}`) }}</h3>
        <span class="industry-blueprint">
          {{ $t('types.industry.blueprint') }}
          <TypeLabel :type-id="source.blueprint.blueprintTypeID" :name="source.name" :icon="false" />
        </span>
        <n-button v-if="index === 0" size="small" @click="addToPlan">{{ $t('types.industry.addToPlan') }}</n-button>
      </header>

      <div v-if="source.activity === 'manufacturing'" class="industry-controls">
        <n-button
          v-if="importableActivity(source.activity)"
          type="primary"
          size="small"
          @click="importToTool"
        >
          {{ $t('types.industry.import') }}
        </n-button>
      </div>
      <p v-if="inventedFrom.get(source.blueprint.blueprintTypeID)?.length" class="industry-note">
        <span v-for="from in inventedFrom.get(source.blueprint.blueprintTypeID)" :key="from" class="industry-invent">
          <TypeLabel :type-id="from" :name="nameOf(from)" :icon="false" />
          <n-button size="small" type="primary" @click="router.push(inventionOrReverseLocation(rowOf(from)?.[3], from, source.blueprint.blueprintTypeID))">
            {{ $t(isRelicGroup(rowOf(from)?.[3]) ? 'types.process.import.reverseOf' : 'types.process.import.inventionOf') }}
          </n-button>
        </span>
      </p>
      <div v-if="source.activity === 'reaction'" class="industry-controls">
        <n-button type="primary" size="small" @click="openReaction(source.blueprint.blueprintTypeID)">
          {{ $t('types.industry.openReaction') }}
        </n-button>
      </div>

      <ActivityBlock
        :activity="source.activity"
        :data="source.blueprint.activities[source.activity]!"
        :me="ME"
        :runs="RUNS"
        :prices="prices"
      />
    </section>
  </div>
</template>

<style scoped>
.industry-tab {
  display: flex;
  flex-direction: column;
  gap: var(--s8, 2rem);
}

/* 制造 / 反应等不同来源之间用粗一点的分隔线分区 */
.industry-tab > .industry-source + .industry-source {
  padding-top: var(--s7, 1.5rem);
  border-top: 4px double var(--line);
}

.industry-source-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--s3) var(--s6);
  margin-bottom: var(--s4);
}

.industry-source-head h3 {
  margin: 0;
  font-size: var(--t-md);
  letter-spacing: 0.06em;
}

.industry-blueprint {
  display: inline-flex;
  align-items: center;
  gap: var(--s3);
  color: var(--muted);
  font-size: var(--t-sm, 0.875rem);
}

.industry-controls {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: var(--s4) var(--s6);
  margin-bottom: var(--s5);
}

.industry-controls label {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  font-size: var(--t-xs);
  color: var(--dim);
}

.industry-controls :deep(.n-input-number) {
  width: 7rem;
}

.industry-note {
  margin: 0 0 var(--s5);
  color: var(--muted);
  font-size: var(--t-sm, 0.875rem);
}
</style>
