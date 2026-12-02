import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/reverse-engineering',
    component: () => import('../views/ReverseEngineeringView.vue'),
    name: 'reverse-engineering',
  },
];

export default routes;
