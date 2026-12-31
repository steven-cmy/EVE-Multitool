<template>
  <section class="map-view" :class="full ? 'page-fill bleed' : 'panel'">
    <header :class="full ? 'sr-only' : 'panel-head'">
      <span class="panel-kicker">{{ kicker }}</span>
      <h1>{{ name ? `${title} · ${name}` : title }}</h1>
    </header>
    <div :class="full ? 'fill' : 'panel-body body'">
      <div class="map-page" :class="{ closed: !open, full }">
        <div ref="stage" class="stage">
          <slot name="canvas" />
          <div class="hud top">
            <div class="notices"><slot name="notices" /></div>
            <slot name="top" />
          </div>
          <div class="hud bottom">
            <div class="corner"><slot name="corner" /></div>
            <slot name="bottom" />
            <p v-if="full" class="fine">
              <slot name="fine">{{ fine }}</slot>
              <span :title="$t('app.disclaimer')">© CCP hf.</span>
              <router-link :to="{ name: 'about' }">{{ $t('about.title') }}</router-link>
            </p>
          </div>
          <p v-if="note" class="stage-note" role="status">{{ note }}</p>
        </div>
        <aside class="side" :aria-label="title">
          <div class="tabs">
            <div role="tablist" :aria-label="title">
              <button
                v-for="tab in tabs"
                :id="`map-tab-${tab.id}`"
                :key="tab.id"
                type="button"
                role="tab"
                :aria-selected="panel === tab.id"
                aria-controls="map-side"
                :class="{ on: panel === tab.id }"
                :data-test="`panel-${tab.id}`"
                @click="show(tab.id)"
              >
                {{ tab.label }}
              </button>
            </div>
            <HudButton
              class="fold"
              :icon="open ? LayoutSidebarRightCollapse : LayoutSidebarRightExpand"
              :label="$t(open ? 'sidePanel.hide' : 'sidePanel.show')"
              :expanded="open"
              data-test="side-toggle"
              @click="open = !open"
            />
          </div>
          <div
            v-if="open"
            :key="panel"
            id="map-side"
            class="side-body"
            role="tabpanel"
            :aria-labelledby="`map-tab-${panel}`"
          >
            <slot />
          </div>
        </aside>
      </div>
      <p v-if="!full" class="fine" data-test="map-fine">
        <slot name="fine">{{ fine }}</slot>
      </p>
    </div>
  </section>
</template>

<script setup lang="ts" generic="T extends string">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { LayoutSidebarRightCollapse, LayoutSidebarRightExpand } from '@vicons/tabler';
import { guardMapTouch } from '@/shared/orbit/touchGuard';
import HudButton from './HudButton.vue';

/**
 * 星图、星系内地图和副本地图共用的界面：左边是图和浮在上面的按钮，右边是分成标签的面板。
 * canvas：铺满的画布；top：正中的标题和右上角的搜索；corner：左下角；
 * bottom：正中的功能菜单和右下角的视角按钮；fine：图下面的说明里要放链接时用；默认插槽：当前标签的内容。
 */
defineProps<{
  title: string;
  /** 标题上面的小字 */
  kicker: string;
  /** 图下面的说明 */
  fine: string;
  /** 标题后面的名称 */
  name?: string;
  tabs: readonly { id: T; label: string }[];
  /** 写在图中间，如正在加载 */
  note?: string;
  full: boolean;
}>();
const panel = defineModel<T>('panel', { required: true });
/** 右侧面板是否展开 */
const open = defineModel<boolean>('open', { required: true });
const show = (id: T) => {
  panel.value = id;
  open.value = true;
};
const stage = ref<HTMLElement>();
let releaseTouch: (() => void) | undefined;
onMounted(() => {
  if (stage.value) releaseTouch = guardMapTouch(stage.value);
});
onBeforeUnmount(() => releaseTouch?.());
</script>

<style scoped>
/* 原生按钮默认用浏览器自己的字体 */
.map-view :deep(button) {
  font-family: inherit;
}
.map-view.page-fill,
.fill {
  display: flex;
  flex-direction: column;
}
.fill {
  flex: 1;
  min-height: 0;
}
.map-page {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 370px;
  height: min(72vh, 820px);
  min-height: 360px;
  overflow: hidden;
  background: #0b0f16;
  border: 1px solid var(--line);
  border-radius: 6px;
}
.map-page.full {
  flex: 1;
  height: auto;
  min-height: 0;
  border: 0;
  border-radius: 0;
}
.map-page.closed {
  grid-template-columns: minmax(0, 1fr) auto;
}
.stage {
  position: relative;
  min-width: 0;
  min-height: 0;
  container-type: size;
  /* 双指手势始终交给地图，不做页面缩放、下拉刷新或滚动回弹 */
  touch-action: none;
  overscroll-behavior: none;
}
:slotted(.canvas) {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
:slotted(.canvas:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.hud {
  position: absolute;
  left: var(--s2);
  right: var(--s2);
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: var(--s1) var(--s2);
  pointer-events: none;
}
.hud > :deep(*) {
  pointer-events: auto;
}
.top {
  top: var(--s2);
  align-items: start;
}
.bottom {
  bottom: var(--s2);
  align-items: end;
}
.full .bottom {
  bottom: 2px;
}
.corner,
.notices {
  justify-self: start;
}
.top :deep(.map-header) {
  grid-column: 2;
}
.bottom :deep(.modes) {
  grid-column: 2;
}
.bottom :deep(.view-bar),
.top :deep(.search) {
  grid-column: 3;
  justify-self: end;
}
.notices {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  max-width: 320px;
}
.notices :deep(p) {
  margin: 0;
  padding: var(--s1) var(--s2);
  font-size: var(--t-sm);
  background: rgb(11 15 22 / 0.9);
}
.fine {
  margin: 0;
  font-size: var(--t-xs);
  line-height: 1.3;
  color: #8d97a8;
}
.hud .fine {
  grid-column: 1 / -1;
  justify-self: start;
  padding: 0 var(--s1);
  background: rgb(11 15 22 / 0.8);
  pointer-events: none;
}
.fine :deep(a) {
  pointer-events: auto;
}
/* 免责小字在图和外框之间的空隙里，上下一样宽 */
.body {
  padding-bottom: 0;
}
.body > .fine {
  padding: var(--s5) 0;
}
.side {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--panel);
  border-left: 1px solid var(--line);
}
.tabs {
  display: flex;
  align-items: flex-start;
  border-bottom: 1px solid var(--line);
}
[role='tablist'] {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
}
[role='tab'] {
  padding: var(--s2) var(--s3);
  font: inherit;
  color: var(--muted);
  background: none;
  border: 0;
  border-bottom: 2px solid transparent;
  cursor: pointer;
}
[role='tab']:hover {
  color: #fff;
}
[role='tab'].on {
  color: #fff;
  border-bottom-color: var(--accent);
}
.fold {
  background: none;
}
.closed [role='tablist'] {
  display: none;
}
.side-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: var(--s4);
}
.stage-note {
  position: absolute;
  top: 45%;
  width: 100%;
  margin: 0;
  text-align: center;
  color: #c9d3e3;
  pointer-events: none;
}
/* 图窄时上下各分两行 */
@container (max-width: 760px) {
  .hud {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .top :deep(.map-header) {
    grid-column: 1;
    grid-row: 1;
  }
  .top :deep(.search),
  .bottom :deep(.view-bar) {
    grid-column: 2;
  }
  .notices {
    grid-column: 1 / -1;
    grid-row: 2;
  }
  .bottom :deep(.modes) {
    grid-column: 1 / -1;
    min-width: 0;
    order: 1;
  }
  .fine {
    order: 2;
  }
  .corner:has(.hud-panel) :deep(.legend) {
    display: none;
  }
}
/* 选项面板打开时，上面放不下长的图例 */
.corner:has(.hud-panel) :deep(.legend:has(.long)) {
  display: none;
}
/* 图太矮时放不下图例 */
@container (max-height: 400px) {
  .corner :deep(.legend) {
    display: none;
  }
}
/* 手机上面板在图下面，收起时留着标签 */
@media (max-width: 900px) {
  .map-page,
  .map-page.closed {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 62vh auto;
    height: auto;
  }
  .map-page.full {
    grid-template-rows: minmax(0, 1fr) auto;
  }
  .side {
    border-top: 1px solid var(--line);
    border-left: 0;
  }
  .closed [role='tablist'] {
    display: flex;
  }
  .full .side-body {
    max-height: 45dvh;
  }
  .fold {
    transform: rotate(90deg);
  }
}
</style>
