<script setup lang="ts">
import { ref, watch } from 'vue';
import type { BodyLook } from './bodyApi';
import BodyPreview from './BodyPreview.vue';

/** 星系内地图里的天体预览：点了才打开 */
const props = defineProps<{ name: string; look: BodyLook }>();
const open = ref(false);
watch(
  () => JSON.stringify(props.look),
  () => (open.value = false),
);
</script>

<template>
  <div>
    <n-button size="tiny" :aria-expanded="open" data-test="body-open" @click="open = !open">{{
      $t('types.tabs.preview')
    }}</n-button>
    <div v-if="open" class="body-box">
      <BodyPreview :name="name" :look="look" />
    </div>
  </div>
</template>

<style scoped>
.body-box {
  height: 260px;
  margin-top: var(--s2);
}
</style>
