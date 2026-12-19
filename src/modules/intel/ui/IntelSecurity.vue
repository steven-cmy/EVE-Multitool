<script setup lang="ts">
import { displaySecurity, securityColor } from '../domain/security';

defineProps<{ security: number }>();
</script>

<template>
  <span class="intel-security" :style="{ color: securityColor(security) }">{{
    displaySecurity(security).toFixed(1)
  }}</span>
</template>

<style scoped>
.intel-security {
  font-variant-numeric: tabular-nums;
}
</style>
