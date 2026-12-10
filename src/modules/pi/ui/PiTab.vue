<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import type { SdeType } from '@/core/sde';
import { usePiGraph } from '@/modules/pi/store/usePi';
import { tierOf } from '@/modules/pi/domain/graph';
import { piEntryLocation } from '@/modules/pi/domain/entry';
import TabError from '../../items/ui/tabs/TabError.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';

/** 行星开发标签：该物品在配方链里的位置，以及一键进入行星开发工具。 */
const props = defineProps<{ type: SdeType }>();
const router = useRouter();
const { graph, error, nameOf } = usePiGraph();

const tier = computed(() => (graph.value ? tierOf(graph.value, props.type.typeID) : undefined));
const recipe = computed(() => graph.value?.byOutput.get(props.type.typeID));
const usedIn = computed(
  () =>
    graph.value?.schematics.filter((s) => s.inputs.some((i) => i.typeID === props.type.typeID)) ?? [],
);

const open = () => {
  void router.push(piEntryLocation(props.type.typeID, tier.value ?? 0));
};
</script>

<template>
  <TabError v-if="error" :message="error" />
  <n-spin v-else-if="!graph" size="small" />
  <div v-else class="pi-tab">
    <p>
      {{ tier === 0 ? $t('pi.entry.p0') : $t('pi.entry.tier', { tier }) }}
    </p>
    <template v-if="recipe">
      <p>{{ $t('pi.entry.cycle', { qty: recipe.output.quantity, minutes: recipe.cycleTime / 60 }) }}</p>
      <h3>{{ $t('pi.entry.inputs') }}</h3>
      <ul>
        <li v-for="input in recipe.inputs" :key="input.typeID">
          {{ input.quantity }} × <TypeLabel :type-id="input.typeID" :name="nameOf(input.typeID)" />
        </li>
      </ul>
    </template>
    <template v-if="usedIn.length">
      <h3>{{ $t('pi.entry.usedIn') }}</h3>
      <ul>
        <li v-for="s in usedIn" :key="s.id"><TypeLabel :type-id="s.output.typeID" :name="nameOf(s.output.typeID)" /></li>
      </ul>
    </template>
    <n-button type="primary" size="small" @click="open">
      {{ tier === 0 ? $t('pi.entry.openP0') : $t('pi.entry.open') }}
    </n-button>
  </div>
</template>

<style scoped>
.pi-tab {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  align-items: flex-start;
}
.pi-tab h3 {
  margin: 0;
  font-size: var(--t-md);
}
.pi-tab ul {
  margin: 0;
  padding-left: 1.2em;
}
</style>
