<script setup lang="ts">
import { computed } from 'vue';
import { formulaSource } from '@/modules/industry/domain/formulaSources';

/** 公式核对状态标签：登记为 verified 的显示“已核对”，其余一律显示“估算”（悬停看出处与缺口） */
const props = defineProps<{ formula: string }>();
const source = computed(() => formulaSource(props.formula));
const verified = computed(() => source.value?.status === 'verified');
</script>

<template>
  <n-tooltip v-if="source" trigger="hover">
    <template #trigger>
      <n-tag size="tiny" :bordered="false" :type="verified ? 'success' : 'warning'">
        {{ verified ? $t('blueprint.verified') : $t('blueprint.estimate') }}
      </n-tag>
    </template>
    <div>{{ source.source }}</div>
    <div v-if="source.note">{{ source.note }}</div>
  </n-tooltip>
  <n-tag v-else size="tiny" :bordered="false" type="warning">{{ $t('blueprint.estimate') }}</n-tag>
</template>
