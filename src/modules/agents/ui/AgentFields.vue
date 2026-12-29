<template>
  <span class="agent-fields">
    <TypeLabel
      v-for="field in fields"
      :key="field.skillID"
      :type-id="field.datacoreID"
      :name="pickLocale(field.name, lang)"
      :icon="false"
    />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { pickLocale } from '@/core/sde/locale';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { ResearchField } from '../domain/data';

/** 科研代理人的领域，链接到对应的数据核心；没有数据核心的只有文字 */
defineProps<{ fields: readonly ResearchField[] }>();
const language = useLanguageStore();
const lang = computed(() => language.getNameLang());
</script>

<style scoped>
.agent-fields {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s4);
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
