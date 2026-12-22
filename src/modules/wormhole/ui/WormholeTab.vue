<template>
  <TabError v-if="error" :message="error" />
  <n-spin v-else-if="!data" size="small" />
  <div v-else-if="found" class="wh-tab">
    <TypeFacts :type="found" />
    <n-button type="primary" size="small" @click="open">{{ $t('wormhole.openTool') }}</n-button>
  </div>
  <p v-else class="empty-note">{{ $t('wormhole.type.missing', { code: type.name.en }) }}</p>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import type { SdeType } from '@/core/sde';
import { TabError } from '@/modules/items';
import TypeFacts from './TypeFacts.vue';
import { useWormholes } from './useWormholes';

/** 物品详情页的虫洞标签 */
const props = defineProps<{ type: SdeType }>();
const router = useRouter();
const { data, error } = useWormholes();

// 同一代码可能有几个物品（J244、C729），所以按名称里的代码找，不按 typeID
const found = computed(() =>
  data.value?.byCode.get(/[A-Z]\d{3}$/.exec(props.type.name.en ?? '')?.[0] ?? ''),
);
const open = () =>
  void router.push({ name: 'wormhole-type', params: { code: found.value!.code } });
</script>

<style scoped>
.wh-tab {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--s6);
}
</style>
