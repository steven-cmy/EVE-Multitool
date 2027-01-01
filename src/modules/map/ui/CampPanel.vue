<template>
  <div class="camp-panel" data-test="camp-panel">
    <CampStatus :state="state" />
    <p v-if="age !== undefined" class="muted small" data-test="camp-age">
      {{ $t('map.camp.updated', { minutes: age }) }}
      <template v-if="partialSince">{{
        $t('map.heat.partial', { since: new Date(partialSince * 1000).toLocaleString() })
      }}</template>
    </p>
    <template v-if="ready">
      <p v-if="!shown.length" class="muted" data-test="no-camps">
        {{ $t('map.camp.none', { hours: settings.range }) }}
      </p>
      <CampList
        :bubbles="bubbles"
        v-else
        :camps="shown"
        :universe="universe"
        :now="now"
        @select="(id) => emit('select', id)"
      />
    </template>
    <p class="small">
      {{ $t('map.camp.notSafeShort')
      }}<HelpHint :label="$t('help.about')"
        ><p>{{ $t('map.camp.notSafe') }}</p>
        <p>{{ $t('map.camp.rule') }}</p>
        <p>{{ $t('map.camp.heatRule') }}</p></HelpHint
      >
    </p>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed } from 'vue';
import type { Universe } from '@/shared/route/universe';
import CampList from './CampList.vue';
import CampStatus from './CampStatus.vue';
import type { GateCampsState } from './useGateCamps';

/** 选中部分的堵门；没有选中时列出全部 */
const props = defineProps<{
  state: GateCampsState;
  universe: Universe;
  /** 只列一头在这些星系里的 */
  within?: ReadonlySet<number>;
  /** 因海盗入侵可以放拦截泡泡的低安 */
  bubbles?: ReadonlySet<number>;
}>();
const emit = defineEmits<{ select: [id: number] }>();
const { settings, camps, now, ready, age, partialSince } = props.state;
const shown = computed(() =>
  camps.value.filter(
    ({ systemId, destinationId }) =>
      !props.within || props.within.has(systemId) || props.within.has(destinationId),
  ),
);
</script>

<style scoped>
.camp-panel {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
p {
  margin: 0;
}
summary {
  cursor: pointer;
}
.small {
  font-size: var(--t-sm);
}
.muted {
  color: var(--muted);
}
</style>
