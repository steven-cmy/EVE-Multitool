<template>
  <span class="num" :style="{ color: mapSecurityColor(security) }">{{
    displaySecurity(security).toFixed(1)
  }}</span>
</template>

<script setup lang="ts">
import { displaySecurity } from '@/shared/route/security';
import { mapSecurityColor } from './splitNull';

defineProps<{ security: number }>();
</script>
