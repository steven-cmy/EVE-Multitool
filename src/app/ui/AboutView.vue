<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { backendMeta } from '@/core/backend';
import { tools } from '@/app/registry';

const i18n = useI18n();

const version = __APP_VERSION__;
// 开发版预览构建时带 `+dev.<提交号>` 后缀，正式镜像没有
const isDevBuild = version.includes('+');
const repoUrl = 'https://github.com/steven-cmy/EVE-Multitool';
const base = import.meta.env.BASE_URL;

const links = [
  { key: 'repo', url: repoUrl },
  { key: 'releases', url: `${repoUrl}/releases` },
  { key: 'issues', url: `${repoUrl}/issues` },
];

/** 数据来源：和实际请求的服务、随站点打包的资料一致，增减时同步 README 的“特别鸣谢” */
const sources = [
  { key: 'sde', name: 'EVE SDE', url: 'https://developers.eveonline.com/static-data' },
  { key: 'esi', name: 'EVE ESI', url: 'https://developers.eveonline.com/' },
  { key: 'website', name: 'EVE Online', url: 'https://www.eveonline.com/' },
  { key: 'images', name: 'EVE Image Server', url: 'https://images.evetech.net/' },
  { key: 'client', name: 'EVE Online Client', url: 'https://www.eveonline.com/download' },
  { key: 'zkill', name: 'zKillboard', url: 'https://zkillboard.com/' },
  { key: 'everef', name: 'EVE Ref', url: 'https://everef.net/' },
  { key: 'evewho', name: 'EveWho', url: 'https://evewho.com/' },
  { key: 'tripwire', name: 'Tripwire', url: 'https://bitbucket.org/daimian/tripwire' },
  { key: 'uniwiki', name: 'EVE University Wiki', url: 'https://wiki.eveuniversity.org/' },
];

const credits = [
  { key: 'esf', name: 'EVEShipFit', url: 'https://github.com/EVEShipFit' },
  {
    key: 'turtletools',
    name: 'EVE-TurtleTools',
    url: 'https://github.com/SentientTurtle/EVE-TurtleTools',
  },
  {
    key: 'carbonengine',
    name: 'CarbonEngineJS',
    url: 'https://github.com/carbonenginejs/runtime',
  },
  { key: 'pyfa', name: 'Pyfa', url: 'https://github.com/pyfa-org/Pyfa' },
  { key: 'evepraisal', name: 'go-evepraisal', url: 'https://github.com/evepraisal/go-evepraisal' },
];
const libraries = {
  web: 'Vue, Vite, Naive UI, Pinia, Vue I18n, Dexie, three.js, ProseMirror, Tabler Icons',
  server: 'Rust, Tokio, axum',
};

// 开发者许可协议 7.1 要求保留的声明原文，不翻译：https://developers.eveonline.com/license-agreement
const ccpNotice =
  '© 2014 CCP hf. All rights reserved. "EVE", "EVE Online", "CCP", and all related logos and images are trademarks or registered trademarks of CCP hf.';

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
      <span v-if="isDevBuild" class="chip chip-warn">{{ i18n.t('about.devBuild') }}</span>
    </header>
    <div class="panel-body about-body">
      <div class="about-block">
        <h2 class="about-headline">{{ i18n.t('about.headline') }}</h2>
        <p class="prose">{{ i18n.t('about.intro', { count: tools.length }) }}</p>
        <p class="about-links">
          <a
            v-for="link in links"
            :key="link.key"
            :href="link.url"
            target="_blank"
            rel="noopener"
            >{{ i18n.t(`about.links.${link.key}`) }}</a
          >
        </p>
      </div>

      <div class="about-grid">
        <section class="about-block">
          <h3 class="kicker">{{ i18n.t('about.sourcesTitle') }}</h3>
          <dl class="about-list">
            <div v-for="source in sources" :key="source.key">
              <dt>
                <a :href="source.url" target="_blank" rel="noopener">{{ source.name }}</a>
              </dt>
              <dd>{{ i18n.t(`about.sources.${source.key}`) }}</dd>
            </div>
          </dl>
        </section>
        <section class="about-block">
          <h3 class="kicker">{{ i18n.t('about.privacyTitle') }}</h3>
          <p class="prose">{{ i18n.t('about.privacyLocal') }}</p>
          <p class="prose">{{ i18n.t('about.privacyScopes') }}</p>
          <p class="prose">{{ i18n.t('sso.privacy') }}</p>
          <p class="prose">{{ i18n.t('about.privacyShared') }}</p>
          <p class="prose">
            <a
              href="https://developers.eveonline.com/authorized-apps"
              target="_blank"
              rel="noopener"
              >{{ i18n.t('sso.manageApps') }}</a
            >
          </p>
        </section>
      </div>

      <div class="about-grid">
        <section class="about-block">
          <h3 class="kicker">{{ i18n.t('about.creditsTitle') }}</h3>
          <dl class="about-list">
            <div v-for="credit in credits" :key="credit.key">
              <dt>
                <a :href="credit.url" target="_blank" rel="noopener">{{ credit.name }}</a>
              </dt>
              <dd>{{ i18n.t(`about.credits.${credit.key}`) }}</dd>
            </div>
          </dl>
          <p class="prose">{{ i18n.t('about.creditsLibs', libraries) }}</p>
        </section>
        <section class="about-block">
          <h3 class="kicker">{{ i18n.t('about.licenseTitle') }}</h3>
          <p class="prose">
            {{ i18n.t('about.licenseBody') }}
            <a :href="`${base}NOTICE.txt`" target="_blank" rel="noopener">NOTICE</a>
            ·
            <a :href="`${base}third-party-notices.txt`" target="_blank" rel="noopener">{{
              i18n.t('about.thirdParty')
            }}</a>
          </p>
          <p class="prose">{{ i18n.t('about.ccpBody') }}</p>
          <p class="prose" lang="en" data-test="about-ccp-notice">{{ ccpNotice }}</p>
        </section>
      </div>

      <div class="about-grid">
        <section class="about-block">
          <h3 class="kicker">{{ i18n.t('about.versionTitle') }}</h3>
          <p class="prose">{{ i18n.t('about.versionBody') }}</p>
          <p class="prose">{{ i18n.t('about.backendBody') }}</p>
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

      <section
        v-if="fittingData || sdeIndex || backendMeta"
        class="about-block about-versions"
        data-test="about-versions"
      >
        <h3 class="kicker">{{ i18n.t('about.versionsTitle') }}</h3>
        <dl class="about-list">
          <div v-if="fittingData" data-test="about-fitting-version">
            <dt>{{ i18n.t('about.fittingDataVersion') }}</dt>
            <dd class="mono">{{ fittingData }}</dd>
          </div>
          <div v-if="sdeIndex" data-test="about-sde-version">
            <dt>{{ i18n.t('about.sdeIndexVersion') }}</dt>
            <dd class="mono">
              {{ sdeIndex.release }}
              <span v-if="sdeIndex.generatedAt" class="muted">
                ({{ i18n.t('about.generatedAt') }} {{ sdeIndex.generatedAt }})
              </span>
            </dd>
          </div>
          <div v-if="backendMeta" data-test="about-backend-version">
            <dt>{{ i18n.t('about.backendVersion') }}</dt>
            <dd class="mono">{{ backendMeta.version }}</dd>
          </div>
        </dl>
      </section>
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

.about-links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3) var(--s7);
}

.about-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s8) var(--s10);
}

.about-grid,
.about-versions {
  border-top: 1px solid var(--line-soft);
  padding-top: var(--s7);
}

.about-block {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-width: 0;
}

.about-list {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  margin: 0;
}

.about-list > div {
  display: grid;
  grid-template-columns: 11rem minmax(0, 1fr);
  gap: var(--s1) var(--s6);
}

.about-list dt {
  color: var(--muted);
}

.about-list dd {
  margin: 0;
  color: var(--text-soft);
  overflow-wrap: anywhere;
}

@media (max-width: 860px) {
  .about-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 600px) {
  .about-list > div {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
