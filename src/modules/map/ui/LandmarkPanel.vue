<template>
  <div class="landmark" data-test="landmark">
    <h2>{{ landmark.name }}</h2>
    <p class="muted">{{ $t('map.landmark.title') }}</p>
    <LoreText :text="landmark.text" whole />
    <p v-if="flat && landmark.estimated" class="muted small">
      {{ $t('map.landmark.flatShort')
      }}<HelpHint :label="$t('help.about')">{{ $t('map.landmark.flatNote') }}</HelpHint>
    </p>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import type { Landmark } from '../domain/landmarks';
import LoreText from './LoreText.vue';

defineProps<{
  landmark: Landmark;
  /** 现在看的是二维图 */
  flat: boolean;
}>();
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
.small {
  font-size: var(--t-sm);
}
.muted {
  color: var(--muted);
}
</style>
