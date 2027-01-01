<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import EntityLink from '@/shared/entity/EntityLink.vue';
import type { CorpRoster } from '../domain/api';
import IntelImage from './IntelImage.vue';
import { useFormat } from './useFormat';

/** 军团现在的成员：滚动到接近末尾时读下一页 */
const props = defineProps<{
  members: CorpRoster['members'];
  total: number;
  loading: boolean;
  failed: boolean;
}>();
const emit = defineEmits<{ more: [] }>();

const { number } = useFormat();
const ROW_HEIGHT = 33;
/** 离末尾还有这么多行时就去读下一页 */
const AHEAD_ROWS = 60;

const onScroll = (event: Event) => {
  const { scrollTop, scrollHeight, clientHeight } = event.target as HTMLElement;
  // 失败后不随滚动自动重试，由按钮重试
  if (!props.failed && scrollHeight - scrollTop - clientHeight < AHEAD_ROWS * ROW_HEIGHT) {
    emit('more');
  }
};
</script>

<template>
  <div class="intel-roster-bar intel-muted">
    <span>
      {{ $t('intel.rosterProgress', { done: number(members.length), total: number(total) }) }}
      <HelpHint :label="$t('help.sources')">{{ $t('intel.rosterNote') }}</HelpHint>
    </span>
    <n-spin v-if="loading" :size="14" />
    <template v-else-if="failed">
      <span>{{ $t('intel.loadFailed') }}</span>
      <n-button size="tiny" @click="emit('more')">{{ $t('intel.retry') }}</n-button>
    </template>
  </div>
  <n-virtual-list
    class="intel-roster"
    :items="members"
    :item-size="ROW_HEIGHT"
    key-field="id"
    @scroll="onScroll"
  >
    <template #default="{ item }">
      <div :key="item.id" class="intel-roster-row">
        <IntelImage :id="item.id" category="characters" />
        <EntityLink kind="character" :id="item.id" :name="item.name" />
      </div>
    </template>
  </n-virtual-list>
</template>

<style scoped>
.intel-roster-bar {
  display: flex;
  align-items: center;
  gap: var(--s4);
  height: 24px;
  margin-bottom: var(--s3);
}
.intel-roster {
  max-height: 360px;
}
.intel-roster-row {
  display: flex;
  align-items: center;
  gap: var(--s5);
  box-sizing: border-box;
  height: 33px;
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
}
</style>
