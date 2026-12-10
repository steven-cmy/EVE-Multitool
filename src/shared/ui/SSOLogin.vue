<script setup lang="ts">
import { useDarkmodeStore } from '@/core/settings/DarkmodeStore';
import { computed } from 'vue';
import { useRoute, RouterLink } from 'vue-router';
import { DEFAULT_SCOPES } from '@/core/esi/scopes';

const route = useRoute();

const darkmodeStore = useDarkmodeStore();
const color = computed(() => {
  if (props.dark || darkmodeStore.isDarkmode()) {
    return 'black';
  } else {
    return 'white';
  }
});

const ssoButtonUrl = computed(() => {
  return `https://web.ccpgamescdn.com/eveonlineassets/developers/eve-sso-login-${color.value}-${props.size}.png`;
});

const props = withDefaults(
  defineProps<{
    scope?: string;
    /** 给已有角色追加 scope 时传入角色 ID */
    character?: number;
    redirect?: string;
    dark?: boolean;
    size?: 'large' | 'small';
  }>(),
  {
    scope: DEFAULT_SCOPES.join(' '),
    character: undefined,
    size: 'large',
    redirect: '',
    dark: false,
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
