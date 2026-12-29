<template>
  <li class="agent-line" data-test="agent">
    <span class="agent-line-main">
      <AgentMark v-for="mark in agent.marks" :key="mark" :mark="mark" />
      <span>{{ agent.name }}</span>
      <span class="muted">{{ $t('agents.level', { level: agent.level }) }}</span>
      <span class="muted">{{ pickLocale(division, lang) }}</span>
      <span v-if="agent.kind !== 'basic'" class="muted" :title="kindHint(agent.kind)">{{
        kindName(agent.kind)
      }}</span>
      <AgentAccessText
        v-if="access.authorized.value"
        class="agent-line-access"
        :agent="agent"
        :access="access.accessOf(agent)"
      />
    </span>
    <AgentFields v-if="agent.fields.length" :fields="agent.fields" />
  </li>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { pickLocale } from '@/core/sde/locale';
import type { Localized } from '@/core/sde/types';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import type { Agent } from '../domain/data';
import AgentAccessText from './AgentAccessText.vue';
import AgentFields from './AgentFields.vue';
import AgentMark from './AgentMark.vue';
import type { useAgentAccess } from './useAgentAccess';
import { useAgentText } from './useAgentText';

/** 名单里的一个代理人；星系内地图的空间站和太空信标都用它 */
defineProps<{
  agent: Agent;
  division?: Localized;
  access: ReturnType<typeof useAgentAccess>;
}>();
const language = useLanguageStore();
const lang = computed(() => language.getNameLang());
const { kindName, kindHint } = useAgentText();
</script>

<style scoped>
.agent-line {
  padding: var(--s2) 0;
  list-style: none;
  border-top: 1px solid var(--line);
}
.agent-line-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 var(--s3);
}
.agent-line-access {
  margin-left: auto;
  font-size: var(--t-sm);
}
.muted {
  color: var(--muted);
  font-size: var(--t-sm);
}
</style>
