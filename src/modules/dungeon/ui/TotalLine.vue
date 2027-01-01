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
      <template v-if="each">
        · <RangePrice :currency="unit" :value="each" data-test="worth" />
        <HelpHint v-if="explain" :label="$t('dungeon.help')">{{
          mix
            ? $t('dungeon.rats.worth.ehp', { fit: mix.name, damage: mixText })
            : $t('dungeon.rats.worth.hp', { tab: $t('dungeon.panel.check') })
        }}</HelpHint>
      </template>
      <small v-if="totals.partial" class="muted">
        {{ $t('dungeon.rats.incomplete') }}
        <HelpHint :label="$t('dungeon.help')">{{ $t('dungeon.rats.partial') }}</HelpHint>
      </small>
    </template>
  </p>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue';
import { useI18n } from 'vue-i18n';
import HelpHint from '@/shared/ui/HelpHint.vue';
import { byDamage, type Group, totals as totalsOf, worth } from '../domain/spawns';
import { FIT_MIX } from './fitMix';
import RangePrice from './RangePrice.vue';
import { useRatText } from './useRatText';

/**
 * 小计：几只、总血量、每秒伤害、赏金，几种之一时是最低到最高。
 * 最后是每点血量值多少赏金；检查过装配以后按它的伤害换算成有效血量
 */
const props = defineProps<{
  groups: readonly Group[];
  title: string;
  /** 带上算法说明；一页只有一处带 */
  explain?: boolean;
}>();
const { t } = useI18n();
const { figure, range } = useRatText(() => undefined);
const mix = inject(FIT_MIX, undefined);
const totals = computed(() => totalsOf(props.groups));
const each = computed(() => worth(props.groups, mix?.value?.shares));
const unit = computed(() => (mix?.value ? 'ISK/EHP' : 'ISK/HP'));
/** 例如：热能 60% / 动能 40% */
const mixText = computed(() =>
  Object.entries(byDamage(mix?.value?.shares ?? [0, 0, 0, 0]))
    .filter(([, share]) => share >= 0.005)
    .map(([key, share]) => `${t(`fitting.conditions.${key}`)} ${figure(share * 100)}%`)
    .join(' / '),
);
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
