<template>
  <p v-if="error && !data" role="alert" class="muted">
    {{ $t('agents.failed') }}
    <n-button size="tiny" @click="load">{{ $t('agents.retry') }}</n-button>
  </p>
  <section v-else-if="agents.length" class="station-agents" data-test="station-agents">
    <header>
      <h3>{{ $t('agents.title') }} {{ listed.length }}</h3>
      <AccessHint :access="access" />
    </header>
    <div v-for="group in groups" :key="group.id">
      <p class="group">
        <EntityLink kind="corporation" :id="group.id" />
        <span v-if="group.factionID" class="muted"
          ><EntityLink kind="faction" :id="group.factionID"
        /></span>
      </p>
      <ul>
        <AgentLine
          v-for="agent in group.agents"
          :key="agent.id"
          :agent="agent"
          :division="data?.divisions.get(agent.divisionID)"
          :access="access"
        />
      </ul>
    </div>
    <template v-if="old.length">
      <button
        type="button"
        class="more"
        :aria-expanded="opened"
        data-test="more"
        @click="opened = !opened"
      >
        <n-icon :component="opened ? ChevronDown : ChevronRight" :size="14" />{{
          $t('agents.station.more', { count: old.length })
        }}
      </button>
      <ul v-if="opened">
        <AgentLine
          v-for="agent in old"
          :key="agent.id"
          :agent="agent"
          :division="data?.divisions.get(agent.divisionID)"
          :access="access"
        />
      </ul>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ChevronDown, ChevronRight } from '@vicons/tabler';
import EntityLink from '@/shared/entity/EntityLink.vue';
import { isHidden, type Agent } from '../domain/data';
import AccessHint from './AccessHint.vue';
import AgentLine from './AgentLine.vue';
import { useAgentAccess } from './useAgentAccess';
import { useAgents } from './useAgents';

/** 一座空间站里的代理人，按军团分组；没有代理人时什么都不显示 */
const props = defineProps<{ stationId: number }>();
const { data, error, load } = useAgents();
const access = useAgentAccess();

const agents = computed(() => data.value?.byStation.get(props.stationId) ?? []);
const listed = computed(() => agents.value.filter((agent) => !isHidden(agent)));
/** 活动和教程类，收在最后一行 */
const old = computed(() => agents.value.filter(isHidden));
const opened = ref(false);
watch(
  () => props.stationId,
  () => (opened.value = false),
);

/** 人最多的军团在前 */
const groups = computed(() => {
  const byCorporation = new Map<number, Agent[]>();
  for (const agent of listed.value) {
    const { corporationID: id } = agent;
    byCorporation.set(id, [...(byCorporation.get(id) ?? []), agent]);
  }
  return [...byCorporation]
    .map(([id, members]) => ({ id, factionID: members[0]!.factionID, agents: members }))
    .sort((a, b) => b.agents.length - a.agents.length || a.id - b.id);
});
</script>

<style scoped>
.station-agents {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--s4);
}
h3,
ul {
  margin: 0;
  padding: 0;
}
.station-agents .group {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--s3);
  margin: 0 0 var(--s1);
}
.muted {
  color: var(--muted);
  font-size: var(--t-sm);
}
.more {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: var(--s2);
  padding: 0;
  color: var(--muted);
  font: inherit;
  font-size: var(--t-sm);
  text-align: left;
  background: none;
  border: 0;
  cursor: pointer;
}
.more:hover {
  color: var(--text);
}
</style>
