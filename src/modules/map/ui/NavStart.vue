<template>
  <div class="nav-start">
    <n-button
      type="primary"
      :loading="nav.working.value"
      :disabled="asked && !!nav.missing.value.length"
      data-test="nav-start"
      @click="begin"
      >{{ $t('map.nav.start') }}</n-button
    >
    <p v-if="nav.failure.value" role="alert">{{ $t(`map.nav.failure.${nav.failure.value}`) }}</p>
    <!-- 点了开始、又缺授权时才请求 -->
    <template v-if="asked && nav.missing.value.length">
      <p data-test="nav-scopes">
        {{
          $t(nav.pilot.value ? 'map.nav.needScope' : 'map.nav.needLogin', {
            name: nav.pilot.value?.name,
            scopes: nav.missing.value.map(scopeName).join(', '),
          })
        }}
      </p>
      <SSOLogin :scope="nav.wantedScopes.value" :character="nav.pilot.value?.id" size="small" />
    </template>
    <p class="muted">{{ $t('map.nav.startNote') }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { SCOPE_CATALOG } from '@/core/esi/scopes';
import SSOLogin from '@/shared/ui/SSOLogin.vue';
import type { Navigation } from './useNavigation';

/** 开始导航；缺权限时说明要哪些 */
const props = defineProps<{ nav: Navigation }>();
const i18n = useI18n();
const asked = ref(false);
const scopeName = (scope: string) =>
  i18n.t(SCOPE_CATALOG.find((row) => row.scope === scope)?.desc ?? scope);
const begin = () => {
  asked.value = true;
  void props.nav.start();
};
</script>

<style scoped>
.nav-start {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
p {
  margin: 0;
}
.muted {
  color: var(--muted);
  font-size: var(--t-sm);
}
</style>
