<template>
  <span class="agent-place">
    <span class="agent-place-main">
      <span v-if="security !== undefined" class="num" :style="{ color: securityColor(security) }">{{
        displaySecurity(security).toFixed(1)
      }}</span>
      <LocationLink
        v-if="stationId"
        :name="stationName(stationId, lang) ?? String(stationId)"
        :system-id="systemId"
        :location-id="stationId"
      />
      <RouterLink v-else-if="site" :to="siteRoute" class="agent-place-site" @click.stop>{{
        siteName(site)
      }}</RouterLink>
      <LocationLink v-else :name="systemName(systemId)" :system-id="systemId" star-map />
    </span>
    <LocationLink
      v-if="stationId || site"
      class="agent-place-system muted"
      :name="systemName(systemId)"
      :system-id="systemId"
      star-map
    />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { stationName } from '@/core/sde/npcNames';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import LocationLink from '@/shared/location/LocationLink.vue';
import { displaySecurity, securityColor } from '@/shared/route/security';
import type { AgentSite } from '../domain/data';
import { useAgentText } from './useAgentText';
import { useSystems } from '@/shared/location/useSystems';

/** 代理人在哪里：空间站或太空信标，下面是星系；两样都没有时只写星系 */
const props = defineProps<{ systemId: number; stationId?: number; site?: AgentSite }>();
const language = useLanguageStore();
const lang = computed(() => language.getNameLang());
const { siteName } = useAgentText();
const { systemName, securityOf } = useSystems();
const security = computed(() => securityOf(props.systemId));
/** 信标没有坐标，打开这个星系的实体列表 */
const siteRoute = computed(() => ({
  name: 'map',
  params: { inside: props.systemId },
  query: { tab: 'list' },
}));
</script>

<style scoped>
.agent-place {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.agent-place-main {
  display: flex;
  gap: var(--s2);
}
.agent-place-site {
  color: inherit;
  text-decoration: none;
}
.agent-place-site:hover,
.agent-place-site:focus-visible {
  text-decoration: underline;
}
.agent-place-system {
  align-self: flex-start;
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
