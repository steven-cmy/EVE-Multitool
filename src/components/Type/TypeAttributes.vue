<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { pickLocale, type SdeType } from '@/api/sde';
import { useLanguageStore } from '@/stores/LanguageStore';
import EVEMarkup from '../EVEMarkup.vue';

const i18n = useI18n();
const langStore = useLanguageStore();
const props = defineProps({
  type: {
    type: Object as () => SdeType | undefined,
    default: undefined,
  },
});

const lang = computed(() => langStore.getShortLocale() ?? 'en');
const description = computed(() =>
  props.type ? pickLocale(props.type.description, lang.value) : '',
);
</script>
<template>
  <n-tabs type="card" animated>
    <n-tab-pane name="description" :tab="i18n.t('types.attributes.description')">
      <EVEMarkup :html="description" />
    </n-tab-pane>
    <n-tab-pane name="raw" tab="RAW">
      <pre>{{ JSON.stringify(type, null, 2) }}</pre>
    </n-tab-pane>
  </n-tabs>
</template>
