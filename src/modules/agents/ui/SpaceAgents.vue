<template>
  <section v-if="groups.length" class="space-agents" data-test="space-agents">
    <header>
      <h3>{{ $t('agents.space.title') }}</h3>
      <AccessHint :access="access" />
    </header>
    <div v-for="{ site, agents } in groups" :key="site.id">
      <p class="group">
        {{ $t('agents.space.group', { name: siteName(site), count: agents.length }) }}
      </p>
      <p class="muted">{{ $t(site.scan ? 'agents.space.scan' : 'agents.space.overview') }}</p>
      <ul>
        <AgentLine
          v-for="agent in agents"
          :key="agent.id"
          :agent="agent"
          :division="data?.divisions.get(agent.divisionID)"
          :access="access"
        />
      </ul>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { Agent, AgentSite } from '../domain/data';
import AccessHint from './AccessHint.vue';
import AgentLine from './AgentLine.vue';
import { useAgentAccess } from './useAgentAccess';
import { useAgents } from './useAgents';
import { useAgentText } from './useAgentText';

/** 一个星系里在太空中的代理人，按信标分组；没有时什么都不显示。活动和教程类也照常列出 */
const props = defineProps<{ systemId: number }>();
const { data } = useAgents();
const access = useAgentAccess();
const { siteName } = useAgentText();

/** 人多的信标在前 */
const groups = computed(() => {
  const bySite = new Map<number, { site: AgentSite; agents: Agent[] }>();
  for (const agent of data.value?.inSpace.get(props.systemId) ?? []) {
    const { site } = agent;
    if (!site) continue;
    const group = bySite.get(site.id) ?? { site, agents: [] };
    group.agents.push(agent);
    bySite.set(site.id, group);
  }
  return [...bySite.values()].sort(
    (a, b) => b.agents.length - a.agents.length || a.site.id - b.site.id,
  );
});
</script>

<style scoped>
.space-agents {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  margin-bottom: var(--s4);
}
header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--s4);
}
h3,
ul,
.space-agents p {
  margin: 0;
  padding: 0;
}
.muted {
  margin-bottom: var(--s2);
  color: var(--muted);
  font-size: var(--t-sm);
}
</style>
