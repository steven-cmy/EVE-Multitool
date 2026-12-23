import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/starbase',
    component: () => import('./ui/StarbaseView.vue'),
    name: 'starbase',
  },
];

export default routes;
