<template>
  <span class="wh-code">
    <router-link :to="{ name: 'wormhole-type', params: { code: type.code } }" class="mono">{{
      type.code
    }}</router-link>
    <template v-if="type.target && !hideTarget">
      <span class="muted" aria-hidden="true">→</span>
      <ClassTag :id="type.target" />
      <span v-if="type.targetSystem" class="muted">({{ type.targetSystem }})</span>
    </template>
  </span>
</template>

<script setup lang="ts">
import type { WormholeType } from '../domain/data';
import ClassTag from './ClassTag.vue';

defineProps<{ type: WormholeType; hideTarget?: boolean }>();
</script>

<style scoped>
.wh-code {
  display: inline-flex;
  align-items: baseline;
  gap: var(--s2);
  white-space: nowrap;
}
</style>
