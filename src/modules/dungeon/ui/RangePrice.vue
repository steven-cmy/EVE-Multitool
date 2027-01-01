<template>
  <span class="range-price"
    ><PriceText inline :currency="currency" :value="value[0]" /><template
      v-if="value[1] === Infinity"
      >+</template
    ><template v-else-if="round(value[1]) !== round(value[0])"
      >–<PriceText inline currency="" :value="value[1]" /></template
  ></span>
</template>

<script setup lang="ts">
import PriceText from '@/shared/price/PriceText.vue';
import type { Range } from '../domain/spawns';

/** 最低到最高的金额；一样时只写一个。`currency`：前面写的单位，默认 ISK */
withDefaults(defineProps<{ value: Range; currency?: string }>(), { currency: 'ISK' });
/** 写到分，写出来一样的算一样 */
const round = (value: number) => Math.round(value * 100);
</script>
