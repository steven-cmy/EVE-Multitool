<template>
  <AuthHint
    :scopes="ACCESS_SCOPES"
    :reason="$t('agents.access.reason')"
    :label="$t('agents.column.access')"
    :refused="access.refused.value"
  />
  <span v-if="access.error.value" role="alert" class="access-problem"
    >{{ access.error.value }}
    <n-button size="tiny" @click="access.reload">{{ $t('agents.retry') }}</n-button></span
  >
</template>

<script setup lang="ts">
import AuthHint from '@/shared/auth/AuthHint.vue';
import { ACCESS_SCOPES, type useAgentAccess } from './useAgentAccess';

/** 还没授权、或声望和技能没读到时的提示；都正常时什么都不显示 */
defineProps<{ access: ReturnType<typeof useAgentAccess> }>();
</script>

<style scoped>
.access-problem {
  color: var(--warn);
  font-size: var(--t-sm);
}
</style>
