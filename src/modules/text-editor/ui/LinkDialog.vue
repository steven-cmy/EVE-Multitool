<template>
  <n-modal
    :show="show"
    preset="card"
    class="link-dialog"
    :title="$t('textEditor.links.title')"
    @update:show="(value: boolean) => emit('update:show', value)"
    @after-leave="emit('closed')"
  >
    <n-tabs v-model:value="tab" type="line" size="small">
      <n-tab name="build">{{ $t('textEditor.links.build') }}</n-tab>
      <n-tab name="saved">{{ $t('textEditor.links.saved') }}</n-tab>
    </n-tabs>
    <LinkBuilder v-if="tab === 'build'" v-model:kind="kind" :selected="selected" @insert="insert" />
    <SavedLinks v-else :selected="selected" @insert="insert" />
  </n-modal>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import type { EveLink } from '@/shared/eve-text/links';
import LinkBuilder, { type BuildKind } from './LinkBuilder.vue';
import SavedLinks from './SavedLinks.vue';

/** 游戏内链接：按名称查好就能生成的，和从游戏里拿来存着的 */
defineProps<{
  show: boolean;
  /** 编辑区里选中的文字；有的话链接加在它上面 */
  selected: string;
}>();
const emit = defineEmits<{
  'update:show': [show: boolean];
  insert: [link: EveLink];
  closed: [];
}>();

const tab = ref<'build' | 'saved'>('build');
const kind = ref<BuildKind>('item');

function insert(link: EveLink) {
  emit('insert', link);
  emit('update:show', false);
}
</script>

<style>
.link-dialog {
  width: min(560px, calc(100vw - 24px));
}
</style>
