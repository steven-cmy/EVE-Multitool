<script setup lang="ts">
/** 树状图里精炼节点和矿的卡片内容；数字都取自精炼的搭配，和精炼标签页一样 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { RefiningMix, RefiningOre } from '@/modules/industry/domain/plan/refining';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';
import TypeImage from '@/shared/type/TypeImage.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import PlanSource from './PlanSource.vue';
import { useRefineInfo } from './useRefineInfo';
import LocationLink from '@/shared/location/LocationLink.vue';

const props = defineProps<{
  mix: RefiningMix;
  /** 不给就是精炼节点 */
  ore?: RefiningOre;
  nameOf: (typeID: number) => string;
  systemName: (systemID: number) => string;
}>();
const emit = defineEmits<{ details: [] }>();
const i18n = useI18n();
const { amount, oreSources, setOreSource, leftOf } = useRefineInfo();
const left = computed(() => leftOf(props.mix));
const leftList = computed(() => left.value.map((entry) => `${props.nameOf(entry.typeID)} × ${amount(entry.quantity)}`).join('\n'));
const leftWorth = computed(() => left.value.reduce((sum, entry) => sum + entry.goods, 0));
</script>

<template>
  <template v-if="ore">
    <div class="refine-title" :title="nameOf(ore.typeID)">
      <TypeImage :typeid="ore.typeID" class="refine-icon" />
      <span class="refine-name" @click.stop><TypeLabel :type-id="ore.typeID" :name="nameOf(ore.typeID)" :icon="false" /></span>
    </div>
    <div class="refine-line">
      <span class="num">
        {{ amount(ore.quantity) }}
        <template v-if="Number.isFinite(ore.unitPrice)"> × <PriceText inline compact currency="" :value="ore.unitPrice" /></template>
      </span>
      <b class="num"><PriceText inline compact :value="ore.cost" /></b>
    </div>
    <div class="refine-line" @click.stop>
      <PlanSource :value="ore.mined ? 'mine' : 'buy'" :options="oreSources" :label="i18n.t('plan.tree.method')" @change="(value) => setOreSource(ore!.typeID, value)" />
      <span v-if="ore.seconds" class="refine-soft">{{ i18n.t('plan.refine.mineTime', { time: formatJobDuration(ore.seconds) }) }}</span>
      <span v-else-if="ore.owned" class="refine-soft">{{ i18n.t('plan.refine.owned', { n: amount(ore.owned) }) }}</span>
    </div>
  </template>
  <template v-else>
    <div class="refine-title">
      <span>{{ i18n.t('plan.refine.source') }}<small v-if="mix.place > 0"> · <LocationLink star-map :name="systemName(mix.place)" :system-id="mix.place" /></small></span>
      <button type="button" class="refine-link" @click.stop="emit('details')">{{ i18n.t('plan.refine.details') }}</button>
    </div>
    <div class="refine-line">
      <span>{{ i18n.t('plan.refine.ore') }}</span>
      <b class="num"><PriceText inline compact :value="mix.oreCost" /></b>
    </div>
    <div class="refine-line">
      <span>{{ i18n.t('plan.refine.tax') }}</span>
      <span class="num"><PriceText inline compact :value="mix.tax" /></span>
    </div>
    <div v-if="left.length" class="refine-line" :title="leftList">
      <span class="refine-left">{{ i18n.t('plan.refine.leftKinds', { n: left.length }) }}</span>
      <span class="num"><PriceText inline compact :value="leftWorth" /></span>
    </div>
  </template>
</template>

<style scoped>
.refine-title {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  height: 34px;
  font-size: 13px;
  font-weight: 600;
  line-height: 17px;
}
.refine-title small {
  font-weight: 400;
  color: var(--muted);
}
.refine-icon {
  width: 32px;
  height: 32px;
  flex: none;
}
.refine-name {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
}
.refine-name :deep(*) {
  white-space: normal;
}
.refine-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  white-space: nowrap;
}
.refine-soft {
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--muted);
}
.refine-left {
  text-decoration: underline dotted;
}
.refine-link {
  margin-left: auto;
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
  font: inherit;
  font-size: 12px;
  font-weight: 400;
  cursor: pointer;
}
</style>
