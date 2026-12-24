<template>
  <span class="places">
    <n-tag v-if="places.stations" size="small" :bordered="false">{{
      $t('map.place.stations', { count: places.stations })
    }}</n-tag>
    <template v-for="access in ACCESS" :key="access">
      <n-tooltip v-if="places[access].length" trigger="hover">
        <template #trigger>
          <n-tag
            size="small"
            tabindex="0"
            :bordered="false"
            :type="access === 'dock' ? 'success' : 'warning'"
            :data-test="`place-${access}`"
            >{{ $t(`map.place.${access}`, { count: places[access].length }) }}</n-tag
          >
        </template>
        <ul class="names">
          <li v-for="row in places[access]" :key="row.id">
            <TypeImage :typeid="row.typeID" class="icon" />{{ row.name }}
          </li>
        </ul>
      </n-tooltip>
    </template>
    <n-spin v-if="loading" :size="12" />
  </span>
</template>

<script setup lang="ts">
import TypeImage from '@/shared/type/TypeImage.vue';
import type { SystemPlaces } from '../domain/docking';

/** 一个星系里的 NPC 空间站、能停靠的建筑、只能驻留的建筑；悬停看是哪几座 */
defineProps<{ places: SystemPlaces; loading?: boolean }>();
const ACCESS = ['dock', 'tether'] as const;
</script>

<style scoped>
.places {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}
.names {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 40vh;
  overflow-y: auto;
}
.names li {
  display: flex;
  gap: var(--s2);
  align-items: center;
}
.icon {
  width: 20px;
  height: 20px;
}
</style>
