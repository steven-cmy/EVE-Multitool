<template>
  <p class="total">
    <strong>{{ title }}</strong>
    {{ $t('dungeon.mining.count', { count: number(totals.count) }) }} ·
    {{ totals.volume ? cubic(totals.volume) : $t('dungeon.mining.unknown') }}
    <template v-if="totals.each">
      · <PriceText inline :value="totals.value" /> ·
      <PriceText inline currency="ISK/m³" :value="totals.each" />
    </template>
    <small v-if="totals.partial" class="muted">
      {{ $t('dungeon.rats.incomplete') }}
      <HelpHint :label="$t('dungeon.help')">{{ $t('dungeon.mining.partial') }}</HelpHint>
    </small>
  </p>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import PriceText from '@/shared/price/PriceText.vue';
import HelpHint from '@/shared/ui/HelpHint.vue';
import { type Ore, oreTotals } from '../domain/mining';
import { useDungeonText } from './useDungeons';

/** 采集的小计：几颗、多少立方米、值多少、每立方米值多少 */
const props = defineProps<{
  ores: readonly Ore[];
  prices: ReadonlyMap<number, number>;
  title: string;
}>();
const { cubic, number } = useDungeonText(() => undefined);
const totals = computed(() => oreTotals(props.ores, props.prices));
</script>

<style scoped>
.total {
  margin: var(--s1) 0;
  padding: var(--s1) var(--s2);
  font-size: var(--t-sm);
  background: var(--panel-inset);
}
small {
  display: block;
}
</style>
