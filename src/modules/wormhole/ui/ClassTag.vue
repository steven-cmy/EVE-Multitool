<template>
  <span class="wh-class" :style="{ color: classColor(id) }">{{ className(id) }}</span>
</template>

<script setup lang="ts">
import { classColor } from '../domain/classes';
import { useWormholes } from './useWormholes';

defineProps<{ id: number }>();
const { className } = useWormholes();
</script>

<style scoped>
.wh-class {
  font-weight: 600;
  white-space: nowrap;
}
</style>
