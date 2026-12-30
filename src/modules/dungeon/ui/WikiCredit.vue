<template>
  <span class="credit">
    <a :href="page?.url ?? 'https://wiki.eveuniversity.org/'" target="_blank" rel="noopener"
      >EVE University Wiki<template v-if="page">: {{ page.title }}</template></a
    >
    <template v-if="page">
      ({{ $t('dungeon.rats.revised', { date: page.timestamp.slice(0, 10) }) }})</template
    >,
    <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener"
      >CC BY-SA 4.0</a
    >
  </span>
</template>

<script setup lang="ts">
import type { WikiPage } from '../domain/spawns';

/** 怪和波次来自哪个页面、哪个版本、什么授权 */
defineProps<{ page?: WikiPage }>();
</script>
