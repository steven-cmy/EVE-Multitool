<template>
  <section class="message" data-test="room-message">
    <h3>
      {{ $t('dungeon.message.title') }}<small v-if="title" class="muted">{{ title }}</small>
    </h3>
    <EveHtml :text="body" class="body" :class="{ short: long && !open }" />
    <button v-if="long" type="button" :aria-expanded="open" @click="open = !open">
      {{ $t(open ? 'dungeon.message.less' : 'dungeon.message.more') }}
    </button>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { pickText } from '@/core/sde/locale';
import type { Localized } from '@/core/sde/types';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import EveHtml from '@/shared/ui/EveHtml.vue';

/** 进这一间时游戏里弹出的提示：客户端里的原文，跟物品名称的语言走；长的先收起 */
const props = defineProps<{ message: readonly [title: Localized, body: Localized] }>();
const language = useLanguageStore();
const open = ref(false);
const title = computed(() => pickText(props.message[0], language.getNameLang()));
/** `<p>` 前后常常又写着换行，合成空一行 */
const body = computed(() =>
  pickText(props.message[1], language.getNameLang())
    .replace(/\s*<\/?p\b[^>]*>\s*/gi, '\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim(),
);
/** 大约超过五行：中日韩的字按两个算 */
const LONG = 260;
const long = computed(() => {
  const plain = body.value.replace(/<br\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '');
  const lines = plain.split('\n').length;
  return plain.replace(/[\u1100-\uffdc]/g, '██').length + lines * 30 > LONG;
});
</script>

<style scoped>
.message {
  margin-bottom: var(--s4);
  padding: var(--s3);
  background: var(--panel-inset);
  border: 1px solid var(--line);
}
h3 {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s2);
  align-items: baseline;
  margin: 0 0 var(--s2);
  font-size: var(--t-md);
}
.body {
  font-size: var(--t-sm);
  white-space: pre-line;
}
.short {
  max-height: 7.5em;
  overflow: hidden;
  mask-image: linear-gradient(#000 60%, transparent);
}
button {
  margin-top: var(--s1);
  padding: 0;
  font: inherit;
  font-size: var(--t-sm);
  color: var(--accent);
  background: none;
  border: 0;
  cursor: pointer;
}
button:hover {
  text-decoration: underline;
}
</style>
