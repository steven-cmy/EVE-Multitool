<template>
  <a :href="router.resolve(to).href" @click.exact.prevent="emit('open', area)"><slot /></a>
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
import { starMapOfArea } from './starMapLink';

/** 链接到星图上的星域或星座；点了只移动视角，路线等保持不变 */
const props = defineProps<{
  area: MapArea;
  /** 只在 3D 星图里有位置 */
  deep: boolean;
}>();
const emit = defineEmits<{ open: [area: MapArea] }>();
const router = useRouter();
const to = computed(() => starMapOfArea(props.area, props.deep));
</script>
