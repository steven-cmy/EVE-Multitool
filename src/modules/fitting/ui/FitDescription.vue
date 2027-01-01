<template>
  <div class="fd">
    <EveTextEditor
      v-model:short="short"
      class="fd-editor"
      :initial="initial"
      use="fitting"
      :width="useSpec('fitting').width"
      mode="compact"
      @change="(next) => (text = next)"
    />
    <n-button size="tiny" class="fd-full" @click="emit('openEditor')">{{
      $t('fitting.character.fullEditor')
    }}</n-button>
  </div>
</template>

<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue';
import EveTextEditor from '@/shared/eve-text/EveTextEditor.vue';
import { minifyMarkup } from '@/shared/eve-text/minify';
import { markupUnlessSame, useSpec } from '@/shared/eve-text/uses';
import { readMarkup } from '@/shared/eve-text/view';

/** 装配描述的小号编辑器：打开时才下载。没有改过的描述原样交回，不改写 */
const props = defineProps<{ value: string }>();
const emit = defineEmits<{ 'update:value': [markup: string]; openEditor: [] }>();

const original = props.value;
const initial = readMarkup(original).text;
const text = shallowRef(initial);
const short = ref(false);
watch([text, short], () =>
  emit(
    'update:value',
    short.value
      ? minifyMarkup(text.value, 'fitting')
      : markupUnlessSame(original, text.value, 'fitting'),
  ),
);
</script>

<style scoped>
.fd {
  display: grid;
  gap: var(--s4);
}
.fd-editor {
  --et-min-height: 140px;
}
.fd-editor :deep(.stage) {
  max-height: 40vh;
}
.fd-full {
  justify-self: start;
}
</style>
