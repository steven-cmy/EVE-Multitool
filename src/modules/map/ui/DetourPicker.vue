<template>
  <n-button v-if="!open" size="tiny" quaternary data-test="detour" @click="open = true">{{
    $t('map.route.detour')
  }}</n-button>
  <SystemPicker
    v-else
    class="picker"
    :systems="systems"
    :placeholder="$t('map.route.detourTo')"
    @update:value="choose"
  />
</template>

<script setup lang="ts">
import { ref } from 'vue';
import type { MapSystem } from '@/shared/route/types';
import SystemPicker from './SystemPicker.vue';

/** 从这一站先过门到另一个星系 */
defineProps<{ systems: ReadonlyMap<number, MapSystem> }>();
const emit = defineEmits<{ pick: [id: number] }>();
const open = ref(false);
const choose = (id: number | undefined) => {
  open.value = false;
  if (id) emit('pick', id);
};
</script>

<style scoped>
.picker {
  width: 100%;
}
</style>
