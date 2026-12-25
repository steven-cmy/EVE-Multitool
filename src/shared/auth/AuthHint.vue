<template>
  <button v-if="state" type="button" class="auth-hint" aria-haspopup="dialog" @click="ask">
    <n-icon :component="Lock" aria-hidden="true" />
    <span>{{ text }}</span>
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { Lock } from '@vicons/tabler';
import { askAuth, useAuth, type AuthRequest } from '@/core/sso/authPrompt';

/**
 * 页面上“需要授权才能用”的提示，全站共用。这里只写差什么，点了才在标题栏的账号按钮下
 * 说明用途和权限。权限齐全时不显示。
 */
const props = defineProps<
  AuthRequest & {
    /** 同一处有几个提示、或看不出是哪个功能时，写在前面 */
    label?: string;
  }
>();
const { t } = useI18n();
const { characterOf, need } = useAuth();

const state = computed(
  () => need(props.scopes, props.characterId) ?? (props.refused ? 'expired' : undefined),
);
const text = computed(() => {
  const hint = t(`auth.hint.${state.value}`);
  // 指定了角色时写明是哪一个
  const name =
    props.label ??
    (props.characterId === undefined ? undefined : characterOf(props.characterId)?.name);
  return name ? t('auth.hint.named', { name, hint }) : hint;
});
const ask = () => {
  const { scopes, reason, characterId, refused, redirect, resume } = props;
  askAuth({ scopes, reason, characterId, refused, redirect, resume });
};
</script>

<style scoped>
.auth-hint {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
  max-width: 100%;
  padding: 0;
  border: 0;
  background: none;
  color: var(--warn);
  font: inherit;
  font-size: var(--t-sm);
  text-align: left;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}
.auth-hint:hover {
  color: var(--text);
}
.auth-hint .n-icon {
  flex: none;
}
</style>
