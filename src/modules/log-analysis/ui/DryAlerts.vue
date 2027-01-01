<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed } from 'vue';
import type { DryWarning } from '../domain/energy';

/** 毁空警告：对某个目标的毁电/吸电量为 0 或接近 0。阈值是“满额周期量”的百分比，可调。 */
const props = defineProps<{ warnings: DryWarning[]; names: Record<string, string>; live?: boolean; now?: number; fixed?: number }>();
const percent = defineModel<number>('percent', { default: 5 });
const clock = (ms: number) => new Date(ms).toISOString().slice(11, 19);
const fmt = (n: number) => (n >= 100 ? Math.round(n).toLocaleString() : n.toFixed(1));
/** 实时：只提示还在持续的（最近 20 秒内仍有）；离线：全部，最近的在前。 */
const shown = computed(() =>
  [...props.warnings]
    .filter((w) => !props.live || (props.now ?? Date.now()) - w.end < 20_000)
    .sort((a, b) => b.end - a.end)
    .slice(0, 8),
);
</script>

<template>
  <div class="log-dry">
    <div class="log-bar">
      <label v-if="fixed === undefined" class="log-field">
        <span>{{ $t('log.dry.threshold') }}</span>
        <n-input-number v-model:value="percent" size="small" :min="0" :max="50" :step="1" style="width: 110px">
          <template #suffix>%</template>
        </n-input-number>
      </label>
      <HelpHint :label="$t('help.calc')">{{ $t('log.dry.rule', { n: fixed ?? percent }) }}</HelpHint>
    </div>
    <n-alert v-for="(w, i) in shown" :key="`${w.char}${w.other}${w.start}${i}`" type="warning" class="log-dry-item" :show-icon="false">
      <strong>{{ $t(w.zero ? 'log.dry.zero' : 'log.dry.low', { who: names[w.char] ?? w.char, type: $t(`log.control.${w.type}`), other: w.other }) }}</strong>
      {{ $t('log.dry.detail', { per: fmt(w.perCycle), full: fmt(w.full), cycles: w.cycles, from: clock(w.start), to: clock(w.end) }) }}
      <template v-if="w.type === 'nos'">
        {{ $t('log.dry.nosShort') }}
        <HelpHint :label="$t('help.about')">{{ $t('log.dry.nosHint') }}</HelpHint>
      </template>
    </n-alert>
    <p v-if="!shown.length" class="log-note">{{ $t(live ? 'log.dry.none' : 'log.dry.noneOffline') }}</p>
  </div>
</template>
