import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/mining',
    component: () => import('./ui/MiningView.vue'),
    name: 'mining',
  },
];

export default routes;
