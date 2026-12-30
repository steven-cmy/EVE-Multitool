<script setup lang="ts">
import { computed } from 'vue';
import { modelsAvailable } from '@/core/backend/models';
import type { ShowKind } from '../../../../../scripts/model-preview/shows.mjs';
import type { ShowState } from './simple/MapShows';

/** 放一段特效的按钮：光明之子按一下出现、再按收起，烟花按一下放一轮 */
const props = defineProps<{ kind: ShowKind; state?: ShowState }>();
const emit = defineEmits<{ press: [] }>();

const label = computed(() => {
  if (props.state === 'loading') return 'types.preview.show.loading';
  if (props.kind === 'cloud')
    return `types.preview.show.${props.state === 'on' ? 'hide' : 'cloud'}`;
  return `types.preview.show.${props.state === 'on' ? 'playing' : 'fireworks'}`;
});
/** 烟花放完才能再放 */
const busy = computed(
  () => props.state === 'loading' || (props.kind === 'fireworks' && props.state === 'on'),
);
</script>

<template>
  <div v-if="modelsAvailable()">
    <n-button size="tiny" :disabled="busy" :data-test="`show-${kind}`" @click="emit('press')">{{
      $t(label)
    }}</n-button>
    <p v-if="state === 'failed'" class="show-failed" role="alert">
      {{ $t('types.preview.show.failed') }}
    </p>
  </div>
</template>

<style scoped>
.show-failed {
  margin: var(--s1) 0 0;
  color: var(--danger);
  font-size: var(--t-sm);
}
</style>
