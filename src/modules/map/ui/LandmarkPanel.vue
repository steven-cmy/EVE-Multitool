<template>
  <div class="landmark" data-test="landmark">
    <h2>{{ landmark.name }}</h2>
    <p class="muted">{{ $t('map.landmark.title') }}</p>
    <EveHtml :text="landmark.text" class="text" />
    <div>
      <n-button size="tiny" @click="emit('focus', landmark.id)">{{
        $t('map.local.focus')
      }}</n-button>
    </div>
    <p v-if="flat" class="muted small">{{ $t('map.landmark.flatNote') }}</p>
  </div>
</template>

<script setup lang="ts">
import EveHtml from '@/shared/ui/EveHtml.vue';
import type { Landmark } from '../domain/landmarks';

defineProps<{
  landmark: Landmark;
  /** 现在看的是二维图 */
  flat: boolean;
}>();
const emit = defineEmits<{ focus: [id: number] }>();
</script>

<style scoped>
.landmark {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.landmark p {
  margin: 0;
}
.text {
  white-space: pre-line;
}
.small {
  font-size: var(--t-sm);
}
.muted {
  color: var(--muted);
}
</style>
