<template>
  <span v-if="row" class="drops" data-test="drops">{{
    $t('map.drops.count', { count: row.drops, ago })
  }}</span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { SystemDrops } from '../domain/drops';

/** 一个跳跃落点近 7 天的疑似投送；没有记录时不显示 */
const props = defineProps<{
  row?: SystemDrops;
  /** 现在的时间，秒 */
  now: number;
}>();
const i18n = useI18n();
/** “5 分钟前 / 3 小时前 / 6 天前”，两天以上按天写 */
const ago = computed(() => {
  const minutes = Math.max(0, Math.floor((props.now - (props.row?.lastAt ?? 0)) / 60));
  const text = new Intl.RelativeTimeFormat(i18n.locale.value);
  if (minutes < 60) return text.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? text.format(-hours, 'hour') : text.format(-Math.floor(hours / 24), 'day');
});
</script>

<style scoped>
.drops {
  font-size: var(--t-sm);
}
</style>
