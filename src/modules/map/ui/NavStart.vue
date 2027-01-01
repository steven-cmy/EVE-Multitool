<template>
  <div class="nav-start">
    <n-button
      type="primary"
      :loading="nav.working.value"
      data-test="nav-start"
      @click="begin"
      >{{ $t('map.nav.start') }}</n-button
    ><HelpHint :label="$t('help.about')">{{ $t('map.nav.startNote') }}</HelpHint>
    <p v-if="nav.failure.value" role="alert">{{ $t(`map.nav.failure.${nav.failure.value}`) }}</p>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { useI18n } from 'vue-i18n';
import { useAuth, useAuthResume } from '@/core/sso/authPrompt';
import type { Navigation } from './useNavigation';

/** 开始导航；缺权限时先请求授权 */
const props = defineProps<{ nav: Navigation }>();
const i18n = useI18n();
const { ensure } = useAuth();
const begin = () => {
  const ready = ensure({
    scopes: props.nav.needed.value,
    reason: i18n.t('map.auth.nav'),
    characterId: props.nav.character.value,
    resume: { action: 'map-nav' },
  });
  if (ready) void props.nav.start();
};
useAuthResume('map-nav', begin);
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
