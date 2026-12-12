<template>
  <div class="structure-control">
    <n-switch v-model:value="store.enabled" size="small" :disabled="!ready" />
    <span class="structure-label">{{ i18n.t('market.structures.label') }}</span>
    <RouterLink v-if="needGrant" :to="{ name: 'sso-login', query: grantQuery }">
      {{ i18n.t(character ? 'market.structures.grant' : 'market.structures.login') }}
    </RouterLink>
    <span v-else-if="status" class="structure-status">{{ status }}</span>
    <n-button v-if="ready" size="tiny" quaternary @click="show = true">
      {{ i18n.t('market.structures.manage') }}
    </n-button>
    <n-modal v-model:show="show" preset="card" :title="i18n.t('market.structures.manage')" style="width: min(480px, calc(100vw - 32px))">
      <p class="structure-help">{{ i18n.t('market.structures.help') }}</p>
      <n-input v-model:value="draft" type="textarea" :rows="4" :placeholder="i18n.t('market.structures.placeholder')" />
      <template #footer>
        <n-button type="primary" size="small" @click="save">{{ i18n.t('market.structures.save') }}</n-button>
      </template>
    </n-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { DEFAULT_SCOPES, SCOPE_STRUCTURE_MARKETS, SCOPE_CHARACTER_ORDERS, SCOPE_STRUCTURES } from '@/core/esi/scopes';
import { useTokenStore } from '@/core/sso/TokenStore';
import { useStructureMarketStore } from '@/modules/market/store/StructureMarketStore';

/** 「并入我的建筑」开关：没登录/没授权时给出授权入口；订单加载进度由列表通过 status 传入 */
defineProps<{ status?: string }>();

const i18n = useI18n();
const route = useRoute();
const tokens = useTokenStore();
const store = useStructureMarketStore();

const character = computed(() => {
  const active = tokens.activeCharacter;
  return active && !active.needsLogin ? active : undefined;
});
const ready = computed(() => character.value !== undefined && character.value.scopes.includes(SCOPE_STRUCTURE_MARKETS));
const needGrant = computed(() => !ready.value);

const grantQuery = computed(() => ({
  scope: [
    ...new Set([
      ...(tokens.activeCharacter?.scopes ?? DEFAULT_SCOPES),
      SCOPE_STRUCTURE_MARKETS,
      SCOPE_CHARACTER_ORDERS,
      SCOPE_STRUCTURES,
    ]),
  ].join(' '),
  ...(tokens.activeCharacter ? { character: tokens.activeCharacter.id } : {}),
  redirect: route.fullPath,
}));

const show = ref(false);
const draft = ref(store.manualIds.join('\n'));
watch(show, (open) => {
  if (open) draft.value = store.manualIds.join('\n');
});
const save = () => {
  store.manualIds = [
    ...new Set(
      draft.value
        .split(/[\s,;]+/)
        .map(Number)
        .filter((id) => Number.isSafeInteger(id) && id >= 1_000_000_000_000),
    ),
  ];
  show.value = false;
};
</script>

<style scoped>
.structure-control {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--s3);
  font-size: var(--t-sm);
  color: var(--muted);
}

.structure-help {
  margin: 0 0 var(--s3);
  font-size: var(--t-sm);
  color: var(--muted);
}
</style>
