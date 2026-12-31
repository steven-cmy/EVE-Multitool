<template>
  <ul class="drops">
    <li v-for="drop in drops" :key="drop.said">
      <KindIcon :kind="drop.task ? 'box' : 'boss'" />
      <span>
        <strong>{{ $t(`dungeon.rats.drops.${drop.sure ? 'sure' : 'maybe'}`) }}</strong>
        <template v-if="drop.types">
          <TypeLabel v-for="id in drop.types" :key="id" :type-id="id" :name="nameOf(id)" />
        </template>
        <DropKind v-for="(kind, i) in drop.kinds" :key="i" :kind="kind" />
        <small class="muted">{{ $t('dungeon.rats.wiki', { text: drop.said }) }}</small>
      </span>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { inject } from 'vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { Drop } from '../domain/spawns';
import DropKind from './DropKind.vue';
import KindIcon from './KindIcon.vue';
import { RATS, useRatText } from './useRatText';

/** 掉什么：明确写必掉的是“固定”，其余是“可能”；任务物品和钥匙用绿色箱子 */
defineProps<{ drops: readonly Drop[] }>();
const data = inject(RATS);
const { nameOf } = useRatText(() => data?.value);
</script>

<style scoped>
.drops {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--t-sm);
}
li {
  display: flex;
  gap: var(--s2);
  padding: 2px 0;
}
li > span:last-child {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s2);
  min-width: 0;
}
small {
  flex-basis: 100%;
  overflow-wrap: anywhere;
}
</style>
