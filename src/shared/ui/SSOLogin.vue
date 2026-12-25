<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, RouterLink } from 'vue-router';
import { DEFAULT_SCOPES } from '@/core/esi/scopes';

const route = useRoute();

// 全站固定深色界面，一律用 CCP 官方按钮的黑色版，不跟随系统的亮暗主题
const ssoButtonUrl = computed(
  () =>
    `https://web.ccpgamescdn.com/eveonlineassets/developers/eve-sso-login-black-${props.size}.png`,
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
