<template>
  <router-link v-if="leave" :to="to"><slot /></router-link>
  <a v-else :href="router.resolve(to).href" @click.exact.prevent="emit('open', area)"><slot /></a>
</template>

<script lang="ts">
/** 星图上的一片：整个星域或星座 */
export interface MapArea {
  kind: 'region' | 'constellation';
  id: number;
}
</script>

<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';

/** 链接到星图上的星域或星座；已经在星图里时只移动视角，路线等保持不变 */
const props = defineProps<{
  area: MapArea;
  /** 只在 3D 星图里有位置 */
  deep: boolean;
  /** 从别的页面过去 */
  leave: boolean;
}>();
const emit = defineEmits<{ open: [area: MapArea] }>();
const router = useRouter();
const to = computed(() => ({
  name: 'map',
  query: { [props.area.kind]: props.area.id, ...(props.deep ? { view: '3d' } : {}) },
}));
</script>
