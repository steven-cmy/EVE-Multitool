<template>
  <template v-for="(part, index) in parts" :key="index">
    <OutboundLink v-if="part.href" :href="part.href">{{ part.text }}</OutboundLink>
    <template v-else>{{ part.text }}</template>
  </template>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { splitLinks } from './outbound';
import OutboundLink from './OutboundLink.vue';

/** 玩家写的纯文字，里面的网址可以点开 */
const props = defineProps<{ text: string }>();
const parts = computed(() => splitLinks(props.text));
</script>
