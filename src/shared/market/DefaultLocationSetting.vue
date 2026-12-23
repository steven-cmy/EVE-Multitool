<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { SCOPE_LOCATION, DEFAULT_SCOPES } from '@/core/esi/scopes';
import { useTokenStore } from '@/core/sso/TokenStore';
import { applyDefaultLocation, type DefaultLocation } from './defaultLocation';
import { useMarketPageStore } from './MarketPageStore';
import SystemSelect from './SystemSelect.vue';

/** 设置里的“默认位置”：自动（角色位置，未登录 Jita）或指定任意星系（可搜索，同右上角的星系选择器） */
const i18n = useI18n();
const route = useRoute();
const store = useMarketPageStore();
const tokens = useTokenStore();

const auto = computed(() => store.defaultLocation.kind === 'auto');
const fixedId = computed(() => (store.defaultLocation.kind === 'system' ? store.defaultLocation.id : store.systemId));

const change = (next: DefaultLocation) => {
  store.setDefaultLocation(next);
  void applyDefaultLocation(true);
};
const onAuto = (value: boolean) =>
  change(value ? { kind: 'auto' } : { kind: 'system', id: store.systemId });

/** 自动模式下缺授权时的提示：没登录 / 没授权位置权限 */
const hint = computed(() => {
  if (!auto.value) return undefined;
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
    <label class="default-location-auto">
      <span>{{ i18n.t('market.defaultLocation.auto') }}</span>
      <n-switch :value="auto" size="small" @update:value="onAuto" />
    </label>
    <SystemSelect
      v-if="!auto"
      :model-value="fixedId"
      @update:model-value="(id: number) => change({ kind: 'system', id })"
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
  max-width: 280px;
}

.default-location-label {
  font-size: var(--t-sm);
}

.default-location-auto {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  color: var(--muted);
  font-size: var(--t-xs);
}

.default-location-hint {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
