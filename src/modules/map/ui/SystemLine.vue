<template>
  <span v-if="system" class="system">
    <SecurityTag :security="system.security" />
    <button type="button" :class="{ strong }" @click="emit('select', system.id)">
      {{ system.name }}
    </button>
    <span class="muted">{{ universe.regions.get(system.regionID) }}</span>
  </span>
</template>

<script setup lang="ts">
import type { MapSystem } from '@/shared/route/types';
import type { Universe } from '@/shared/route/universe';
import SecurityTag from './SecurityTag.vue';

/** 路线里的一个星系：点名称在图上选中它 */
defineProps<{ system?: MapSystem; universe: Universe; strong?: boolean }>();
const emit = defineEmits<{ select: [id: number] }>();
</script>

<style scoped>
.system {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 0 var(--s2);
  align-items: baseline;
}
button {
  background: none;
  border: 0;
  color: inherit;
  cursor: pointer;
  padding: 0;
  text-align: left;
}
.strong {
  font-weight: 600;
}
.muted {
  color: var(--muted);
}
</style>
