<template>
  <span v-if="access" :class="access.open ? 'access-open' : 'access-shut'">{{
    accessText(access)
  }}</span>
  <span v-else class="access-none" :title="kindHint(agent.kind)">—</span>
</template>

<script setup lang="ts">
import type { AgentAccess } from '@/shared/standing/agentAccess';
import type { Agent } from '../domain/data';
import { useAgentText } from './useAgentText';

/** 现在能不能接；不判断的种类写横线，悬停说明它另有什么条件 */
defineProps<{ agent: Agent; access?: AgentAccess }>();
const { accessText, kindHint } = useAgentText();
</script>

<style scoped>
.access-open {
  color: var(--ok);
}
.access-shut {
  color: var(--warn);
}
.access-none {
  color: var(--muted);
}
</style>
