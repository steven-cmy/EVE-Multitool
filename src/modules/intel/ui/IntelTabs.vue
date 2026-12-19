<script setup lang="ts">
/** 板块右上的“近期 / 全部”切换 */
const model = defineModel<'recent' | 'all'>({ required: true });
</script>

<template>
  <n-radio-group v-model:value="model" size="small" name="intel-tab">
    <n-radio-button value="recent">{{ $t('intel.tabRecent') }}</n-radio-button>
    <n-radio-button value="all">{{ $t('intel.tabAll') }}</n-radio-button>
  </n-radio-group>
</template>
