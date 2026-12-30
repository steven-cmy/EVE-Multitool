<template>
  <td
    class="compare-cell num"
    :class="{ 'is-current': current, 'is-toned': tone }"
    :style="tone ? { color: toneColor(tone) } : undefined"
    :title="title"
  >
    <template v-if="!cell">—</template>
    <PriceText v-else-if="cell.price !== undefined" :value="cell.price" />
    <ResistBar v-else-if="cell.resist" :values="cell.resist" />
    <template v-else-if="cell.sensor">
      <SensorIcon :type="cell.sensor.type" />{{ cell.value }}
    </template>
    <RouterLink
      v-else-if="cell.link"
      class="compare-link"
      :to="{ name: cell.link.name, params: cell.link.params }"
    >
      {{ cell.value
      }}<TypeIdTag
        v-if="cell.link.name === 'types-showinfo'"
        :type-id="Number(cell.link.params.typeid)"
      />
    </RouterLink>
    <template v-else>{{ cell.value }}</template>
    <!-- 形状辅助：不靠颜色也能看出最好/最差 -->
    <span v-if="tone?.extreme" class="compare-mark" aria-hidden="true">
      {{ tone.extreme === 'best' ? '▲' : '▼' }}
    </span>
  </td>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import ResistBar from '@/shared/fit/ResistBar.vue';
import TypeIdTag from '@/shared/type/TypeIdTag.vue';
import SensorIcon from '@/shared/type/SensorIcon.vue';
import type { AttributeRow } from './attributeModel';
import { toneColor, type CellTone } from './compareModel';

const props = defineProps<{ cell?: AttributeRow; tone?: CellTone; current?: boolean }>();
const i18n = useI18n();

const title = computed(() => {
  const tone = props.tone;
  if (!tone) return undefined;
  const label = tone.extreme
    ? i18n.t(`types.compare.${tone.extreme}`)
    : i18n.t('types.compare.legendMiddle');
  return tone.assumed ? `${label} · ${i18n.t('types.compare.assumedHigh')}` : label;
});
</script>

<style scoped>
.compare-cell {
  text-align: right;
  white-space: nowrap;
}

.compare-cell.is-current {
  background: rgba(255, 255, 255, 0.03);
}

.compare-link {
  color: var(--accent);
  text-decoration: none;
}

.compare-mark {
  margin-left: 4px;
  font-size: 0.7em;
  opacity: 0.85;
}
</style>
