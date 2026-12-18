import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/map',
    component: () => import('./ui/MapView.vue'),
    name: 'map',
  },
];

export default routes;
