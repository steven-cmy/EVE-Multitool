<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const i18n = useI18n();

const tools = [
  { name: 'categories', labelKey: 'home.items' },
  { name: 'epoch', labelKey: 'epoch.title' },
  { name: 'harvest', labelKey: 'harvest.title' },
  { name: 'rdf', labelKey: 'rdf.title' },
] as const;
</script>

<template>
  <main>
    <n-h1>{{ i18n.t('home.title') }}</n-h1>
    <n-grid cols="1 s:2 m:3" :x-gap="12" :y-gap="12" responsive="screen">
      <n-grid-item v-for="tool in tools" :key="tool.name">
        <RouterLink :to="{ name: tool.name }" style="text-decoration: none">
          <n-card hoverable>{{ i18n.t(tool.labelKey) }}</n-card>
        </RouterLink>
      </n-grid-item>
    </n-grid>
  </main>
</template>
