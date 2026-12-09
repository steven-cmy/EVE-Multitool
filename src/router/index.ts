import { createRouter, createWebHistory } from 'vue-router';
import sso from '@/router/sso';
import types from '@/router/types';
import epoch from '@/router/epoch';
import harvest from '@/router/harvest';
import mining from '@/router/mining';
import pi from '@/router/pi';
import research from '@/router/research';
import copying from '@/router/copying';
import invention from '@/router/invention';
import reverse from '@/router/reverse';
import reaction from '@/router/reaction';
import rdf from '@/router/rdf';
import br from '@/router/br';
import market from '@/router/market';
import reprocess from '@/router/reprocess';
import appraisal from '@/router/appraisal';
import industry from '@/router/industry';
import plan from '@/router/plan';
import fitting from '@/router/fitting';
import character from '@/router/character';
import { recordRecent } from '@/tools/recent';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'home',
      component: () => import('../views/HomeView.vue'),
    },
    {
      path: '/about',
      name: 'about',
      component: () => import('../views/AboutView.vue'),
    },
    ...sso,
    ...types,
    ...epoch,
    ...harvest,
    ...mining,
    ...pi,
    ...research,
    ...copying,
    ...invention,
    ...reverse,
    ...reaction,
    ...rdf,
    ...br,
    ...market,
    ...reprocess,
    ...appraisal,
    ...industry,
    ...plan,
    ...fitting,
    ...character,
    // 兜底 404：history 模式下刷新未知路径不能白屏
    // https://router.vuejs.org/guide/essentials/history-mode
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('../views/NotFoundView.vue'),
    },
  ],
});

router.afterEach((to, _from, failure) => {
  if (!failure) recordRecent(to.name);
});

export default router;
