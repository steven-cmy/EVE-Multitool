<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';

const i18n = useI18n();

const version = __APP_VERSION__;
const repoUrl = 'https://github.com/steven-cmy/EVE-Multitool';
const base = import.meta.env.BASE_URL;

// 数据版本：文件读不到（缺失、断网、旧部署）就不显示那一行，也不报错
const fittingData = ref<string>();
const sdeIndex = ref<{ release: string; generatedAt?: string }>();

const readJson = async (path: string): Promise<Record<string, unknown> | undefined> => {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}${path}`);
    if (!response.ok) return undefined;
    const data: unknown = await response.json();
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;

onMounted(async () => {
  const [esf, lists] = await Promise.all([
    readJson('esf/version.json'),
    readJson('sde/lists.json'),
  ]);
  fittingData.value = text(esf?.sde);
  const release = text(lists?.release);
  if (release) sdeIndex.value = { release, generatedAt: text(lists?.generatedAt) };
});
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
          <p class="prose">
            {{ i18n.t('about.licenseBody') }}
            <a :href="`${base}NOTICE.txt`" target="_blank" rel="noopener">NOTICE</a>
            ·
            <a :href="`${base}third-party-notices.txt`" target="_blank" rel="noopener">{{
              i18n.t('about.thirdParty')
            }}</a>
          </p>
        </section>
        <section class="about-block">
          <h3 class="kicker">{{ i18n.t('about.historyTitle') }}</h3>
          <p class="prose">
            {{ i18n.t('about.historyBody')
            }}<a href="https://everef.net" target="_blank" rel="noopener">EVE Ref (everef.net)</a>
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

      <dl v-if="fittingData || sdeIndex" class="about-versions" data-test="about-versions">
        <h3 class="kicker">{{ i18n.t('about.versionsTitle') }}</h3>
        <div v-if="fittingData" data-test="about-fitting-version">
          <dt>{{ i18n.t('about.fittingDataVersion') }}</dt>
          <dd>{{ fittingData }}</dd>
        </div>
        <div v-if="sdeIndex" data-test="about-sde-version">
          <dt>{{ i18n.t('about.sdeIndexVersion') }}</dt>
          <dd>
            {{ sdeIndex.release }}
            <span v-if="sdeIndex.generatedAt" class="about-generated">
              ({{ i18n.t('about.generatedAt') }} {{ sdeIndex.generatedAt }})
            </span>
          </dd>
        </div>
      </dl>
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

.about-versions {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  margin: 0;
  border-top: 1px solid var(--line-soft);
  padding-top: var(--s6);
}

.about-versions > div {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s4);
}

.about-versions dt {
  color: var(--muted);
}

.about-versions dd {
  margin: 0;
  font-family: var(--font-mono);
}

.about-generated {
  color: var(--muted);
}

@media (max-width: 860px) {
  .about-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--s6);
  }
}
</style>
