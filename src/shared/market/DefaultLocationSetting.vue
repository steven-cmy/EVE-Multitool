<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { SCOPE_LOCATION } from '@/core/esi/scopes';
import { useAuth } from '@/core/sso/authPrompt';
import AuthHint from '@/shared/auth/AuthHint.vue';
import { applyDefaultLocation, type DefaultLocation } from './defaultLocation';
import { useMarketPageStore } from './MarketPageStore';
import SystemSelect from './SystemSelect.vue';

/** 设置里的“默认位置”：自动（角色位置，未登录 Jita）或指定任意星系（可搜索，同右上角的星系选择器） */
const i18n = useI18n();
const store = useMarketPageStore();
const { need } = useAuth();

const auto = computed(() => store.defaultLocation.kind === 'auto');
const fixedId = computed(() => (store.defaultLocation.kind === 'system' ? store.defaultLocation.id : store.systemId));

const change = (next: DefaultLocation) => {
  store.setDefaultLocation(next);
  void applyDefaultLocation(true);
};
const onAuto = (value: boolean) =>
  change(value ? { kind: 'auto' } : { kind: 'system', id: store.systemId });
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
    <p v-if="auto && need([SCOPE_LOCATION])" class="default-location-hint">
      {{ i18n.t('market.defaultLocation.fallback') }}
      <AuthHint :scopes="[SCOPE_LOCATION]" :reason="i18n.t('market.auth.defaultLocation')" />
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
