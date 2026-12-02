import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/research',
    component: () => import('../views/ResearchView.vue'),
    name: 'research',
  },
];

export default routes;
