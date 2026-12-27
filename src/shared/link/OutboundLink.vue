<template>
  <a :href="href" :title="href" target="_blank" rel="noopener noreferrer nofollow" class="outbound-link" @click.stop
    ><slot>{{ href }}</slot></a
  >
</template>

<script setup lang="ts">
/** 玩家写的外部链接；`href` 要先经过 `outboundHref`。打开前的确认由 OutboundDialog 统一拦截 */
defineProps<{ href: string }>();
</script>

<style scoped>
.outbound-link {
  text-decoration: underline;
  overflow-wrap: anywhere;
}
</style>
