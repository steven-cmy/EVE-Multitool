<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue';
import type { BattleKillmail } from '@/core/capabilities/kills/types';
import { doctrineLosses, type Doctrine } from '../domain/doctrine';
import { clusterFits, loadModuleGroups, type FitClusters } from '../domain/fitClusters';
import type { EntityKind } from '../domain/stats';
import IntelFitList from './IntelFitList.vue';

/** 建制里一种船的弹窗内容：这个建制的出勤里丢掉的这种船都是怎么装的 */
const props = defineProps<{
  kills: BattleKillmail[];
  kind: EntityKind;
  id: number;
  ship: number;
  members: Doctrine['members'];
}>();

const losses = computed(() =>
  doctrineLosses(props.kills, props.id, `${props.kind}ID`, props.ship, props.members),
);
const fits = shallowRef<FitClusters>();
watch(
  losses,
  async (list) => {
    fits.value = undefined;
    const found = clusterFits(list, await loadModuleGroups(list));
    if (losses.value === list) fits.value = found;
  },
  { immediate: true },
);
</script>

<template>
  <div class="intel-doctrine-fits">
    <template v-if="!losses.length">
      <p>{{ $t('intel.noDoctrineLoss') }}</p>
      <router-link
        :to="{ name: `intel-${kind}-ship`, params: { id, type: ship } }"
        class="intel-ship-link"
      >
        {{ $t('intel.openShipIntel') }}
      </router-link>
    </template>
    <IntelFitList v-else-if="fits" :fits="fits" :ship-type-i-d="ship" inline />
  </div>
</template>

<style scoped>
.intel-doctrine-fits {
  min-width: 260px;
  max-width: 340px;
}
</style>
