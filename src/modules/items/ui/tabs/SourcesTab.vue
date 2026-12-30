<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { getGroup, type SdeType } from '@/core/sde';
import { BLUEPRINT_CATEGORY } from '@/core/modules/typeTabs';
import { hasSource, SOURCES, type Source } from '@/modules/items/domain/sources';
import LpSource from './sources/LpSource.vue';
import MissionSource from './sources/MissionSource.vue';
import NpcSource from './sources/NpcSource.vue';

/** 获得来源：NPC 出售、LP 兑换、任务奖励。没有的块不显示，各自加载、各自报错 */
const props = defineProps<{ type: SdeType }>();

const BLOCKS = { npc: NpcSource, lp: LpSource, mission: MissionSource };
/** 没有查完的是 undefined */
const found = reactive<Partial<Record<Source, boolean>>>({});
const isBlueprint = ref(false);
const shown = computed(() => SOURCES.filter((source) => found[source]));
const pending = computed(() => SOURCES.some((source) => found[source] === undefined));

watch(
  () => props.type.typeID,
  (typeID) => {
    const current = () => props.type.typeID === typeID;
    isBlueprint.value = false;
    void getGroup(props.type.groupID)
      .catch(() => undefined)
      .then((group) => {
        if (current()) isBlueprint.value = group?.categoryID === BLUEPRINT_CATEGORY;
      });
    for (const source of SOURCES) {
      delete found[source];
      void hasSource(source, typeID).then((has) => {
        if (current()) found[source] = has;
      });
    }
  },
  { immediate: true },
);
</script>

<template>
  <div class="sources">
    <section v-for="source in shown" :key="source" :data-test="`source-${source}`">
      <h3>{{ $t(`types.sources.${source}`) }}</h3>
      <component :is="BLOCKS[source]" :type="type" :blueprint="isBlueprint" />
    </section>
    <n-spin v-if="pending" size="small" />
    <n-empty v-else-if="shown.length === 0" :description="$t('types.sources.empty')" />
  </div>
</template>

<style scoped>
.sources {
  display: flex;
  flex-direction: column;
  gap: var(--s7);
}
h3 {
  margin: 0 0 var(--s3);
  font-size: var(--t-md);
}
</style>
