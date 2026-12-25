<template>
  <div
    class="layout-bar"
    role="toolbar"
    :aria-label="$t('map.layout.label')"
    data-test="group-level"
  >
    <template v-if="open">
      <HudButton
        v-for="id in GROUP_LEVELS"
        :key="id"
        :game="`layout-${id}`"
        :label="$t(`map.group.${id}`)"
        :on="level === id"
        toggle
        :data-test="`group-${id}`"
        @click="level = id"
      />
      <HudButton
        game="more"
        :size="16"
        :label="$t('map.layout.more')"
        :expanded="more"
        data-test="map-more"
        @click="more = !more"
      />
    </template>
    <HudButton
      v-else
      :game="`layout-${level}`"
      :label="$t('map.layout.label')"
      :expanded="false"
      data-test="group-open"
      @click="open = true"
    />
  </div>
</template>

<script setup lang="ts">
import { GROUP_LEVELS, type GroupLevel } from '../domain/grouping';
import HudButton from './HudButton.vue';

/** 图左下角：平时只有一个按钮，展开后选点按星系、星座还是星域画；更多选项在 LayoutPanel */
const level = defineModel<GroupLevel>('level', { required: true });
const open = defineModel<boolean>('open', { required: true });
const more = defineModel<boolean>('more', { required: true });
</script>

<style scoped>
.layout-bar {
  display: flex;
  gap: var(--s1);
}
</style>
