<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import ToolIcon from '@/app/ui/ToolIcon.vue';
import { ChevronDown, ExternalLink as ExternalIcon, Menu2, X } from '@vicons/tabler';
import {
  blocksOf,
  externalLinks,
  groups,
  toolForRoute,
  toolsIn,
  type GroupId,
} from '@/app/registry';

// 同一套结构：宽屏是一排链接加下拉，窄屏是菜单按钮展开的折叠面板
const route = useRoute();
const nav = useTemplateRef('nav');
const menuButton = useTemplateRef('menuButton');
const menuOpen = ref(false);
const openGroup = ref<GroupId | null>(null);

const activeTool = computed(() => toolForRoute(route.name));
const sections = groups.map((group) => {
  const tools = toolsIn(group.id);
  return { ...group, tools, blocks: blocksOf(tools) };
});

const close = () => {
  menuOpen.value = false;
  openGroup.value = null;
};

const toggleMenu = () => {
  const open = !menuOpen.value;
  close();
  menuOpen.value = open;
  // 手机菜单打开时先展开当前页所在的分组
  const group = sections.find((section) => section.id === activeTool.value?.group);
  if (open && group?.menu) openGroup.value = group.id;
};

const toggleGroup = (id: GroupId) => {
  openGroup.value = openGroup.value === id ? null : id;
};

const onEscape = async () => {
  const id = openGroup.value;
  // 手机菜单里先收起整个面板；宽屏下收起下拉，焦点回到分组按钮
  if (menuOpen.value) {
    close();
    await nextTick();
    menuButton.value?.focus();
  } else if (id) {
    openGroup.value = null;
    nav.value?.querySelector<HTMLElement>(`[data-group="${id}"]`)?.focus();
  }
};

// relatedTarget 为空时不处理：Safari 点链接不给焦点，提前收起会吞掉点击
const onFocusOut = (event: FocusEvent) => {
  const next = event.relatedTarget as Node | null;
  if (next && !nav.value?.contains(next)) close();
};

// 宽屏下焦点离开分组就收起下拉。手机菜单里不收：布局上移会让正在点的链接错位
const onGroupFocusOut = (event: FocusEvent) => {
  const next = event.relatedTarget as Node | null;
  const group = event.currentTarget as HTMLElement;
  if (!menuOpen.value && next && !group.contains(next)) openGroup.value = null;
};

const onPointerDown = (event: PointerEvent) => {
  if (!nav.value?.contains(event.target as Node)) close();
};

watch(() => route.fullPath, close);
onMounted(() => document.addEventListener('pointerdown', onPointerDown));
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown));
</script>

<template>
  <nav
    ref="nav"
    class="nav"
    :aria-label="$t('nav.label')"
    @keydown.esc="onEscape"
    @focusout="onFocusOut"
  >
    <button
      ref="menuButton"
      type="button"
      class="nav-toggle"
      aria-controls="nav-list"
      :aria-expanded="menuOpen"
      :aria-label="$t('nav.menu')"
      @click="toggleMenu"
    >
      <n-icon :component="menuOpen ? X : Menu2" size="20" />
    </button>

    <ul id="nav-list" class="nav-list" :class="{ 'is-open': menuOpen }">
      <li class="nav-home">
        <RouterLink :to="{ name: 'home' }" class="nav-item" @click="close">
          {{ $t('home.title') }}
        </RouterLink>
      </li>
      <template v-for="section in sections" :key="section.id">
        <li v-if="section.menu" class="nav-group" @focusout="onGroupFocusOut">
          <button
            type="button"
            class="nav-item"
            :class="{ 'is-active': activeTool?.group === section.id }"
            :data-group="section.id"
            :aria-expanded="openGroup === section.id"
            :aria-controls="`nav-group-${section.id}`"
            @click="toggleGroup(section.id)"
          >
            {{ $t(section.title) }}
            <n-icon :component="ChevronDown" class="nav-caret" />
          </button>
          <ul v-show="openGroup === section.id" :id="`nav-group-${section.id}`" class="nav-sub">
            <template v-for="block in section.blocks" :key="block.section ?? 'none'">
              <li v-if="block.section" class="nav-section" role="presentation">
                {{ $t(`nav.sections.${block.section}`) }}
              </li>
              <li v-for="tool in block.tools" :key="tool.route">
                <RouterLink
                  :to="{ name: tool.route }"
                  class="nav-item"
                  :class="{ 'is-active': activeTool === tool }"
                  @click="close"
                >
                  <ToolIcon :icon="tool.icon" :size="24" />
                  {{ $t(tool.title) }}
                </RouterLink>
              </li>
            </template>
          </ul>
        </li>
        <template v-else>
          <li v-for="tool in section.tools" :key="tool.route">
            <RouterLink
              :to="{ name: tool.route }"
              class="nav-item"
              :class="{ 'is-active': activeTool === tool }"
              @click="close"
            >
              <ToolIcon :icon="tool.icon" :size="24" class="nav-icon-narrow" />
              {{ $t(tool.title) }}
            </RouterLink>
          </li>
        </template>
      </template>
      <li v-for="link in externalLinks" :key="link.id" class="nav-external">
        <a
          :href="link.url"
          class="nav-item is-external"
          target="_blank"
          rel="noopener noreferrer"
          :title="`${$t(link.title)} · ${$t('nav.external.newTab')}`"
        >
          {{ $t(link.title) }}
          <n-icon :component="ExternalIcon" class="nav-ext-icon" />
          <span class="sr-only">({{ $t('nav.external.newTab') }})</span>
        </a>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.nav-list {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
}

/* 直接排在顶栏的工具只在手机菜单里带图标，宽屏省地方 */
.nav-icon-narrow {
  display: none;
}

/* 宽屏由左上角标志回首页 */
.nav-home,
.nav-toggle {
  display: none;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: var(--s2);
  padding: var(--s3) var(--s5);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: transparent;
  font-family: inherit;
  font-size: var(--t-sm);
  font-weight: 600;
  line-height: 1.55;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--muted);
  white-space: nowrap;
  cursor: pointer;
  transition:
    color 120ms var(--ease),
    background 120ms var(--ease),
    border-color 120ms var(--ease);
}

.nav-item:hover {
  color: var(--text);
  background: var(--row-hover);
}

/* 外链用琥珀色，和站内工具区分开（参考 fitdle 的强调色） */
.nav-external {
  margin-left: var(--s4);
  padding-left: var(--s6);
  border-left: 1px solid var(--line);
}

.nav-item.is-external {
  color: var(--warn);
  border-color: color-mix(in srgb, var(--warn) 35%, transparent);
  background: var(--warn-soft);
}

.nav-item.is-external:hover {
  color: var(--warn);
  border-color: var(--warn);
}

.nav-ext-icon {
  flex: none;
  opacity: 0.85;
}

.nav-item.is-active {
  color: #dff6ff;
  background: var(--button-bg-primary);
  border-color: var(--accent-dim);
}

.nav-caret {
  transition: transform 120ms var(--ease);
}

[aria-expanded='true'] > .nav-caret {
  transform: rotate(180deg);
}

.nav-group {
  position: relative;
}

.nav-sub {
  position: absolute;
  top: calc(100% + var(--s2));
  left: 0;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  min-width: max(100%, 12rem);
  padding: var(--s2);
  background: var(--overlay);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.55);
}

.nav-section {
  padding: var(--s3) var(--s5) var(--s1);
  font-size: var(--t-xs, 11px);
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted);
  opacity: 0.8;
}

.nav-section:not(:first-child) {
  margin-top: var(--s2);
  border-top: 1px solid var(--line);
}

.nav-sub .nav-item {
  gap: var(--s4);
  padding: var(--s3) var(--s5);
  border-color: transparent;
}

@media (max-width: 860px) {
  .nav-toggle {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius);
    background: var(--button-bg);
    color: var(--text);
    cursor: pointer;
  }

  .nav-toggle[aria-expanded='true'] {
    border-color: var(--accent-dim);
    background: var(--button-bg-primary);
  }

  /* 相对顶栏定位，占满整行 */
  .nav-list {
    display: none;
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    max-height: calc(100dvh - 5rem);
    overflow-y: auto;
    flex-direction: column;
    flex-wrap: nowrap;
    align-items: stretch;
    padding: var(--s4);
    background: var(--topbar-bg);
    border: 1px solid var(--line-strong);
    border-top: none;
    box-shadow: 0 18px 32px rgba(0, 0, 0, 0.6);
  }

  .nav-list.is-open {
    display: flex;
  }

  .nav-home {
    display: block;
  }

  .nav-external {
    margin: var(--s2) 0 0;
    padding: var(--s4) 0 0;
    border-left: none;
    border-top: 1px solid var(--line);
  }

  .nav-item {
    width: 100%;
    min-height: 44px;
    gap: var(--s4);
    font-size: var(--t-md);
  }

  .nav-icon-narrow {
    display: block;
  }

  .nav-caret,
  .nav-ext-icon {
    margin-left: auto;
  }

  .nav-sub {
    position: static;
    min-width: 0;
    margin: var(--s1) 0 0 var(--s5);
    padding: 0 0 0 var(--s4);
    background: transparent;
    border: none;
    border-left: 1px solid var(--line);
    box-shadow: none;
  }
}
</style>
