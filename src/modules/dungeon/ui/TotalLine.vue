<template>
  <p class="total">
    <strong>{{ title }}</strong>
    {{ $t('dungeon.rats.count', { count: range(totals.count) }) }} ·
    <!-- 一种也查不到数值时不写 0 -->
    <template v-if="totals.partial && !totals.hp[1]">{{
      $t('dungeon.rats.statsUnknown')
    }}</template>
    <template v-else>
      {{ $t('dungeon.rats.hp') }} {{ range(totals.hp) }} · {{ $t('dungeon.rats.dps') }}
      {{ range(totals.dps) }} ·
      <RangePrice :value="totals.bounty" />
      <small v-if="totals.partial" class="muted">
        {{ $t('dungeon.rats.incomplete') }}
        <HelpHint :label="$t('dungeon.help')">{{ $t('dungeon.rats.partial') }}</HelpHint>
      </small>
    </template>
  </p>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import type { Totals } from '../domain/spawns';
import RangePrice from './RangePrice.vue';
import { useRatText } from './useRatText';

/** 小计：几只、总血量、每秒伤害、赏金，几种之一时是最低到最高 */
defineProps<{ totals: Totals; title: string }>();
const { range } = useRatText(() => undefined);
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
