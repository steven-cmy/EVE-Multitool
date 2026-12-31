import { createRouter, createWebHistory } from 'vue-router';
import sso from '@/app/router/sso';
import { manifests } from '@/app/modules';
import { recordRecent } from '@/app/recent';
import { installPageMemory } from '@/shared/back/pageMemory';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'home',
      component: () => import('../ui/HomeView.vue'),
    },
    {
      path: '/about',
      name: 'about',
      component: () => import('../ui/AboutView.vue'),
    },
    ...sso,
    ...manifests.flatMap((manifest) => manifest.routes),
    // 兜底 404：history 模式下刷新未知路径不能白屏
    // https://router.vuejs.org/guide/essentials/history-mode
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('../ui/NotFoundView.vue'),
    },
  ],
});

router.afterEach((to, _from, failure) => {
  if (!failure) recordRecent(to.name);
});

installPageMemory(router);

export default router;
