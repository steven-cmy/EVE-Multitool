<template>
  <TabError v-if="error" :message="error" />
  <n-spin v-else-if="!data" size="small" />
  <div v-else-if="found" class="wh-tab">
    <TypeFacts :type="found" />
    <div class="wh-tab-links">
      <n-button type="primary" size="small" @click="open">{{ $t('wormhole.openTool') }}</n-button>
      <n-button v-if="look" size="small" data-test="identify" @click="router.push(look)">
        {{ $t('wormhole.nav.identify') }}
      </n-button>
    </div>
  </div>
  <p v-else class="empty-note">{{ $t('wormhole.type.missing', { code: type.name.en }) }}</p>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import type { SdeType } from '@/core/sde';
import { TabError } from '@/modules/items';
import { destinationOf, haloSize, identifyQuery } from '../domain/views';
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
const open = () => void router.push({ name: 'wormhole-type', params: { code: found.value!.code } });
/** 外观识别：直接打开可以转动的虫洞，选好去向、大小和天空 */
const look = computed(() => {
  const { target, jump } = found.value ?? {};
  const to = target && destinationOf(target);
  if (!to || !jump) return;
  // 1 到 6 级各有一张天空，其余去向不止一张或只有一张，用页面的默认
  const sky = target <= 6 ? `wormhole_class_0${target}` : undefined;
  return {
    name: 'wormhole-identify',
    query: identifyQuery({ to, size: haloSize(jump), sky, view: 'live' }),
  };
});
</script>

<style scoped>
.wh-tab {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--s6);
}
.wh-tab-links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
}
</style>
