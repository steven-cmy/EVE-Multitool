<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import GasHarvest from '@/components/Harvest/GasHarvest.vue';

const i18n = useI18n();
</script>

<template>
  <section class="panel">
    <header class="panel-head">
      <div class="harvest-titles">
        <span class="panel-kicker">{{ i18n.t('harvest.kicker') }}</span>
        <h1>{{ i18n.t('harvest.title') }}</h1>
        <p class="panel-sub">{{ i18n.t('harvest.subtitle') }}</p>
      </div>
    </header>
    <div class="panel-body harvest-table">
      <GasHarvest :region-id="10000002" />
    </div>
  </section>
</template>

<style scoped>
.harvest-titles {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
}

.harvest-titles h1 {
  font-size: var(--t-xl);
}

.panel-sub {
  max-width: 80ch;
}
</style>
