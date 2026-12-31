<!-- 舰船和物品的加成列表，颜色和排法照游戏的特性部分 -->
<template>
  <div class="trait-list">
    <section v-for="group in groups" :key="group.key" class="trait-group">
      <h3 v-if="group.title" class="trait-title">
        <slot name="title" :group="group">{{ group.title }}</slot>
      </h3>
      <p v-for="row in group.rows" :key="row.key" class="trait-row">
        <span class="trait-value num">{{ row.value }}</span>
        <EveHtml v-if="row.html" :text="row.html" class="trait-text" />
      </p>
    </section>
  </div>
</template>

<script lang="ts">
export interface TraitRow {
  key: string;
  value?: string;
  html?: string;
}

export interface TraitGroup {
  key: string;
  /** 技能加成的技能 ID */
  typeID?: number;
  title?: string;
  rows: TraitRow[];
}
</script>

<script setup lang="ts">
import { DEFAULT_FONT } from '@/shared/eve-text/format';
import { cssColor, TRAIT_COLORS } from '@/shared/eve-text/palette';
import EveHtml from '@/shared/ui/EveHtml.vue';

defineProps<{ groups: TraitGroup[] }>();

const heading = cssColor(TRAIT_COLORS.heading);
const value = cssColor(TRAIT_COLORS.value);
const note = cssColor(TRAIT_COLORS.note);
const body = cssColor(DEFAULT_FONT.color);
</script>

<style scoped>
/* 数值在所有分组里右对齐成一列 */
.trait-list {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 0.25em 0.6em;
  align-items: baseline;
}

.trait-group,
.trait-row {
  display: contents;
}

.trait-title {
  grid-column: 1 / -1;
  margin: 0;
  font-size: 1em;
  font-weight: 700;
  color: v-bind(heading);
}

.trait-group + .trait-group .trait-title {
  margin-top: 0.5em;
}

.trait-value {
  grid-column: 1;
  padding-left: 1em;
  text-align: right;
  font-weight: 700;
  color: v-bind(value);
}

.trait-text {
  grid-column: 2;
  color: v-bind(note);
}

/* 装备名：正文色加粗，仍可点 */
.trait-list .trait-text :deep(a) {
  color: v-bind(body);
  font-weight: 700;
  text-decoration: none;
}

.trait-list .trait-text :deep(a:hover),
.trait-list .trait-text :deep(a:focus-visible) {
  text-decoration: underline;
}
</style>
