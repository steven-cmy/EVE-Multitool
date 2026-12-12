<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { getBadgeUrls } from '@/core/images';
import type { TechBadge } from '@/modules/battle-report/domain/shipTech';

/**
 * T2、T3、势力版角标：优先用图标服务里的官方角标图；
 * 服务没配置、后端还没有这条路由（旧镜像）或加载失败时，退回文字小标签，不出现破图。
 */
const props = defineProps<{ tech: TechBadge }>();

const urls = computed(() => getBadgeUrls(`meta-${props.tech}`));
const attempt = ref(0);
watch(
  () => props.tech,
  () => (attempt.value = 0),
);
const src = computed(() => urls.value[attempt.value]);
</script>

<template>
  <img
    v-if="src"
    :src="src"
    :alt="$t(`br.tech.${tech}`)"
    :title="$t(`br.tech.${tech}`)"
    width="16"
    height="16"
    class="tech-badge"
    @error="attempt += 1"
  />
  <n-tag
    v-else
    size="tiny"
    :type="tech === 't3' ? 'error' : tech === 't2' ? 'warning' : 'info'"
    :bordered="false"
    >{{ $t(`br.tech.${tech}`) }}</n-tag
  >
</template>

<style scoped>
.tech-badge {
  display: inline-block;
  vertical-align: middle;
  image-rendering: pixelated;
}
</style>
