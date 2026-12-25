<template>
  <div
    class="layout-bar"
    role="toolbar"
    :aria-label="$t('map.group.label')"
    data-test="group-level"
  >
    <template v-if="open">
      <HudButton
        v-for="id in GROUP_LEVELS"
        :key="id"
        :icon="ICONS[id]"
        :label="$t(`map.group.${id}`)"
        :on="level === id"
        toggle
        :data-test="`group-${id}`"
        @click="level = id"
      />
      <HudButton
        :icon="DotsVertical"
        :label="$t('map.labels.title')"
        :expanded="more"
        data-test="map-more"
        @click="more = !more"
      />
    </template>
    <HudButton
      v-else
      :icon="ICONS[level]"
      :label="`${$t('map.group.label')}: ${$t(`map.group.${level}`)}`"
      :expanded="false"
      data-test="group-open"
      @click="open = true"
    />
  </div>
</template>

<script setup lang="ts">
import type { Component } from 'vue';
import { Affiliate, DotsVertical, Line, VectorTriangle } from '@vicons/tabler';
import { GROUP_LEVELS, type GroupLevel } from '../domain/grouping';
import HudButton from './HudButton.vue';

/** 图左下角：点按星系、星座还是星域画，和名称、连线的选项 */
const level = defineModel<GroupLevel>('level', { required: true });
const open = defineModel<boolean>('open', { required: true });
const more = defineModel<boolean>('more', { required: true });
const ICONS: Record<GroupLevel, Component> = {
  system: Line,
  constellation: VectorTriangle,
  region: Affiliate,
};
</script>

<style scoped>
.layout-bar {
  display: flex;
  gap: var(--s1);
}
</style>
