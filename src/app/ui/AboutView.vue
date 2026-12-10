<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const i18n = useI18n();

const version = __APP_VERSION__;
const repoUrl = 'https://github.com/steven-cmy/EVE-Multitool';
</script>

<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ i18n.t('about.kicker') }}</span>
      <h1>{{ i18n.t('about.title') }}</h1>
      <span class="panel-sub">v{{ version }}</span>
    </header>
    <div class="panel-body about-body">
      <h2 class="about-headline">{{ i18n.t('about.headline') }}</h2>
      <p class="prose">{{ i18n.t('about.intro') }}</p>

      <div class="about-grid">
        <section class="about-block">
          <h3 class="kicker">{{ i18n.t('about.dataTitle') }}</h3>
          <p class="prose">{{ i18n.t('about.dataBody') }}</p>
        </section>
        <section class="about-block">
          <h3 class="kicker">{{ i18n.t('about.buildTitle') }}</h3>
          <p class="prose">{{ i18n.t('about.buildBody') }}</p>
        </section>
        <section class="about-block">
          <h3 class="kicker">{{ i18n.t('about.sourceTitle') }}</h3>
          <p class="prose">
            {{ i18n.t('about.sourceBody') }}
            <a :href="repoUrl" target="_blank" rel="noopener"
              >github.com/steven-cmy/EVE-Multitool</a
            >
          </p>
        </section>
        <section class="about-block">
          <h3 class="kicker">{{ i18n.t('about.chartsTitle') }}</h3>
          <p class="prose">{{ i18n.t('about.chartsBody') }}</p>
          <!-- 图表库 NOTICE 要求的署名原文，不翻译 -->
          <p class="prose">
            TradingView Lightweight Charts™<br />
            Copyright (с) 2025 TradingView, Inc.
            <a href="https://www.tradingview.com/" target="_blank" rel="noopener">
              https://www.tradingview.com/
            </a>
          </p>
        </section>
      </div>
    </div>
  </section>
</template>

<style scoped>
.about-body {
  display: flex;
  flex-direction: column;
  gap: var(--s8);
}

.about-headline {
  font-size: var(--t-lg);
  letter-spacing: 0.02em;
}

.about-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--s8);
  border-top: 1px solid var(--line-soft);
  padding-top: var(--s7);
}

.about-block {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-width: 0;
}

@media (max-width: 860px) {
  .about-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--s6);
  }
}
</style>
