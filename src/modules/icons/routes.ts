import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/icons',
    component: () => import('./ui/IconBuilderView.vue'),
    name: 'icons',
  },
];

export default routes;
