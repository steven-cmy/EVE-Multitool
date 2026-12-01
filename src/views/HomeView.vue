<script setup lang="ts">
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { COMPAT_DATE } from '@/api/esi/client';
import TypePicker from '@/components/Type/TypePicker.vue';
import type { SdeSearchRow } from '@/api/sde';

const i18n = useI18n();
const router = useRouter();

const openType = (row: SdeSearchRow) => {
  void router.push({ name: 'types-showinfo', params: { typeid: row[0] } });
};

const cards = [
  { name: 'categories', title: 'home.cards.items.title', desc: 'home.cards.items.desc' },
  { name: 'epoch', title: 'home.cards.epoch.title', desc: 'home.cards.epoch.desc' },
  { name: 'harvest', title: 'home.cards.harvest.title', desc: 'home.cards.harvest.desc' },
  { name: 'reprocess', title: 'home.cards.reprocess.title', desc: 'home.cards.reprocess.desc' },
  { name: 'appraisal', title: 'home.cards.appraisal.title', desc: 'home.cards.appraisal.desc' },
  { name: 'industry', title: 'home.cards.industry.title', desc: 'home.cards.industry.desc' },
  { name: 'fitting', title: 'home.cards.fitting.title', desc: 'home.cards.fitting.desc' },
  { name: 'rdf', title: 'home.cards.rdf.title', desc: 'home.cards.rdf.desc' },
] as const;

const stats = [
  { value: '08', key: 'home.stats.tools' },
  { value: String(i18n.availableLocales.length).padStart(2, '0'), key: 'home.stats.locales' },
  { value: COMPAT_DATE, key: 'home.stats.esi' },
] as const;
</script>

<template>
  <section class="panel search-panel">
    <div class="panel-body">
      <TypePicker :placeholder="i18n.t('search.placeholder')" @select="openType" />
    </div>
  </section>

  <section class="panel hero">
    <div class="hero-copy">
      <span class="panel-kicker">{{ i18n.t('home.kicker') }}</span>
      <h1 class="hero-title">{{ i18n.t('home.headline') }}</h1>
      <p class="hero-sub">{{ i18n.t('home.subtitle') }}</p>
    </div>
    <div class="stat-grid hero-stats">
      <div v-for="stat in stats" :key="stat.key" class="stat">
        <div class="stat-value">{{ stat.value }}</div>
        <div class="stat-label">{{ i18n.t(stat.key) }}</div>
      </div>
    </div>
  </section>

  <section class="tool-grid">
    <RouterLink
      v-for="(card, index) in cards"
      :key="card.name"
      :to="{ name: card.name }"
      class="panel tool-card"
    >
      <div class="tool-top">
        <span class="panel-kicker">{{ String(index + 1).padStart(2, '0') }}</span>
        <span class="tool-open">{{ i18n.t('home.open') }} →</span>
      </div>
      <h2 class="tool-title">{{ i18n.t(card.title) }}</h2>
      <p class="tool-desc">{{ i18n.t(card.desc) }}</p>
    </RouterLink>
  </section>
</template>

<style scoped>
.hero {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(280px, 0.75fr);
  gap: var(--s10);
  align-items: end;
  padding: var(--s9);
}

.hero-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--s5);
}

.hero-title {
  font-size: var(--t-display);
  line-height: 1.05;
  letter-spacing: 0.02em;
  max-width: 22ch;
}

.hero-sub {
  color: var(--muted);
  max-width: 62ch;
  font-size: var(--t-base);
}

.hero-stats {
  align-self: stretch;
}

.tool-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--s6);
}

.tool-card {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  padding: var(--s7);
  color: inherit;
  transition:
    border-color 140ms var(--ease),
    background 140ms var(--ease),
    transform 140ms var(--ease);
}

.tool-card:hover {
  color: inherit;
  border-color: var(--accent-dim);
  background: var(--panel-2);
}

.tool-card:hover .tool-open {
  color: var(--accent);
}

.tool-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
}

.tool-title {
  font-size: var(--t-lg);
  letter-spacing: 0.04em;
}

.tool-desc {
  color: var(--muted);
  font-size: var(--t-md);
  flex: 1;
}

.tool-open {
  font-size: var(--t-xs);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--dim);
  transition: color 140ms var(--ease);
}

@media (max-width: 1120px) {
  .tool-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 860px) {
  .hero {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--s7);
    padding: var(--s7);
  }
  .hero-title {
    max-width: none;
  }
}

@media (max-width: 600px) {
  .tool-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
