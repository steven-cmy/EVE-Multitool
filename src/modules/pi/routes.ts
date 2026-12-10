import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/pi',
    component: () => import('./ui/PiView.vue'),
    name: 'pi',
  },
];

export default routes;
