import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/invention',
    component: () => import('../views/InventionView.vue'),
    name: 'invention',
  },
];

export default routes;
