import { useTokenStore } from '@/core/sso/TokenStore';
import { settleResume } from '@/core/sso/authPrompt';
import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/sso',
    name: 'sso',
    children: [
      {
        path: 'login',
        name: 'sso-login',
        component: () => import('../ui/SSOView.vue'),
        beforeEnter: async (to, from) => {
          const tokenStore = useTokenStore();
          // 不清除已登录的角色：这里可能是添加另一个角色，或给已有角色追加 scope
          const characterId = Number(to.query.character) || undefined;
          const url = await tokenStore.generateAuthUrl(
            to.query.scope as string | undefined,
            (to.query.redirect as string) || from.fullPath,
            characterId,
          );
          window.location.replace(url);
        },
      },
      {
        path: 'callback',
        name: 'sso-callback',
        component: () => import('../ui/SSOView.vue'),
        beforeEnter: async (to) => {
          const tokenStore = useTokenStore();
          const result = await tokenStore.callbackHandler(
            to.query.code as string | undefined,
            to.query.state as string | undefined,
          );
          settleResume(!result.error);
          return result.path;
        },
      },
    ],
  },
];

export default routes;
