<template>
  <li class="epic-step">
    <div class="epic-step-head">
      <strong>{{ pickLocale(step.name, lang) }}</strong>
      <span class="epic-kind">{{ $t(`agents.epic.kind.${step.kind}`) }}</span>
    </div>
    <template v-if="agent">
      <span class="epic-agent">
        <AgentMark v-for="mark in agent.marks" :key="mark" :mark="mark" />{{ agent.name }}
        <span class="muted">{{ $t('agents.level', { level: agent.level }) }}</span>
      </span>
      <AgentPlace :system-id="agent.systemID" :station-id="agent.stationID" :site="agent.site" />
    </template>
  </li>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { pickLocale } from '@/core/sde/locale';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import type { EpicStep } from '../domain/arcs';
import type { Agent } from '../domain/data';
import AgentMark from './AgentMark.vue';
import AgentPlace from './AgentPlace.vue';

/** 史诗任务的一步：做什么、找谁、在哪里 */
defineProps<{ step: EpicStep; agent?: Agent }>();
const language = useLanguageStore();
const lang = computed(() => language.getNameLang());
</script>

<style scoped>
.epic-step {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  padding: var(--s3) 0;
  border-top: 1px solid var(--line);
}
.epic-step-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--s4);
}
.epic-kind {
  flex: none;
  padding: 0 var(--s3);
  color: var(--text-soft);
  font-size: var(--t-xs);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.epic-agent {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
}
.muted {
  color: var(--muted);
}
</style>
