<template>
  <span v-if="goods.typeID === ISK">{{ number(goods.count) }} ISK</span>
  <span v-else class="goods">
    <TypeLabel :type-id="goods.typeID" :name="nameOf(goods.typeID)" />
    <span class="count">× {{ number(goods.count) }}</span>
  </span>
  <small v-if="minutes" class="muted">{{ $t('dungeon.minutes', { minutes }) }}</small>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useTypeNames } from '@/shared/type/useTypeNames';
import type { Goods } from '../domain/data';

/** 一样物品和数量；ISK 在 SDE 里也是物品，直接写金额 */
defineProps<{ goods: Goods; /** 限时奖励的时限 */ minutes?: number }>();
const ISK = 29;
const { nameOf } = useTypeNames();
const { locale } = useI18n();
const number = (value: number) => value.toLocaleString(locale.value);
</script>

<style scoped>
.goods {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 var(--s2);
}
.count {
  white-space: nowrap;
}
small {
  display: block;
  font-size: var(--t-xs);
}
</style>
