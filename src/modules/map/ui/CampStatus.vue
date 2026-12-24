<template>
  <p v-if="missing" role="alert" class="status" data-test="camp-missing">
    {{ $t('map.camp.unavailable') }}
    <n-button size="tiny" @click="refresh">{{ $t('map.retry') }}</n-button>
  </p>
  <p v-else-if="behind" role="alert" class="status">{{ $t('map.camp.behind') }}</p>
</template>

<script setup lang="ts">
import type { GateCampsState } from './useGateCamps';

/** 堵门数据取不到或旧了时的提示 */
const props = defineProps<{ state: GateCampsState }>();
const { missing, behind, refresh } = props.state;
</script>

<style scoped>
.status {
  margin: 0;
}
</style>
