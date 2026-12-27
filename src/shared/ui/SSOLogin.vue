<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, RouterLink } from 'vue-router';
import { DEFAULT_SCOPES } from '@/core/esi/scopes';
import { UI_THEME } from '@/core/settings/theme';

const route = useRoute();

// CCP 官方按钮：暗色界面用黑色版，亮色界面用白色版
const color = UI_THEME === 'dark' ? 'black' : 'white';
const ssoButtonUrl = computed(
  () =>
    `https://web.ccpgamescdn.com/eveonlineassets/developers/eve-sso-login-${color}-${props.size}.png`,
);

const props = withDefaults(
  defineProps<{
    scope?: string;
    /** 给已有角色追加 scope 时传入角色 ID */
    character?: number;
    redirect?: string;
    size?: 'large' | 'small';
  }>(),
  {
    scope: DEFAULT_SCOPES.join(' '),
    character: undefined,
    size: 'large',
    redirect: '',
  },
);

const loginUrl = computed(() => ({
  name: 'sso-login',
  query: {
    scope: props.scope,
    ...(props.character ? { character: props.character } : {}),
    redirect: props.redirect || route.fullPath,
  },
}));
</script>

<template>
  <RouterLink :to="loginUrl" style="display: flex"
    ><img :src="ssoButtonUrl" :alt="$t('app.ssoLogin')"
  /></RouterLink>
</template>
