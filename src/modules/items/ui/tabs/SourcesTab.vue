<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { getGroup, type SdeType } from '@/core/sde';
import { BLUEPRINT_CATEGORY } from '@/core/modules/typeTabs';
import { hasSource, SOURCES, type Source } from '@/modules/items/domain/sources';
import DirectSource from './sources/DirectSource.vue';
import DungeonSource from './sources/DungeonSource.vue';
import LpSource from './sources/LpSource.vue';
import MissionSource from './sources/MissionSource.vue';
import NpcSource from './sources/NpcSource.vue';

/** 获得来源：远程购买、NPC 出售、LP 兑换、任务奖励、副本掉落。没有的块不显示，各自加载、各自报错 */
const props = defineProps<{ type: SdeType }>();

const BLOCKS = {
  direct: DirectSource,
  npc: NpcSource,
  lp: LpSource,
  mission: MissionSource,
  dungeon: DungeonSource,
};
/** 没有查完的是 undefined */
const found = reactive<Partial<Record<Source, boolean>>>({});
const isBlueprint = ref(false);
const shown = computed(() => SOURCES.filter((source) => found[source]));
const pending = computed(() => SOURCES.some((source) => found[source] === undefined));

/** 查一块有没有内容；查完时已经换了物品的不算 */
const check = async (source: Source) => {
  const type = props.type;
  const has = await hasSource(source, type);
  if (props.type.typeID === type.typeID) found[source] = has;
};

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
      void check(source);
    }
  },
  { immediate: true },
);
</script>

<template>
  <div class="sources">
    <section v-for="source in shown" :key="source" :data-test="`source-${source}`">
      <h3>{{ $t(`types.sources.${source}`) }}</h3>
      <!-- 卖单第一次没有取到、后来取到了时，再看一次能不能直接购买 -->
      <component
        :is="BLOCKS[source]"
        :type="type"
        :blueprint="isBlueprint"
        v-on="source === 'npc' ? { loaded: () => check('direct') } : {}"
      />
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
