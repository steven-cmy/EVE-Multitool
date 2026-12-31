<template>
  <template v-if="data">
    <DropList v-for="(box, i) in found.mine" :key="i" :drops="box.drops" />
    <p v-if="!found.mine.length" class="muted">{{ $t('dungeon.rats.boxUnknown') }}</p>
    <template v-if="found.others.length && !found.mine.length">
      <p class="muted">{{ $t('dungeon.rats.boxOthers') }}</p>
      <div v-for="(box, i) in found.others" :key="i">
        <strong>{{ box.name }}</strong>
        <DropList :drops="box.drops" />
      </div>
    </template>
  </template>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue';
import type { Room, Thing } from '../domain/data';
import { contentsOf } from '../domain/spawns';
import DropList from './DropList.vue';
import { RATS } from './useRatText';

/** 选中的箱子里有什么：位置来自客户端，内容来自 wiki */
const props = defineProps<{ item: Thing; room: Room }>();
const data = inject(RATS);
const found = computed(() =>
  contentsOf({ name: props.item.name.en ?? '', room: props.room }, data?.value?.plan.boxes ?? []),
);
</script>

<style scoped>
p {
  margin: 0;
}
</style>
