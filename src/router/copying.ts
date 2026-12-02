import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/copying',
    component: () => import('../views/CopyingView.vue'),
    name: 'copying',
  },
];

export default routes;
