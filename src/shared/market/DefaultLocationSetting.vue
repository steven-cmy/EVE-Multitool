<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { TRADE_HUBS } from '@/core/capabilities/prices/hubs';
import { SCOPE_LOCATION } from '@/core/esi/scopes';
import { DEFAULT_SCOPES } from '@/core/esi/scopes';
import { listRegions, pickLocale, type SdeRegion } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import { useRoute } from 'vue-router';
import { useMarketStore } from './MarketStore';

/** 设置里的“默认位置”：自动 / 指定交易中心 / 指定星域。自动时没授权位置权限就给出授权入口 */
const i18n = useI18n();
const route = useRoute();
const store = useMarketStore();
const tokens = useTokenStore();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');
const regions = ref<SdeRegion[]>([]);

onMounted(() => {
  listRegions()
    .then((rows) => (regions.value = rows))
    .catch(() => undefined);
});

const value = computed(() => {
  const choice = store.defaultLocation;
  return choice.kind === 'hub' ? `hub:${choice.key}` : choice.kind === 'region' ? `region:${choice.id}` : 'auto';
});

const options = computed(() => [
  { label: i18n.t('market.defaultLocation.auto'), value: 'auto' },
  {
    type: 'group' as const,
    label: i18n.t('market.scope.system'),
    key: 'hubs',
    children: TRADE_HUBS.map((hub) => ({ label: hub.nameEn, value: `hub:${hub.key}` })),
  },
  {
    type: 'group' as const,
    label: i18n.t('market.scope.region'),
    key: 'regions',
    children: regions.value
      .filter((region) => region.regionID >= 10000000 && region.regionID < 11000000)
      .map((region) => ({ label: pickLocale(region.name, lang.value), value: `region:${region.regionID}` }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  },
]);

const onChange = (next: string) => {
  if (next === 'auto') store.setDefaultLocation({ kind: 'auto' });
  else if (next.startsWith('hub:')) store.setDefaultLocation({ kind: 'hub', key: next.slice(4) });
  else if (next.startsWith('region:')) store.setDefaultLocation({ kind: 'region', id: Number(next.slice(7)) });
};

/** 自动模式下缺授权时的提示：没登录 / 没授权位置权限 */
const hint = computed(() => {
  if (store.defaultLocation.kind !== 'auto') return undefined;
  const who = tokens.activeCharacter;
  if (!who || who.needsLogin) return i18n.t('market.defaultLocation.login');
  if (!who.scopes.includes(SCOPE_LOCATION)) return i18n.t('market.defaultLocation.scope');
  return undefined;
});
const grant = computed(() => {
  const who = tokens.activeCharacter;
  return {
    scope: [...new Set([...(who?.scopes ?? DEFAULT_SCOPES), SCOPE_LOCATION])].join(' '),
    ...(who ? { character: who.id } : {}),
    redirect: route.fullPath,
  };
});
</script>

<template>
  <div class="default-location">
    <span class="default-location-label">{{ i18n.t('market.defaultLocation.title') }}</span>
    <n-select
      :value="value"
      :options="options"
      size="small"
      filterable
      class="default-location-select"
      @update:value="onChange"
    />
    <p v-if="hint" class="default-location-hint">
      {{ hint }}
      <RouterLink :to="{ name: 'sso-login', query: grant }">{{ i18n.t('market.defaultLocation.grant') }}</RouterLink>
    </p>
  </div>
</template>

<style scoped>
.default-location {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  max-width: 260px;
}

.default-location-label {
  font-size: var(--t-sm);
}

.default-location-select {
  min-width: 220px;
}

.default-location-hint {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
