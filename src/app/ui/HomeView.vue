<script setup lang="ts">
import { RouterLink, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import ToolIcon from '@/app/ui/ToolIcon.vue';
import TypePicker from '@/shared/type/TypePicker.vue';
import type { SdeSearchRow } from '@/core/sde';
import { recentTools } from '@/app/recent';
import { ExternalLink as ExternalIcon } from '@vicons/tabler';
import { blocksOf, externalLinks, groups, toolsIn } from '@/app/registry';

const i18n = useI18n();
const router = useRouter();

const openType = (row: SdeSearchRow) => {
  void router.push({ name: 'types-showinfo', params: { typeid: row[0] } });
};

// 直接排在顶栏的工具合成第一区，顶栏的下拉分组各占一区；区内顺序和下拉菜单一致
const reference = {
  id: 'reference',
  title: 'nav.reference',
  tools: groups.flatMap((group) => (group.menu ? [] : toolsIn(group.id))),
};
const menus = groups.flatMap((group) =>
  group.menu
    ? [
        {
          id: group.id as string,
          title: group.title as string,
          tools: blocksOf(toolsIn(group.id)).flatMap((block) => block.tools),
        },
      ]
    : [],
);

// 宽屏排两栏，按卡片行数（每区一行两张）把各区依次放进较矮的一栏，新增工具时不用手调
const columns: (typeof reference)[][] = [[], []];
const heights = [0, 0];
for (const section of [reference, ...menus]) {
  const target = heights[0]! <= heights[1]! ? 0 : 1;
  columns[target]!.push(section);
  heights[target]! += 1 + Math.ceil(section.tools.length / 2);
}

const recent = recentTools();
</script>

<template>
  <section class="panel">
    <div class="panel-body hero">
      <div class="hero-copy">
        <span class="panel-kicker">{{ i18n.t('home.kicker') }}</span>
        <h1 class="hero-title">{{ i18n.t('home.headline') }}</h1>
      </div>
      <TypePicker :placeholder="i18n.t('search.placeholder')" @select="openType" />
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
      <ToolIcon :icon="tool.icon" :size="20" />
      {{ i18n.t(tool.card.title) }}
    </RouterLink>
  </nav>

  <div class="columns">
    <div v-for="(column, index) in columns" :key="index" class="column">
      <section
        v-for="section in column"
        :key="section.id"
        class="panel"
        :aria-labelledby="`home-${section.id}`"
      >
        <header class="panel-head">
          <h2 :id="`home-${section.id}`">{{ i18n.t(section.title) }}</h2>
        </header>
        <div class="tools">
          <RouterLink
            v-for="tool in section.tools"
            :key="tool.route"
            :to="{ name: tool.route }"
            class="data-row tool"
          >
            <ToolIcon :icon="tool.icon" :size="40" />
            <span class="data-row-main">
              <span class="data-row-name">{{ i18n.t(tool.card.title) }}</span>
              <span class="tool-desc">{{ i18n.t(tool.card.desc) }}</span>
            </span>
          </RouterLink>
        </div>
      </section>

      <section
        v-if="index === columns.length - 1"
        class="panel"
        :aria-label="i18n.t('home.external.title')"
      >
        <a
          v-for="link in externalLinks"
          :key="link.id"
          :href="link.url"
          class="data-row tool"
          target="_blank"
          rel="noopener noreferrer"
        >
          <ToolIcon :icon="link.icon" :size="40" />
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
      </section>
    </div>
  </div>
</template>

<style scoped>
.hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--s5) var(--s10);
  align-items: center;
  padding: var(--s8) var(--s9);
}

.hero-copy {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
}

.hero-title {
  font-size: var(--t-xl);
  line-height: 1.2;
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

.columns {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s6);
}

.column {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
  min-width: 0;
}

.tools {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.tool {
  align-items: flex-start;
}

/* 两列时每行都留底线，最后一行的底线压在面板边框上 */
.tools .tool {
  border-bottom: 1px solid var(--line-soft);
  margin-bottom: -1px;
}

.ext-icon {
  margin-left: var(--s2);
  vertical-align: -2px;
  color: var(--warn);
}

.tool-desc {
  color: var(--muted);
  font-size: var(--t-md);
  line-height: 1.45;
  overflow-wrap: anywhere;
}

@media (max-width: 1120px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 860px) {
  .hero {
    grid-template-columns: minmax(0, 1fr);
    padding: var(--s7);
  }
}

@media (max-width: 600px) {
  .tools {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
