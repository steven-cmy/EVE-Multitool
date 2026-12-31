<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import type { NpcSells } from '@/core/capabilities/prices';
import type { SdeType } from '@/core/sde';
import { loadNpcSells } from '@/modules/items/domain/sources';
import { formatQuantity } from '@/shared/price/format';
import PriceText from '@/shared/price/PriceText.vue';
import TabError from '../TabError.vue';
import BlueprintTag from '../BlueprintTag.vue';

/** NPC 出售：价格和多少座空间站在卖，各处的单在市场标签里看。NPC 卖的蓝图都是原版 */
const props = defineProps<{ type: SdeType; blueprint: boolean }>();
const emit = defineEmits<{ loaded: [] }>();
const { locale } = useI18n();

const sells = shallowRef<NpcSells>();
const error = ref<string>();
const load = async () => {
  const typeID = props.type.typeID;
  sells.value = undefined;
  error.value = undefined;
  try {
    const result = await loadNpcSells(typeID);
    if (props.type.typeID !== typeID) return;
    sells.value = result ?? { orders: [], oldestAt: 0 };
    emit('loaded');
  } catch (reason) {
    if (props.type.typeID === typeID) error.value = (reason as Error).message;
  }
};
watch(() => props.type.typeID, load, { immediate: true });

const about = computed(() => {
  const orders = sells.value?.orders ?? [];
  if (!orders.length) return undefined;
  const prices = orders.map(({ price }) => price);
  return {
    low: Math.min(...prices),
    high: Math.max(...prices),
    stations: new Set(orders.map((order) => order.location_id)).size,
  };
});
/** 有的东西只在个别星域卖，所以这一次看全部星域；不改玩家自己选的范围 */
const market = computed(() => ({
  name: 'types-showinfo',
  params: { typeid: props.type.typeID },
  query: { tab: 'market', scope: 'universe' },
}));
const time = computed(() =>
  new Date(sells.value?.oldestAt ?? 0).toLocaleString(locale.value, {
    dateStyle: 'short',
    timeStyle: 'short',
  }),
);
</script>

<template>
  <TabError v-if="error" :message="error" @retry="load" />
  <n-spin v-else-if="!sells" size="small" />
  <p v-else-if="about" data-test="npc-sells">
    <span>
      <PriceText :value="about.low" inline />
      <template v-if="about.high > about.low"> – <PriceText :value="about.high" inline /></template>
    </span>
    <BlueprintTag v-if="blueprint" />
    <span>{{
      $t('types.sources.stations', { count: formatQuantity(about.stations, locale) })
    }}</span>
    <RouterLink :to="market">{{ $t('types.sources.inMarket') }}</RouterLink>
    <small>{{ $t('types.lp.updated', { date: time }) }}</small>
  </p>
</template>

<style scoped>
p {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s4);
  align-items: baseline;
  margin: 0;
}
small {
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
