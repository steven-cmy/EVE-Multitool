<script setup lang="ts">
import { RouterLink, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { COMPAT_DATE } from '@/core/esi/client';
import EveIcon from '@/components/EveIcon.vue';
import TypePicker from '@/components/Type/TypePicker.vue';
import type { SdeSearchRow } from '@/core/sde';
import { recentTools } from '@/tools/recent';
import { ExternalLink as ExternalIcon } from '@vicons/tabler';
import { blocksOf, externalLinks, groups, tools, toolsIn } from '@/tools/registry';

const i18n = useI18n();
const router = useRouter();

const openType = (row: SdeSearchRow) => {
  void router.push({ name: 'types-showinfo', params: { typeid: row[0] } });
};

// 顶栏的下拉分组各占一区，直接排在顶栏的工具合成最后一区
const sections = [
  ...groups.flatMap((group) =>
    group.menu ? [{ id: group.id, title: group.title, tools: toolsIn(group.id) }] : [],
  ),
  {
    id: 'reference',
    title: 'nav.reference',
    tools: groups.flatMap((group) => (group.menu ? [] : toolsIn(group.id))),
  },
]
  .filter((section) => section.tools.length)
  .map((section) => ({ ...section, blocks: blocksOf(section.tools) }));

const recent = recentTools();

const stats = [
  { key: 'home.stats.tools', value: tools.length },
  { key: 'home.stats.locales', value: i18n.availableLocales.length },
  { key: 'home.stats.esi', value: COMPAT_DATE },
] as const;
</script>

<template>
  <section class="panel">
    <div class="panel-body hero">
      <div class="hero-copy">
        <span class="panel-kicker">{{ i18n.t('home.kicker') }}</span>
        <h1 class="hero-title">{{ i18n.t('home.headline') }}</h1>
      </div>
      <TypePicker :placeholder="i18n.t('search.placeholder')" @select="openType" />
      <ul class="hero-meta">
        <li v-for="stat in stats" :key="stat.key" class="chip">
          {{ i18n.t(stat.key) }} <b class="num">{{ stat.value }}</b>
        </li>
      </ul>
    </div>
  </section>

  <nav v-if="recent.length" class="recent" aria-labelledby="home-recent">
    <h2 id="home-recent" class="kicker">{{ i18n.t('home.recent') }}</h2>
    <RouterLink
      v-for="tool in recent"
      :key="tool.route"
      :to="{ name: tool.route }"
      class="recent-link"
    >
      <EveIcon :type-id="tool.eveIcon" :fallback="tool.icon" :size="16" />
      {{ i18n.t(tool.card.title) }}
    </RouterLink>
  </nav>

  <div class="sections">
    <section v-for="section in sections" :key="section.id" class="panel section">
      <header class="panel-head">
        <h2>{{ i18n.t(section.title) }}</h2>
      </header>
      <div v-for="block in section.blocks" :key="block.section ?? 'none'" class="data-list">
        <h3 v-if="block.section" class="block-title">
          {{ i18n.t(`nav.sections.${block.section}`) }}
        </h3>
        <RouterLink
          v-for="tool in block.tools"
          :key="tool.route"
          :to="{ name: tool.route }"
          class="data-row tool"
        >
          <span class="tool-icon" aria-hidden="true">
            <EveIcon :type-id="tool.eveIcon" :fallback="tool.icon" :size="22" />
          </span>
          <span class="data-row-main">
            <span class="data-row-name">{{ i18n.t(tool.card.title) }}</span>
            <span class="tool-desc">{{ i18n.t(tool.card.desc) }}</span>
          </span>
        </RouterLink>
      </div>
    </section>
  </div>

  <section class="panel">
    <header class="panel-head">
      <h2>{{ i18n.t('home.external.title') }}</h2>
    </header>
    <div class="data-list external">
      <a
        v-for="link in externalLinks"
        :key="link.id"
        :href="link.url"
        class="data-row tool"
        target="_blank"
        rel="noopener noreferrer"
      >
        <span class="tool-icon" aria-hidden="true">
          <n-icon :component="link.icon" size="22" />
        </span>
        <span class="data-row-main">
          <span class="data-row-name">
            {{ i18n.t(link.card.title) }}
            <n-icon
              :component="ExternalIcon"
              class="ext-icon"
              :aria-label="i18n.t('nav.external.newTab')"
            />
          </span>
          <span class="tool-desc">{{ i18n.t(link.card.desc) }}</span>
        </span>
      </a>
    </div>
  </section>
</template>

<style scoped>
.block-title {
  margin: var(--s4) var(--s5) var(--s2);
  font-size: var(--t-sm);
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--muted);
}

.hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--s5) var(--s10);
  align-items: center;
  padding: var(--s9);
}

.hero-copy {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  min-width: 0;
}

.hero-title {
  font-size: var(--t-xl);
  line-height: 1.2;
}

.hero-meta {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: var(--s4);
  margin: var(--s4) 0 0;
  padding: 0;
  list-style: none;
}

.hero-meta b {
  color: var(--accent);
}

.recent {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s4);
}

.recent h2 {
  margin-right: var(--s2);
}

.recent-link {
  display: inline-flex;
  align-items: center;
  gap: var(--s3);
  padding: var(--s3) var(--s6);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel);
  font-size: var(--t-md);
  color: var(--text);
}

.recent-link:hover {
  border-color: var(--accent-dim);
  background: var(--panel-2);
}

.sections {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--s6);
}

.section {
  display: flex;
  flex-direction: column;
}

.tool {
  align-items: flex-start;
  padding-top: var(--s7);
  padding-bottom: var(--s7);
}

.tool-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  flex: none;
  color: var(--accent);
  background: var(--panel-inset);
  border: 1px solid var(--line-strong);
  clip-path: var(--clip-sm);
  transition: background 120ms var(--ease);
}

.tool:hover .tool-icon {
  background: var(--accent-soft);
}

.ext-icon {
  margin-left: var(--s2);
  vertical-align: -2px;
  color: var(--warn);
}

.tool-desc {
  color: var(--muted);
  font-size: var(--t-md);
  overflow-wrap: anywhere;
}

@media (max-width: 1120px) {
  .sections {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 860px) {
  .hero {
    grid-template-columns: minmax(0, 1fr);
    padding: var(--s7);
  }
}

@media (max-width: 600px) {
  .sections {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
