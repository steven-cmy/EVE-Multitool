<template>
  <span class="num" :style="{ color: securityColor(security) }">{{
    displaySecurity(security).toFixed(1)
  }}</span>
</template>

<script setup lang="ts">
import { displaySecurity, securityColor } from '@/shared/route/security';

defineProps<{ security: number }>();
</script>
