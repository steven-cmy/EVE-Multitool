<script setup lang="ts">
import { ref, watch } from 'vue';
import type { SdeType } from '@/core/sde';
import { loadNpcSells } from '@/modules/items/domain/sources';
import PriceText from '@/shared/price/PriceText.vue';
import FinePrint from '@/shared/ui/FinePrint.vue';

/** 远程购买：在游戏的技能窗口直接买，买后自动吸收。游戏里的加价没有查到，只给 NPC 最低卖价作参照 */
const props = defineProps<{ type: SdeType; blueprint: boolean }>();

const lowest = ref<number>();
watch(
  () => props.type.typeID,
  async (typeID) => {
    lowest.value = undefined;
    // 取不到时不写价格；错误和重试在「NPC 出售」里
    const orders = (await loadNpcSells(typeID).catch(() => undefined))?.orders ?? [];
    if (props.type.typeID !== typeID || orders.length === 0) return;
    lowest.value = orders.reduce((low, { price }) => Math.min(low, price), Infinity);
  },
  { immediate: true },
);
</script>

<template>
  <p>{{ $t('types.sources.directHow') }}</p>
  <p v-if="lowest !== undefined" class="price" data-test="direct-price">
    <span>{{ $t('types.sources.directPrice') }}</span>
    <PriceText :value="lowest" inline />
  </p>
  <FinePrint>{{ $t('types.sources.directNote') }}</FinePrint>
</template>

<style scoped>
p {
  margin: 0;
}
.price {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s3);
  margin-top: var(--s2);
}
</style>
