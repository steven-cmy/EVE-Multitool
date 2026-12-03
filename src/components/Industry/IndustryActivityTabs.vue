<script setup lang="ts">
import { Atom, Binary, BuildingFactory, Copy, Flask, Microscope } from '@vicons/tabler';
import type { Component } from 'vue';
import { useI18n } from 'vue-i18n';
import { ACTIVITIES, type ActivityId } from '@/tools/industry/activities';

/**
 * 工业页顶部的活动切换：制造 / 研究 / 复制 / 发明 / 逆向 / 反应。
 * 制造模式下宽屏已经有示意图底部的活动栏，这里只在窄屏显示（compactHidden）；其它活动的面板里一直显示。
 */
defineProps<{ activity: ActivityId; compactHidden?: boolean }>();
const emit = defineEmits<{ select: [activity: ActivityId] }>();
const i18n = useI18n();

const ICONS: Record<ActivityId, Component> = {
  manufacturing: BuildingFactory,
  research: Microscope,
  copying: Copy,
  invention: Flask,
  reverse: Binary,
  reaction: Atom,
};
const TITLES: Record<ActivityId, string> = {
  manufacturing: 'industry.activities.manufacturing',
  research: 'research.title',
  copying: 'copying.title',
  invention: 'invention.title',
  reverse: 'reverse.title',
  reaction: 'reaction.title',
};
</script>

<template>
  <nav class="activity-tabs" :class="{ 'is-compact-hidden': compactHidden }" :aria-label="i18n.t('industry.activityTabs.label')">
    <button
      v-for="id in ACTIVITIES"
      :key="id"
      type="button"
      class="activity-tab"
      :class="{ 'is-active': activity === id }"
      :aria-current="activity === id ? 'page' : undefined"
      @click="emit('select', id)"
    >
      <n-icon :component="ICONS[id]" size="16" />
      <span>{{ i18n.t(TITLES[id]) }}</span>
    </button>
  </nav>
</template>

<style scoped>
.activity-tabs {
  display: flex;
  gap: var(--s1);
  overflow-x: auto;
  padding-bottom: var(--s1);
  border-bottom: 1px solid var(--line);
}
.activity-tab {
  display: inline-flex;
  align-items: center;
  gap: var(--s1);
  flex: none;
  padding: var(--s1) var(--s3);
  border: 1px solid transparent;
  border-radius: 4px 4px 0 0;
  background: none;
  color: var(--muted);
  font: inherit;
  cursor: pointer;
  white-space: nowrap;
}
.activity-tab:hover {
  color: var(--text);
}
.activity-tab.is-active {
  border-color: var(--line);
  border-bottom-color: transparent;
  background: var(--accent-soft);
  color: var(--text);
}
@media (min-width: 721px) {
  .activity-tabs.is-compact-hidden {
    display: none;
  }
}
</style>
