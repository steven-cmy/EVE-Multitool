<template>
  <span class="range-price"
    ><PriceText inline :value="value[0]" /><template v-if="value[1] === Infinity">+</template
    ><template v-else-if="value[1] !== value[0]"
      >–<PriceText inline currency="" :value="value[1]" /></template
  ></span>
</template>

<script setup lang="ts">
import PriceText from '@/shared/price/PriceText.vue';
import type { Range } from '../domain/spawns';

/** 最低到最高的金额；一样时只写一个 */
defineProps<{ value: Range }>();
</script>
