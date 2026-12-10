import { createRouter, createWebHistory } from 'vue-router';
import sso from '@/app/router/sso';
import types from '@/modules/items/routes';
import epoch from '@/modules/epoch/routes';
import harvest from '@/modules/mining/routes-harvest';
import mining from '@/modules/mining/routes';
import pi from '@/modules/pi/routes';
import research from '@/modules/industry/routes-research';
import copying from '@/modules/industry/routes-copying';
import invention from '@/modules/industry/routes-invention';
import reverse from '@/modules/industry/routes-reverse';
import reaction from '@/modules/industry/routes-reaction';
import rdf from '@/modules/rdf/routes';
import br from '@/modules/battle-report/routes';
import market from '@/modules/items/routes-market';
import reprocess from '@/modules/reprocess/routes';
import appraisal from '@/modules/appraisal/routes';
import industry from '@/modules/industry/routes';
import plan from '@/modules/industry/routes-plan';
import fitting from '@/modules/fitting/routes';
import character from '@/modules/character/routes';
import { recordRecent } from '@/app/recent';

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
      component: () => import('../ui/NotFoundView.vue'),
    },
  ],
});

router.afterEach((to, _from, failure) => {
  if (!failure) recordRecent(to.name);
});

export default router;
