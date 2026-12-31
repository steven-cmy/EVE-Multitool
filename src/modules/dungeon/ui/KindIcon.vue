<template>
  <span
    class="kind-icon"
    :style="{ maskImage: image, background: look.color }"
    aria-hidden="true"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { bracketUrl } from '@/shared/ui/brackets/icons';
import type { Kind } from '../domain/data';
import { KIND_LOOK, RAT_LOOK } from './kindLook';

/** 和图上一样颜色的图标 */
const props = defineProps<{ kind: Kind | 'rat' }>();
const look = computed(() => (props.kind === 'rat' ? RAT_LOOK : KIND_LOOK[props.kind]));
const image = computed(() => `url("${bracketUrl(look.value.icon)}")`);
</script>

<style scoped>
.kind-icon {
  display: inline-block;
  flex: none;
  width: 16px;
  height: 16px;
  mask: center / contain no-repeat;
}
</style>
